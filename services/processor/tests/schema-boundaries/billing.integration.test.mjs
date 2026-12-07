import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceImport, serviceModel, withDatabase } from './harness.mjs';

const processor = 'samsar_processor';
const listener = 'samsar_express_video_listener';
const services = [processor, listener];

async function billingModels(service) {
  const [VideoSession, User, Ledger] = await Promise.all([
    serviceModel(service, 'src/schema/VideoSession.js'),
    serviceModel(service, 'src/schema/User.js'),
    serviceModel(service, 'src/schema/GenerationCreditTransaction.js'),
  ]);
  return { VideoSession, User, Ledger };
}

async function hostedRuntime(service, models) {
  const { createHostedAgentRuntime } = await serviceImport(service, 'src/billing/HostedAgentRuntime.js');
  return createHostedAgentRuntime({ ...models, bypass: () => false });
}

test('Express recovers a processor debit after a ledger outage, and terminal retries refund only unearned work', async t => {
  await withDatabase(t, services, async () => {
    const api = await billingModels(processor);
    const worker = await billingModels(listener);
    const account = await api.User.create({ generationCredits: 1000, autoRechargeEnabled: false });
    const userId = String(account._id);
    const session = await api.VideoSession.create({ userId, layers: [{ duration: 5 }] });
    const sessionId = String(session._id);
    const apiBilling = await hostedRuntime(processor, api);
    const workerBilling = await hostedRuntime(listener, worker);
    const { buildHostedAgentQuote } = await serviceImport(processor, 'src/billing/HostedAgentUsage.js');
    const quote = buildHostedAgentQuote({ durationSeconds: 5, stages: {
      image_generation: { creditsPerSecond: 2 }, pipeline: { creditsPerSecond: 8 },
    } });
    await api.Ledger.createIndexes();

    // Only the first ledger write fails. The real wallet debit has already committed.
    t.mock.method(api.Ledger.collection, 'updateOne', async () => {
      throw new Error('test ledger interruption');
    }, { times: 1 });
    await assert.rejects(apiBilling.begin(sessionId, quote), /test ledger interruption/);
    assert.equal((await worker.User.findById(userId).lean()).generationCredits, 950);
    assert.equal(await worker.Ledger.countDocuments({ userId }), 0);
    const pending = await worker.VideoSession.findById(sessionId).lean();
    assert.equal(pending.hostedAgentBilling.pendingOperation.delta, 50);

    await workerBilling.transition(sessionId, 'ACTIVE');
    await apiBilling.begin(sessionId, quote);
    await workerBilling.completeStage(sessionId, 'image_generation');
    const outcomes = await Promise.all([
      apiBilling.transition(sessionId, 'FAILED'), workerBilling.transition(sessionId, 'FAILED'),
    ]);
    assert.ok(outcomes.every(result => result.ok));
    const { billing, alreadySettled } = await workerBilling.transition(sessionId, 'FAILED');
    assert.equal(alreadySettled, true);
    assert.equal(billing.totalDebited, 50);
    assert.equal(billing.totalRefunded, 40);
    assert.equal(billing.netFunded, 10);
    assert.equal(billing.pendingOperation, null);

    const wallet = await api.User.findById(account._id).select('+hostedAgentCreditMutations').lean();
    assert.equal(wallet.generationCredits, 990);
    const entries = await worker.Ledger.find({ userId }).sort({ 'metadata.revision': 1 }).lean();
    assert.deepEqual(entries.map(e => [e.direction, e.amount, e.balanceAfter]), [
      ['debit', 50, 950], ['credit', 40, 990],
    ]);
    assert.ok(entries.every(e => e.metadata.sessionId === sessionId));
    const markerIds = Object.values(wallet.hostedAgentCreditMutations).map(marker => marker.operationId).sort();
    assert.deepEqual(markerIds, entries.map(e => e.idempotencyKey).sort());
  });
});

