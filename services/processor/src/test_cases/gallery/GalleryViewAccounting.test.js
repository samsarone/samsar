import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';

// Use a disposable Mongo deployment. Gallery models use the SamsarGallery
// database on the same connection as the canonical publications.
const testUri = process.env.GALLERY_TEST_MONGO_URL;

test('overlapping playback events, retries and later viewing windows reconcile to canonical totals', {
  skip: !testUri && 'Set GALLERY_TEST_MONGO_URL to a disposable Mongo deployment',
}, async (t) => {
  await mongoose.connect(testUri);
  const { Publication } = await import('../../schema/Publication.js');
  const { getGalleryModels } = await import('../../models/gallery/GalleryDatabase.js');
  const { recordGalleryView } = await import('../../models/gallery/GalleryService.js');
  const { GalleryWatchHistory, GalleryPublication } = await getGalleryModels();
  const publicationId = new mongoose.Types.ObjectId().toString();
  t.after(async () => {
    try {
      await Promise.all([
        GalleryWatchHistory.deleteMany({ publicationId }),
        GalleryPublication.deleteOne({ publicationId }),
        Publication.deleteOne({ _id: publicationId }),
      ]);
    } finally {
      await mongoose.disconnect();
    }
  });
  await GalleryWatchHistory.init();
  await Publication.create({ _id: publicationId, videoURL: 'https://example.test/video.mp4' });
  // An existing average with no completionSum exercises pre-upgrade data.
  await Publication.updateOne({ _id: publicationId }, { $set: {
    'views.total': 2, 'views.unique': 2, 'views.averageCompletionRate': 0.5,
  } });
  const send = (viewerId, eventType, watchTimeMs) =>
    recordGalleryView({ viewerId, publicationId, eventType, watchTimeMs, durationMs: 10_000 });
  const events = await Promise.all([
    send('a', 'progress', 5000), send('a', 'view', 0),
    send('a', 'complete', 10000), send('a', 'complete', 10000),
  ]);
  assert.equal(events.filter(event => event.countedView).length, 1);
  assert.equal(events.filter(event => event.uniqueView).length, 1);
  assert.equal(events.filter(event => event.completed).length, 1);
  await send('b', 'progress', 5000);
  await GalleryWatchHistory.updateOne({ publicationId, viewerId: 'a' }, {
    $set: { lastCountedAt: new Date(Date.now() - 7 * 3600_000) },
  });
  const replay = await send('a', 'complete', 10000);
  assert.equal(replay.countedView, true);
  assert.equal(replay.uniqueView, false);
  const { views } = await Publication.findById(publicationId).lean();
  assert.equal(views.total, 5);
  assert.equal(views.unique, 4);
  assert.equal(views.completed, 2);
  assert.equal(views.watchTimeMs, 25000);
  assert.equal(views.averageWatchTimeMs, 5000);
  assert.equal(views.averageCompletionRate, 0.7);
});
