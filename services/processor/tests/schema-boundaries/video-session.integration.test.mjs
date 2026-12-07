import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceModel, withDatabase } from './harness.mjs';

const processor = 'samsar_processor';
const express = 'samsar_express_video_listener';
const frames = 'samsar_frames_processor';
const renderer = 'samsar_video_generator';
const assistant = 'samsar_assistant_query_processor';
const ai = 'samsar_ai_video_layer_generator';
const audio = 'samsar_audio_generator';
const sessionPath = 'src/schema/VideoSession.js';
const queuePath = 'src/schema/AIVideoLayerGeneration.js';

test('Express and render workers round-trip mixed and typed branch timelines in a sparse legacy session', async t => {
  const services = [processor, express, frames, renderer];
  await withDatabase(t, services, async ({ db }) => {
    const [Processor, Express, Frames, Renderer] = await Promise.all(services.map(s => serviceModel(s, sessionPath)));
    const sessions = db.collection('videosessions');
    const alternate = { pathId: 'alternate', duration: 1, timeline: [], routingHint: 'keep' };
    const { insertedId } = await sessions.insertOne({
      userId: 'branch-owner',
      branchRenderPaths: [{
        pathId: 'main', duration: 2, routingHint: 'preserve-on-retime',
        timeline: [{
          sequenceIndex: 0, layerId: 'scene-a', duration: 2, durationOffset: 0,
          frameGenerationPending: true, editorMetadata: { crop: 'portrait' },
        }],
      }, alternate],
    });
    const id = insertedId.toHexString();

    // Express retimes a Mixed array then explicitly marks it for persistence.
    const expressSession = await Express.findById(id).orFail();
    expressSession.branchRenderPaths[0].duration = 3;
    expressSession.branchRenderPaths[0].timeline[0].duration = 3;
    expressSession.markModified('branchRenderPaths');
    await expressSession.save();

    // The frame worker fences dotted updates by branch and stage. Replaying the
    // same claim after completion must not change this branch or its sibling.
    const frameFilter = {
      _id: id,
      'branchRenderPaths.0.pathId': 'main',
      'branchRenderPaths.0.timeline.0.frameGenerationPending': true,
    };
    const frameUpdate = { $set: {
      'branchRenderPaths.0.timeline.0.frames': ['frame-0.png'],
      'branchRenderPaths.0.timeline.0.frameGenerationPending': false,
      'branchRenderPaths.0.frameGenerationStatus': 'COMPLETED',
    } };
    assert.equal((await Frames.updateOne(frameFilter, frameUpdate)).modifiedCount, 1);
    assert.equal((await Frames.updateOne(frameFilter, frameUpdate)).matchedCount, 0);

    const ready = await Renderer.findById(id).orFail();
    assert.equal(ready.branchRenderPaths[0].frameGenerationStatus, 'COMPLETED');
    assert.deepEqual(Array.from(ready.branchRenderPaths[0].timeline[0].frames), ['frame-0.png']);
    assert.equal((await Renderer.updateOne(
      { _id: id, 'branchRenderPaths.0.pathId': 'main' },
      { $set: { 'branchRenderPaths.0.videoLink': 'render-main.mp4' } },
    )).modifiedCount, 1);

    const result = await Processor.findById(id).lean().orFail();
    const [main, sibling] = result.branchRenderPaths;
    assert.equal(main.videoLink, 'render-main.mp4');
    assert.equal(main.duration, 3);
    assert.equal(main.timeline[0].duration, 3);
    assert.equal(main.timeline[0].frameGenerationPending, false);
    assert.deepEqual(main.timeline[0].editorMetadata, { crop: 'portrait' });
    assert.equal(main.routingHint, 'preserve-on-retime');
    assert.equal(Object.hasOwn(main, '_id'), false);
    assert.equal(Object.hasOwn(main.timeline[0], '_id'), false);
    assert.deepEqual(sibling, alternate);
  });
});

