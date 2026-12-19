import { creditWrite } from '@samsar/db';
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
    const account = await api.User.create({ autoRechargeEnabled: false });
    await api.User.updateOne({ _id: account._id }, { $inc: { generationCredits: 1000 } }, creditWrite(1000));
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
    const user = await api.User.create({ autoRechargeEnabled: false });
    await api.User.updateOne({ _id: user._id }, { $inc: { generationCredits: 1000 } }, creditWrite(1000));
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

test('wallet funding, repeated callbacks and a ledger restart move each supported award only once', async t => {
  await withDatabase(t, [processor], async ({ db }) => {
    const { User, Ledger } = await billingModels(processor);
    const { requestApplyCreditsCoupon } = await serviceImport(processor, 'src/models/User.js');
    const { applyCreditsOnce } = await serviceImport(processor, 'src/billing/PaidCredits.js');
    const { createUserPaymentRecord } = await serviceImport(processor, 'src/models/Payment.js');
    const { markExternalPaymentResolved } = await serviceImport(processor, 'src/models/external/User.js');
    const Coupon = await serviceModel(processor, 'src/schema/CouponCode.js');
    const External = await serviceModel(processor, 'src/schema/ExternalUser.js');
    const ExternalPayment = await serviceModel(processor, 'src/schema/ExternalUserPayment.js');
    const user = await User.create({ autoRechargeEnabled: false });
    const userId = String(user._id);
    const balance = async () => (await User.findById(userId).lean()).generationCredits;
    await Ledger.createIndexes();
    await Coupon.create({ couponCode: 'fixture', redemptionActive: true, redemptionType: 'credit',
      redemptionValue: 25, redemptionLimit: 1 });
    const redeem = () => requestApplyCreditsCoupon(userId, { couponCode: 'fixture', redemptionValue: 100 });
    await Promise.allSettled([redeem(), redeem()]);
    assert.equal(await balance(), 25);
    assert.equal(await Ledger.countDocuments({ source: 'coupon_redemption' }), 1);
    await assert.rejects(redeem(), /already redeemed/);

    const payment = { userId, amountPaidCents: 100, paymentStatus: 'paid', currency: 'usd', paymentIntentId: 'payment' };
    const record = await createUserPaymentRecord(payment);
    const pay = () => applyCreditsOnce({ userId, paymentRecordId: record._id, creditsToApply: 100,
      source: 'topup', metadata: { paymentIntentId: 'payment', amountPaidCents: 100 } });
    t.mock.method(Ledger.collection, 'updateOne', async () => { throw new Error('temporary outage'); }, { times: 1 });
    await assert.rejects(pay(), /temporary outage/);
    await Promise.all([pay(), pay()]);
    assert.equal(await balance(), 125);
    assert.equal(await Ledger.countDocuments({ source: 'topup' }), 1);
    assert.equal((await createUserPaymentRecord(payment)).creditsApplied, 100);

    const identity = { internalUserId: userId, externalIdentityKey: 'identity' };
    const external = await External.create({ ...identity, provider: 'partner', externalUserId: 'customer' });
    await ExternalPayment.create({ ...identity, externalUserId: external._id, externalPaymentId: 'ext',
      checkoutSessionId: 'checkout', creditsRequested: 500, amountCents: 500 });
    const resolve = paymentStatus => markExternalPaymentResolved({ internalUserId: userId,
      checkoutSessionId: 'checkout', status: 'succeeded', responsePayload: {
        checkoutSessionId: 'checkout', mode: 'payment', status: 'succeeded', paymentStatus, amountCents: 300, currency: 'usd',
      } });
    await resolve('unpaid');
    assert.equal((await External.findById(external._id)).generationCredits, 0);
    await Promise.all([resolve('paid'), resolve('paid')]);
    assert.equal((await External.findById(external._id)).generationCredits, 300);
    assert.equal((await resolve('paid')).creditsApplied, 300);
    assert.equal(await balance(), 125);
  });
});

test('refunds require a real debit, match its wallet and cannot pay twice', async t => {
  await withDatabase(t, [processor], async () => {
    const { User, Ledger } = await billingModels(processor);
    const { deductGenerationCredits, refundGenerationDebit } = await serviceImport(processor, 'src/models/GenerationCredits.js');
    const { deductExternalUserCredits, creditExternalUserCredits } = await serviceImport(processor, 'src/models/external/User.js');
    const External = await serviceModel(processor, 'src/schema/ExternalUser.js');
    const account = await User.create({ autoRechargeEnabled: false });
    const other = await User.create({ autoRechargeEnabled: false });
    const userId = String(account._id);
    await User.updateOne({ _id: userId }, { $inc: { generationCredits: 20 } }, creditWrite(20));
    const { transactionId } = await deductGenerationCredits(userId, 5, { source: 'test' });
    const refund = (owner, amount) => refundGenerationDebit(owner, transactionId, { source: 'test_refund', amount });
    await assert.rejects(refund(other._id, 5), /matching account/);
    await assert.rejects(refund(userId, 6), /exceeds/);
    await Promise.all([refund(userId, 4), refund(userId, 4)]);
    await assert.rejects(refund(userId, 5), { code: 'CREDIT_OPERATION_CONFLICT' });
    assert.equal((await User.findById(userId)).generationCredits, 19);
    assert.equal(await Ledger.countDocuments({ direction: 'credit' }), 1);
    for (const provider of ['partner', 'samsar_internal']) {
      const externalUser = await External.create({ provider, uniqueKey: provider, internalUserId: userId,
        externalUserId: provider, externalIdentityKey: provider });
      await External.updateOne({ _id: externalUser._id }, { $inc: { generationCredits: 19 } }, creditWrite(19));
      const debit = await deductExternalUserCredits({ externalUser, credits: 4, source: 'embedding_create' });
      assert.equal(debit.remainingCredits, 15);
      const rollback = () => creditExternalUserCredits({ externalUser, transactionId: debit.transactionId,
        source: 'embedding_create_refund' });
      await Promise.all([rollback(), rollback()]);
      assert.equal((await External.findById(externalUser._id)).generationCredits, 19);
      assert.equal((await User.findById(userId)).generationCredits, 19);
    }
  });
});