test('a reused render keeps its source receipt and its new request owns exactly one charge and refund limit', async t => {
  await withDatabase(t, services, async () => {
    const api = await billingModels(processor);
    const worker = await billingModels(listener);
    const { admitPostProcessing } = await serviceImport(processor, 'src/models/api/PostProcessingBilling.js');
    const { stripInheritedBilling } = await serviceImport(processor, 'src/billing/PostProcessingBilling.js');
    const { processSessionCompletionFailure } = await serviceImport(listener, 'src/ExpressSessionStateUpdater.js');
    const { chargeExpressVideoStageCredits } = await serviceImport(listener, 'src/ExpressVideoStageBilling.js');
    const { refundLegacyProvisionalCredits } = await serviceImport(processor, 'src/models/LegacyProvisionalRefund.js');
    await api.Ledger.createIndexes();
    const user = await api.User.create({ generationCredits: 1000, autoRechargeEnabled: false });
    const userId = String(user._id);
    const { insertedId: originalId } = await api.VideoSession.collection.insertOne({
      userId, hostedAgentBilling: { version: 2, totalDebited: 3600, state: 'COMPLETED' },
      provisionalCredits: 3600, sessionReceipt: { finalChargedCredits: 3600 },
      expressGenerationCreditCharges: { totalCharged: 3600, stages: { pipeline: { status: 'CHARGED' } } },
      layers: [{ duration: 5, aiVideoLayer: 'shared.mp4' }], audioLayers: [{ selectedLocalAudioLink: 'shared.wav' }],
    });
    const { insertedId } = await api.VideoSession.collection.insertOne({ userId });
    const destinationId = String(insertedId);
    const originalBefore = await api.VideoSession.collection.findOne({ _id: originalId });
    const admission = { sessionId: destinationId, userId, operation: 'update_outro_image', priceCredits: 75 };
    const admissions = await Promise.all([admitPostProcessing(admission), admitPostProcessing(admission)]);
    assert.equal(String(admissions[0].transactionId), String(admissions[1].transactionId));
    const sourceCopy = await api.VideoSession.findById(originalId).lean();
    delete sourceCopy._id;
    await api.VideoSession.updateOne({ _id: destinationId }, { $set: stripInheritedBilling(sourceCopy) });

    const stage = await chargeExpressVideoStageCredits({ sessionId: destinationId, stageKey: 'image_generation' });
    assert.equal(stage.postProcessingBilled, true);
    assert.equal(stage.creditsCharged, 0);
    // Even stale provisional credits on an old clone cannot be refunded by the legacy recovery path.
    await api.VideoSession.updateOne({ _id: destinationId }, { $set: { provisionalCredits: 3600 } });
    await refundLegacyProvisionalCredits(destinationId);
    await processSessionCompletionFailure(destinationId);
    await processSessionCompletionFailure(destinationId);

    const destination = await worker.VideoSession.findById(destinationId).lean();
    assert.equal(destination.postProcessingBilling.sessionId, destinationId);
    assert.equal(destination.postProcessingBilling.status, 'FAILED');
    assert.equal(destination.postProcessingBilling.creditsCharged, 75);
    assert.equal(destination.postProcessingBilling.refundLimit, 75);
    assert.equal(destination.sessionReceipt.totalDebited, 75);
    assert.equal(destination.sessionReceipt.refunded, 0);
    assert.equal(destination.hostedAgentBilling, undefined);
    assert.equal(destination.legacyProvisionalRefund, undefined);
    assert.equal(destination.provisionalCredits, 0);
    assert.equal(destination.layers[0].aiVideoLayer, 'shared.mp4');
    assert.equal(destination.audioLayers[0].selectedLocalAudioLink, 'shared.wav');
    assert.deepEqual(await api.VideoSession.collection.findOne({ _id: originalId }), originalBefore);
    const wallet = await api.User.findById(user._id).select('+generationCreditDebitReservations').lean();
    assert.equal(wallet.generationCredits, 925);
    const reservations = Object.values(wallet.generationCreditDebitReservations);
    assert.equal(reservations.length, 1);
    const [debit] = reservations;
    const ledger = await worker.Ledger.find({ userId }).lean();
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].direction, 'debit');
    assert.equal(ledger[0].amount, 75);
    assert.equal(ledger[0].idempotencyKey, `post-processing:${destinationId}:admission`);
    assert.equal(debit.idempotencyKey, ledger[0].idempotencyKey);
    assert.equal(String(debit.transactionId), String(ledger[0]._id));
  });
});

test('adapter reroll settlement attributes only this user and session’s completed model debits', async t => {
  await withDatabase(t, services, async () => {
    const api = await billingModels(processor);
    const { admitPostProcessing } = await serviceImport(processor, 'src/models/api/PostProcessingBilling.js');
    const { processSessionCompletionFailure } = await serviceImport(listener, 'src/ExpressSessionStateUpdater.js');
    // The ledger is the historical record of incurred charges. Include unrelated rows
    // in each filter dimension so loss of attribution would materially change this receipt.
    const userId = String(new api.User()._id);
    const otherUserId = String(new api.User()._id);
    const { insertedId } = await api.VideoSession.collection.insertOne({ userId });
    const sessionId = String(insertedId);
    await admitPostProcessing({ sessionId, userId, operation: 'reroll_layers', mode: 'adapter' });
    const ownDebit = { userId, direction: 'debit', metadata: { sessionId }, source: 'video_model_completion' };
    await api.Ledger.insertMany([
      { ...ownDebit, amount: 17.5 }, { ...ownDebit, amount: 1.25, source: 'image_model_completion' },
      { ...ownDebit, amount: 30, userId: otherUserId },
      { ...ownDebit, amount: 40, metadata: { sessionId: 'original-render' } },
      { ...ownDebit, amount: 50, direction: 'credit' },
      { ...ownDebit, amount: 60, source: 'hosted_agent_funding' },
    ]);
    // A stale historical refund counter cannot inflate the customer-facing receipt.
    await api.VideoSession.updateOne({ _id: sessionId }, { $set: { 'postProcessingBilling.creditsRefunded': 99 } });
    await processSessionCompletionFailure(sessionId);
    await processSessionCompletionFailure(sessionId);
    const result = await api.VideoSession.findById(sessionId).lean();
    assert.equal(result.postProcessingBilling.mode, 'adapter');
    assert.equal(result.postProcessingBilling.creditsCharged, 18.75);
    assert.equal(result.postProcessingBilling.refundLimit, 18.75);
    assert.equal(result.sessionReceipt.totalDebited, 18.75);
    assert.equal(result.sessionReceipt.refunded, 18.75);
    assert.equal(result.sessionReceipt.finalChargedCredits, 0);
    assert.equal(await api.Ledger.countDocuments(), 6);
  });
});
