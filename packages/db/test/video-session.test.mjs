import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

function videoSession(service) {
  return getModel(new mongoose.Mongoose().connection, 'VideoSession', { service });
}

// Match actual persisted BSON types, including ObjectId, Date, and Binary.
function persisted(value) {
  return mongoose.mongo.BSON.deserialize(mongoose.mongo.BSON.serialize({ value })).value;
}

test('non-owning readers preserve sparse branch, audio, publication and overlay payloads', async () => {
  const Model = videoSession('audio-generator');
  const partial = {
    global_audio_layers: [{ selectedRemoteAudioLink: 'voice.wav' }],
    global_videos: [{ legacy: { asset: 'overlay' } }],
    branchedAudioLayers: [{ languageCode: 'th' }],
    branchedLayers: [{ imageSession: { activeItemList: [{ type: 'image' }] } }],
    publishedGenerationModels: { version: 1 },
  };
  const id = new mongoose.Types.ObjectId();
  for (const doc of [new Model(partial), Model.hydrate({ _id: id, ...partial })]) {
    await doc.validate();
    const result = doc.toObject();
    for (const [name, value] of Object.entries(partial)) assert.deepEqual(result[name], value, name);
  }
  const historical = Model.hydrate({ _id: id, ...partial });
  historical.frameGenerationPending = true;
  const changes = historical.getChanges().$set;
  for (const name of Object.keys(partial)) assert.ok(!Object.hasOwn(changes, name), name);
  assert.equal(changes.frameGenerationPending, true);

  const Producer = videoSession('processor');
  const Renderer = videoSession('video-generator');
  assert.ok(new Producer(partial).validateSync()?.errors['publishedGenerationModels.source']);
  assert.ok(new Renderer(partial).validateSync()?.errors['branchedLayers.0.imageSession.userId']);
});

test('processors and Express accept historical Mixed branch BSON through edits and validated updates', async t => {
  const id = new mongoose.Types.ObjectId();
  const when = new Date('2025-03-14T00:00:00Z');
  // The processor and Express listener originally declared this path as
  // Mixed[]. Use that declaration as the oracle for legal historical values.
  const oracleMongoose = new mongoose.Mongoose();
  const Historical = oracleMongoose.model('HistoricalBranches', new oracleMongoose.Schema({
    branchRenderPaths: [oracleMongoose.Schema.Types.Mixed],
  }));
  const fixtures = [
    ['archive-reference', 12, null, id, when],
    [{ pathId: id, duration: 'unavailable', timeline: ['old-scene'], privateData: { when } }],
    [{ pathId: 'main', timeline: [{ layerId: id, duration: '1.50', durationOffset: 0 }] }],
  ];
  for (const service of ['processor', 'express-video-listener']) {
    const Model = videoSession(service);
    const write = t.mock.method(Model.collection, 'updateOne', async () => ({ acknowledged: true, matchedCount: 1 }));
    for (const original of fixtures) {
      const expected = persisted(new Historical({ branchRenderPaths: original }).toObject().branchRenderPaths);
      const document = Model.hydrate({ _id: id, branchRenderPaths: original });
      const created = new Model({ branchRenderPaths: original });
      for (const doc of [document, created]) {
        await doc.validate();
        assert.ok(doc.validateSync() == null);
        assert.deepEqual(persisted(doc.toObject().branchRenderPaths), expected);
      }
      document.frameGenerationPending = true;
      assert.equal(Object.hasOwn(document.getChanges().$set, 'branchRenderPaths'), false);
      document.markModified('branchRenderPaths');
      await document.save();
      assert.deepEqual(persisted(write.mock.calls.at(-1).arguments[1].$set.branchRenderPaths), expected);
      await Model.updateOne({ _id: id }, { $set: { branchRenderPaths: original } }, { runValidators: true });
      assert.deepEqual(persisted(write.mock.calls.at(-1).arguments[1].$set.branchRenderPaths), expected);
      assert.deepEqual(persisted(original), expected, 'the raw input remains reusable');
    }
    await Model.updateOne({ _id: id }, { $set: { 'branchRenderPaths.0.duration': 'unknown' } }, { runValidators: true });
    assert.equal(write.mock.calls.at(-1).arguments[1].$set['branchRenderPaths.0.duration'], 'unknown');
  }
});

test('structured branch timelines retain dirty tracking and per-worker validation without generated IDs', async () => {
  const branch = { pathId: 'main', duration: 2, timeline: [
    { sequenceIndex: 0, layerId: 'scene-a', duration: 2, durationOffset: 0, extra: { source: 'editor' } },
  ] };
  for (const service of ['processor', 'express-video-listener', 'frames-processor', 'video-generator']) {
    const Model = videoSession(service);
    const doc = Model.hydrate({ _id: new mongoose.Types.ObjectId(), branchRenderPaths: [branch] });
    await doc.validate();
    doc.branchRenderPaths[0].timeline[0].duration = 3;
    assert.equal(doc.getChanges().$set['branchRenderPaths.0.timeline.0.duration'], 3);
    const stored = doc.toObject().branchRenderPaths[0];
    assert.equal(Object.hasOwn(stored, '_id'), false);
    assert.equal(Object.hasOwn(stored.timeline[0], '_id'), false);
    assert.deepEqual(stored.timeline[0].extra, { source: 'editor' });
  }
  const Frames = videoSession('frames-processor');
  assert.ok(new Frames({ branchRenderPaths: [{ pathId: 'main', duration: 2, timeline: [{}] }] })
    .validateSync()?.errors['branchRenderPaths.0.timeline.0.layerId']);
});
