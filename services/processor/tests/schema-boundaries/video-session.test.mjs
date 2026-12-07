import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceModel } from './harness.mjs';

const sessionPath = 'src/schema/VideoSession.js';
const queuePath = 'src/schema/AIVideoLayerGeneration.js';
const sessionId = '507f191e810c19729de860aa';
const layerId = '507f191e810c19729de860ab';

function branchFixture() {
  return {
    pathId: 'fork', duration: 2, editorLabel: 'v1',
    timeline: [{
      sequenceIndex: 0, durationOffset: 0, duration: 2, layerId,
      frames: ['old-frame.png'], frameGenerationPending: true,
      legacyTransition: { preset: 'crossfade' },
    }],
  };
}

test('Express retiming retains branch metadata and the frame worker can validate the resulting legacy timeline', async () => {
  const Express = await serviceModel('samsar_express_video_listener', sessionPath);
  const Frames = await serviceModel('samsar_frames_processor', sessionPath);
  const session = Express.hydrate({ _id: sessionId, branchRenderPaths: [branchFixture()] });
  session.branchRenderPaths[0].duration = 3;
  session.branchRenderPaths[0].timeline[0].duration = 3;
  session.markModified('branchRenderPaths');
  const changed = session.getChanges().$set.branchRenderPaths;
  assert.equal(changed[0].duration, 3);
  assert.equal(changed[0].timeline[0].duration, 3);
  assert.equal(changed[0].editorLabel, 'v1');
  assert.deepEqual(changed[0].timeline[0].legacyTransition, { preset: 'crossfade' });

  const frames = Frames.hydrate({ _id: sessionId, branchRenderPaths: changed });
  await frames.validate();
  const [branch] = frames.toObject().branchRenderPaths;
  assert.equal(branch.timeline[0].layerId, layerId);
  assert.equal(branch.timeline[0].duration, 3);
  assert.equal(branch.editorLabel, 'v1');
  assert.deepEqual(branch.timeline[0].legacyTransition, { preset: 'crossfade' });
  assert.equal(Object.hasOwn(branch, '_id'), false);
  assert.equal(Object.hasOwn(branch.timeline[0], '_id'), false);
  delete changed[0].timeline[0].layerId;
  const invalid = new Frames({ branchRenderPaths: changed }).validateSync();
  assert.equal(invalid.errors['branchRenderPaths.0.timeline.0.layerId'].kind, 'required');
});

test('frame and render models cast nested updates while retaining the branch conditions', async t => {
  const Frames = await serviceModel('samsar_frames_processor', sessionPath);
  const Renderer = await serviceModel('samsar_video_generator', sessionPath);
  const pendingPath = 'branchRenderPaths.0.timeline.0.frameGenerationPending';
  const durationPath = 'branchRenderPaths.0.timeline.0.duration';
  const filter = { _id: sessionId, 'branchRenderPaths.0.pathId': 'fork', [pendingPath]: true };
  for (const Model of [Frames, Renderer]) {
    const write = t.mock.method(Model.collection, 'updateOne', async () => ({ acknowledged: true }));
    await Model.updateOne(filter, { $set: { [durationPath]: '2.5', [pendingPath]: 'false' } });
    assert.equal(write.mock.callCount(), 1);
    const [sentFilter, update] = write.mock.calls[0].arguments;
    assert.equal(sentFilter._id.toHexString(), sessionId);
    assert.equal(sentFilter['branchRenderPaths.0.pathId'], 'fork');
    assert.equal(sentFilter[pendingPath], true);
    assert.equal(update.$set[durationPath], 2.5);
    assert.equal(update.$set[pendingPath], false);
    assert.equal(Object.hasOwn(update.$set, 'branchRenderPaths'), false);
  }
});

test('AI and audio positional writes keep the layer identifier and cast only the targeted fields', async t => {
  const cases = [
    ['samsar_ai_video_layer_generator', 'layers', 'aiVideoGenerationPending', 'false', false],
    ['samsar_audio_generator', 'audioLayers', 'duration', '2.75', 2.75],
  ];
  for (const [service, layers, field, input, expected] of cases) {
    const Model = await serviceModel(service, sessionPath);
    const write = t.mock.method(Model.collection, 'updateOne', async () => ({ acknowledged: true }));
    const path = layers + '.$.' + field;
    const idPath = layers + '._id';
    await Model.updateOne({ _id: sessionId, [idPath]: layerId }, { $set: { [path]: input } });
    assert.equal(write.mock.callCount(), 1);
    const [sentFilter, update] = write.mock.calls[0].arguments;
    assert.equal(sentFilter[idPath].toHexString(), layerId);
    assert.equal(update.$set[path], expected);
    assert.equal(Object.hasOwn(update.$set, layers), false);
  }
});

test('queue tone defaults remain producer-specific and explicit choices survive another producer’s model', async () => {
  const ApiJob = await serviceModel('samsar_processor', queuePath);
  const WorkerJob = await serviceModel('samsar_ai_video_layer_generator', queuePath);
  for (const [Writer, Reader, tone] of [[ApiJob, WorkerJob, 'cinematic'], [WorkerJob, ApiJob, 'grounded']]) {
    const created = new Writer().toObject();
    assert.equal(created.videoTone, tone);
    assert.equal(Reader.hydrate(created).videoTone, tone);
    assert.equal(created.expireAt, null);
    assert.equal(created.status, 'INIT');
    assert.equal(created.rowLocked, false);
  }
});

test('AI worker query preserves lease fences and provider identifiers received by the database driver', async t => {
  const Job = await serviceModel('samsar_ai_video_layer_generator', queuePath);
  const write = t.mock.method(Job.collection, 'updateOne', async () => ({ acknowledged: true }));
  const deadline = '2031-09-08T12:00:00.000Z';
  await Job.updateOne({
    _id: sessionId, status: 'INIT', requestOwner: 'winner',
    requestLeaseExpiresAt: { $gt: deadline }, providerSubmissionAttemptId: 'attempt-a',
  }, { $set: {
    generationId: 'provider-a', submittedAdapter: 'fal', status: 'PENDING',
    videoBillingNativeReceipt: { request: 'provider-a' }, expireAt: null,
  } });
  assert.equal(write.mock.callCount(), 1);
  const [filter, update] = write.mock.calls[0].arguments;
  assert.equal(filter._id.toHexString(), sessionId);
  assert.equal(filter.requestLeaseExpiresAt.$gt.toISOString(), deadline);
  assert.equal(filter.requestOwner, 'winner');
  assert.equal(filter.status, 'INIT');
  assert.equal(filter.providerSubmissionAttemptId, 'attempt-a');
  assert.equal(update.$set.submittedAdapter, 'fal');
  assert.equal(update.$set.generationId, 'provider-a');
  assert.equal(update.$set.status, 'PENDING');
  assert.deepEqual(update.$set.videoBillingNativeReceipt, { request: 'provider-a' });
  assert.equal(update.$set.expireAt, null);
});
