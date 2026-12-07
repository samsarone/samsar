import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceImport, serviceModel } from './harness.mjs';
import { galleryCollections, mailTestOptions } from './secondary-fixtures.mjs';

test('cleanup asks for live session flags and checks string and BSON references across job queues', async () => {
  const VideoSession = await serviceModel('processor', 'src/schema/VideoSession.js');
  const { createFrameCleanupStateLoader } = await serviceImport('task-processor', 'src/FrameCleanupSessionState.js');
  const { _id } = new VideoSession();
  const lower = _id.toHexString();
  const upper = lower.toUpperCase();
  const queues = new Set();
  const database = async () => ({
    collection(name) {
      return {
        async findOne(filter, { projection }) {
          if (name === 'videosessions') {
            assert.equal(filter._id._bsontype, 'ObjectId');
            assert.equal(filter._id.toHexString(), lower);
            for (const field of [
              'videoLink', 'videoGenerationPending', 'layers.framesGenerationPending',
              'branchRenderPaths.timeline.framesGenerationPending', 'global_videos.framesGenerationPending',
            ]) assert.equal(projection[field], 1, field);
            return { _id, videoLink: 'finished.mp4' };
          }
          queues.add(name);
          assert.deepEqual(projection, { _id: 1 });
          const fields = Object.assign({}, ...filter.$or);
          for (const field of ['sessionId', 'videoSessionId']) {
            const ids = fields[field].$in;
            assert.ok(ids.includes(lower), field);
            assert.ok(ids.includes(upper), field);
            assert.ok(ids.some(value => value?._bsontype === 'ObjectId' && value.toHexString() === lower), field);
          }
          return null;
        },
      };
    },
  });
  const state = await createFrameCleanupStateLoader({ database })(upper);
  assert.equal(state.session.videoLink, 'finished.mp4');
  assert.equal(state.hasActiveJobs, false);
  assert.deepEqual(queues, new Set(['framegenerations', 'videogenerations', 'audiogenerations', 'aivideolayergenerations']));
});

test('mail worker hydrates a processor invoice and sends its retry fields through Mongoose', mailTestOptions, async (t) => {
  const Producer = await serviceModel('processor', 'src/schema/InvoiceNotification.js');
  const MailWorker = await serviceModel('mail-processor', 'schema/InvoiceNotification.js');
  assert.equal(Producer.collection.name, 'invoicenotifications');
  assert.equal(MailWorker.collection.name, Producer.collection.name);
  const invoice = new Producer({ stripeInvoiceId: 'invoice-schema-boundary', amountPaidCents: 900 });
  const claimed = MailWorker.hydrate(invoice.toObject());
  assert.equal(claimed.status, 'PENDING');
  assert.equal(claimed.amountPaidCents, 900);
  assert.ok(claimed.sendAfter instanceof Date);
  const retryAt = new Date('2025-02-12T15:20:00Z');
  const write = t.mock.method(MailWorker.collection, 'updateOne', async () => ({ matchedCount: 1 }));
  await MailWorker.updateOne(
    { _id: invoice.id },
    { $set: { status: 'PENDING', lastErrorCode: 'Timeout', lastRetryAt: retryAt }, $inc: { retryCount: 1 } },
  );
  const [filter, change] = write.mock.calls[0].arguments;
  assert.equal(filter._id.toHexString(), invoice.id);
  assert.deepEqual(change.$inc, { retryCount: 1 });
  assert.equal(change.$set.lastErrorCode, 'Timeout');
  assert.deepEqual(change.$set.lastRetryAt, retryAt);
  const roundtrip = Producer.hydrate({ ...claimed.toObject(), ...change.$set, retryCount: 1 });
  roundtrip.creditsApplied = 900;
  assert.deepEqual(roundtrip.getChanges(), { $set: { creditsApplied: 900 } });
});

test('processor registers gallery models on the requested alternate connection', async (t) => {
  const Session = await serviceModel('processor', 'src/schema/VideoSession.js');
  const rootConnection = Session.db;
  const isolated = new rootConnection.base.Mongoose({ autoCreate: false, autoIndex: false }).connection;
  const { getGalleryModels } = await serviceImport('processor', 'src/models/gallery/GalleryDatabase.js');
  // Exercise the actual gallery registrar with two disconnected registries.
  t.mock.method(rootConnection.base, 'connect', async () => rootConnection.base);
  const useDb = t.mock.method(rootConnection, 'useDb', () => isolated);
  const models = await getGalleryModels();
  assert.equal(await getGalleryModels(), models);
  assert.equal(useDb.mock.callCount(), 1);
  assert.deepEqual(useDb.mock.calls[0].arguments, ['SamsarGallery', { useCache: true }]);
  for (const [name, collection] of Object.entries(galleryCollections)) {
    assert.equal(models[name].db, isolated, name);
    assert.equal(models[name].collection.name, collection, name);
    assert.equal(rootConnection.models[name], undefined, name);
  }
});
