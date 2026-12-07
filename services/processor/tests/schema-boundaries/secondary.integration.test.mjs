import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceImport, serviceModel, withDatabase } from './harness.mjs';
import { galleryCollections, mailTestOptions } from './secondary-fixtures.mjs';

test('frame cleanup sees processor jobs and legacy BSON identifiers in all four queues', async (t) => {
  await withDatabase(t, ['processor', 'task-processor'], async ({ db }) => {
    const VideoSession = await serviceModel('processor', 'src/schema/VideoSession.js');
    const { createFrameCleanupStateLoader } = await serviceImport('task-processor', 'src/FrameCleanupSessionState.js');
    const load = createFrameCleanupStateLoader();
    const session = await VideoSession.create({ videoLink: 'finished.mp4' });
    const sessionId = session._id.toHexString();
    const uppercaseId = sessionId.toUpperCase();
    assert.equal((await load(uppercaseId)).session.videoLink, 'finished.mp4');
    assert.equal((await load(uppercaseId)).hasActiveJobs, false);

    const queues = [
      ['FrameGeneration', 'framegenerations', 'sessionId'],
      ['VideoGeneration', 'videogenerations', 'videoSessionId'],
      ['AudioGeneration', 'audiogenerations', 'sessionId'],
      ['AIVideoLayerGeneration', 'aivideolayergenerations', 'sessionId'],
    ];
    for (const [modelName, collectionName, field] of queues) {
      const Job = await serviceModel('processor', `src/schema/${modelName}.js`);
      const collection = db.collection(collectionName);
      const current = await Job.create({ [field]: sessionId });
      assert.equal((await collection.findOne({ _id: current._id }))[field], sessionId);
      assert.equal((await load(uppercaseId)).hasActiveJobs, true, modelName);
      await Job.deleteOne({ _id: current._id });

      const legacy = await collection.insertOne({ [field]: session._id });
      assert.equal((await load(sessionId)).hasActiveJobs, true, `${modelName} BSON ObjectId`);
      await collection.deleteOne({ _id: legacy.insertedId });
      assert.equal((await load(sessionId)).hasActiveJobs, false, modelName);
    }

    await VideoSession.deleteOne({ _id: session._id });
    assert.deepEqual(await load(sessionId), { session: null, hasActiveJobs: false });
  });
});

test('mail retry state survives a processor update to its invoice notification', mailTestOptions, async (t) => {
  await withDatabase(t, ['processor', 'mail-processor'], async ({ db }) => {
    const Producer = await serviceModel('processor', 'src/schema/InvoiceNotification.js');
    const MailWorker = await serviceModel('mail-processor', 'schema/InvoiceNotification.js');
    const invoice = await Producer.create({
      stripeInvoiceId: 'invoice-schema-boundary',
      amountPaidCents: 900,
      metadata: { purpose: 'credits' },
    });
    const claim = await MailWorker.findOneAndUpdate(
      { _id: invoice._id, status: 'PENDING', sendAfter: { $lte: new Date() } },
      { $set: { status: 'PROCESSING', processingStartedAt: new Date() }, $inc: { processingAttempts: 1 } },
      { new: true },
    );
    assert.ok(claim);
    assert.equal(claim.stripeInvoiceId, invoice.stripeInvoiceId);
    assert.equal(claim.amountPaidCents, 900);
    const retryAt = new Date();
    const retried = await MailWorker.updateOne(
      { _id: claim._id, status: 'PROCESSING' },
      { $set: { status: 'PENDING', lastRetryAt: retryAt, lastErrorCode: 'Timeout' }, $inc: { retryCount: 1 } },
    );
    assert.equal(retried.modifiedCount, 1);
    invoice.creditsApplied = 900;
    await invoice.save();
    const stored = await db.collection('invoicenotifications').findOne({ _id: invoice._id });
    assert.equal(stored.status, 'PENDING');
    assert.equal(stored.creditsApplied, 900);
    assert.equal(stored.processingAttempts, 1);
    assert.equal(stored.retryCount, 1);
    assert.deepEqual(stored.lastRetryAt, retryAt);
    assert.equal(stored.lastErrorCode, 'Timeout');
    assert.deepEqual(stored.metadata, { purpose: 'credits' });
  });
});

test('gallery registration caches models on its separate connection and writes only there', async (t) => {
  await withDatabase(t, ['processor'], async ({ db }) => {
    const Session = await serviceModel('processor', 'src/schema/VideoSession.js');
    const rootConnection = Session.db;
    const { getGalleryDatabase, getGalleryModels } = await serviceImport('processor', 'src/models/gallery/GalleryDatabase.js');
    const connection = await getGalleryDatabase();
    assert.equal(connection.getClient(), rootConnection.getClient());
    assert.equal(connection.name, 'SamsarGallery');
    assert.notEqual(connection.name, db.databaseName);
    const models = await getGalleryModels();
    assert.equal(await getGalleryModels(), models);
    for (const [name, collection] of Object.entries(galleryCollections)) {
      assert.equal(models[name].db, connection, name);
      assert.equal(models[name].collection.name, collection, name);
      assert.equal(rootConnection.models[name], undefined, name);
    }
    await Promise.all(Object.values(models).map(model => model.init()));
    const record = await models.GallerySyncState.create({ key: 'isolation' });
    const query = { _id: record._id };
    assert.equal((await connection.db.collection('gallery_sync_state').findOne(query)).key, 'isolation');
    assert.equal(await db.collection('gallery_sync_state').findOne(query), null);
  });
});