test('positional layer and audio updates preserve sibling media, nested ids, and fields unknown to older readers', async t => {
  const services = [processor, ai, audio, assistant];
  await withDatabase(t, services, async ({ db }) => {
    const [Processor, AI, Audio, Assistant] = await Promise.all(services.map(s => serviceModel(s, sessionPath)));
    const session = await Processor.create({
      userId: '507f191e810c19729de860ea',
      layers: [{
        imageSession: {
          userId: '507f191e810c19729de860ea',
          activeItemList: [{ type: 'image', id: 'item-a', canvasPlacement: { x: 10 } }],
        },
        aiVideoGenerationPending: true, editorMetadata: { mask: 'base.png' },
      }, { aiVideoLayer: 'complete.mp4', hasAiVideoLayer: true }],
      audioLayers: [{ isTimelineLocked: true, generationType: 'speech' }],
      videoBillingDebits: { 'request-a': { state: 'settled', credits: 27 } },
      legacySessionMetadata: { version: 0 },
    });
    const id = session.id;
    const [layerId, siblingId] = session.layers.map(layer => layer.id);
    const audioId = session.audioLayers[0].id;
    const itemId = session.layers[0].imageSession.activeItemList[0]._id.toHexString();
    const sessions = db.collection('videosessions');
    const before = await sessions.findOne({ userId: session.userId });

    const [videoUpdate, audioUpdate] = await Promise.all([
      AI.updateOne({ _id: id, 'layers._id': layerId }, { $set: {
        'layers.$.aiVideoLayer': 'generated.mp4',
        'layers.$.aiVideoGenerationPending': false,
        'layers.$.aiVideoGenerationStatus': 'COMPLETED',
      } }),
      Audio.updateOne({ _id: id, 'audioLayers._id': audioId }, { $set: {
        'audioLayers.$.selectedRemoteAudioLink': 'speech.mp3',
        'audioLayers.$.generationStatus': 'COMPLETED',
      } }),
    ]);
    assert.equal(videoUpdate.modifiedCount, 1);
    assert.equal(audioUpdate.modifiedCount, 1);
    const olderReader = await Assistant.findById(id).orFail();
    olderReader.frameGenerationPending = true;
    await olderReader.save();

    const after = await sessions.findOne({ _id: before._id });
    assert.equal(after.frameGenerationPending, true);
    assert.equal(after.layers[0]._id.toHexString(), layerId);
    assert.equal(after.layers[0].aiVideoLayer, 'generated.mp4');
    assert.equal(after.layers[0].aiVideoGenerationPending, false);
    assert.equal(after.layers[0].aiVideoGenerationStatus, 'COMPLETED');
    assert.equal(after.layers[1]._id.toHexString(), siblingId);
    assert.deepEqual(after.layers[1], before.layers[1]);
    assert.deepEqual(after.layers[0].editorMetadata, { mask: 'base.png' });
    const image = after.layers[0].imageSession;
    assert.equal(Object.hasOwn(image, '_id'), false);
    assert.equal(image.activeItemList[0]._id.toHexString(), itemId);
    assert.deepEqual(image.activeItemList[0].canvasPlacement, { x: 10 });
    assert.equal(after.audioLayers[0]._id.toHexString(), audioId);
    assert.equal(after.audioLayers[0].isTimelineLocked, true);
    assert.equal(after.audioLayers[0].selectedRemoteAudioLink, 'speech.mp3');
    assert.equal(after.audioLayers[0].generationStatus, 'COMPLETED');
    assert.deepEqual(after.videoBillingDebits, before.videoBillingDebits);
    assert.deepEqual(after.legacySessionMetadata, before.legacySessionMetadata);
  });
});

test('AI job producer defaults, lease ownership, adapter affinity and receipts survive queue handoffs', async t => {
  const services = [processor, express, ai];
  await withDatabase(t, services, async ({ db }) => {
    const [Processor, Express, Worker] = await Promise.all(services.map(s => serviceModel(s, queuePath)));
    const jobs = db.collection('aivideolayergenerations');
    const [apiJob, workerJob] = await Promise.all([
      Processor.create({ sessionId: 'api' }), Worker.create({ sessionId: 'worker' }),
    ]);
    assert.equal((await Worker.findById(apiJob.id).orFail()).videoTone, 'cinematic');
    assert.equal((await Processor.findById(workerJob.id).orFail()).videoTone, 'grounded');

    const job = await Express.create({
      sessionId: 'express', layerId: 'scene-a', generationType: 'lip_sync',
      videoBillingPolicy: 'metered', videoBillingReceiptId: 'receipt-a',
      promptSeedContext: { transcript: 'hello' },
    });
    const before = await jobs.findOne({ sessionId: 'express' });
    assert.equal(before.status, 'INIT');
    assert.equal(before.expireAt, null);
    const leaseEnd = new Date(Date.now() + 60_000);
    const attempts = await Promise.all(['owner-a', 'owner-b'].map(requestOwner =>
      Worker.findOneAndUpdate(
        { _id: job.id, status: 'INIT', rowLocked: false },
        { $set: { rowLocked: true, requestOwner, requestLeaseExpiresAt: leaseEnd } },
        { new: true },
      ),
    ));
    const owners = attempts.filter(Boolean);
    assert.equal(owners.length, 1);
    const owner = owners[0].requestOwner;
    const otherOwner = owner === 'owner-a' ? 'owner-b' : 'owner-a';
    assert.equal((await Worker.updateOne(
      { _id: job.id, requestOwner: otherOwner }, { $set: { generationId: 'stale' } },
    )).matchedCount, 0);
    const receipt = { provider: 'fal', requestId: 'provider-a' };
    assert.equal((await Worker.updateOne(
      { _id: job.id, requestOwner: owner, requestLeaseExpiresAt: { $gte: leaseEnd } },
      { $set: {
        generationId: 'provider-a', submittedAdapter: 'fal', status: 'PENDING',
        videoBillingNativeReceipt: receipt, providerSubmissionAttemptId: 'attempt-a',
      } },
    )).modifiedCount, 1);
    await Processor.updateOne({ _id: job.id }, { $inc: { numRetries: 1 } });

    const persisted = await Express.findById(job.id).lean().orFail();
    assert.equal(persisted.submittedAdapter, 'fal');
    assert.equal(persisted.generationId, 'provider-a');
    assert.equal(persisted.status, 'PENDING');
    assert.equal(persisted.providerSubmissionAttemptId, 'attempt-a');
    assert.equal(persisted.numRetries, 1);
    assert.equal(persisted.videoBillingReceiptId, 'receipt-a');
    assert.deepEqual(persisted.videoBillingNativeReceipt, receipt);
    assert.deepEqual(persisted.promptSeedContext, { transcript: 'hello' });
    assert.equal(persisted.expireAt, null);
  });
});
