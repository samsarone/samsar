import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { Publication } from '../../schema/Publication.js';
import { getPublicationsMediaConfig } from '../AWS.js';

import { buildGalleryEmbeddingText, hydrateGalleryRecommendationPage, rankGalleryRecommendations } from './GalleryService.js';

test('gallery embeddings use prompt and transcript but not mutable taxonomy fields', () => {
  const publication = {
    title: 'Feedback Loops',
    description: 'A robotics explainer.',
    originalPrompt: 'Explain industrial robot control systems.',
    sessionTranscript: {
      scenes: [{
        scene_index: 0,
        type: 'narration',
        visual: 'A robotic arm aligns a component.',
        speaker: '',
      }],
      sounds: [{
        type: 'speech',
        sub_type: 'narration',
        scene_index: 0,
        speaker: 'Narrator',
        text: 'Sensors continuously correct the arm position.',
      }],
    },
    tags: ['legacy robotics'],
    categories: ['Science & Technology'],
    topics: ['industrial automation'],
  };
  const first = buildGalleryEmbeddingText(publication);
  const second = buildGalleryEmbeddingText({
    ...publication,
    tags: ['different legacy tag'],
    categories: ['Education'],
    topics: ['control systems'],
  });

  assert.equal(first, second);
  assert.match(first, /industrial robot control systems/i);
  assert.match(first, /robotic arm aligns a component/i);
  assert.match(first, /sensors continuously correct/i);
  assert.doesNotMatch(first, /legacy robotics/i);
  assert.doesNotMatch(first, /industrial automation/i);
});

test('discovery decays by publication age and preserves similarity and watch history', () => {
  const now = Date.UTC(2026, 11, 7);
  const item = (id, days, fields = {}) => ({
    publicationId: id, sourceCreatedAt: new Date(now - days * 86_400_000), ...fields,
  });
  const records = [
    item('old-hit', 365, { popularityScore: 10, trendingScore: 999, qualityScore: 1 }),
    item('new', 0),
    item('related', 180, { similarityScore: 0.9 }),
    item('already-seen', 0),
    item('active', 1, { popularityScore: 1 }),
  ];
  const results = rankGalleryRecommendations(records, { now, recentlyWatched: new Set(['already-seen']), limit: 5 });
  assert.deepEqual(results.map(({ record }) => record.publicationId), ['related', 'active', 'new', 'old-hit', 'already-seen']);
});

test('creator variety fills the requested list even when one creator dominates', () => {
  const records = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => ({
    publicationId: id, creatorHandle: i === 6 ? 'other' : 'same',
    sourceCreatedAt: new Date(100000 - i * 1000),
  }));
  const options = { now: 100000, recentlyWatched: new Set(), limit: 6 };
  const ids = (items) => rankGalleryRecommendations(items, options).map(x => x.record.publicationId);
  assert.deepEqual(ids(records), ['a', 'b', 'g', 'c', 'd', 'e']);
  assert.deepEqual(ids(records.slice(0, 6)), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('cached recommendations keep their order and use the canonical media and counts', async t => {
  const ids = Array.from({ length: 4 }, () => String(new mongoose.Types.ObjectId()));
  const { cdnUrl, keyPrefix } = getPublicationsMediaConfig();
  const publicUrl = `${cdnUrl.replace(/\/$/, '')}/${keyPrefix}/film.mp4`;
  const row = (id) => ({
    _id: id, videoURL: publicUrl, aspectRatio: '9:16', views: { total: 17 },
    likes: { count: 2 }, commentCount: 4, shares: 1,
  });
  t.mock.method(Publication, 'find', (query) => {
    assert.deepEqual(query, { _id: { $in: ids }, isHidden: { $ne: true }, isDeleted: { $ne: true } });
    return { lean: async () => [row(ids[3]), { ...row(ids[2]), videoURL: 'https://example.test/temp.mp4' }, row(ids[0])] };
  });
  const ranked = { reason: 'similar_to_current', items: ids.map(id => ({ id, stats: { views: 1 } })) };
  const hydrated = await hydrateGalleryRecommendationPage(ranked, 'portrait');
  assert.deepEqual(hydrated.items.map(item => item.id), [ids[0], ids[3]]);
  assert.deepEqual(hydrated.items[0].stats, { views: 17, likes: 2, comments: 4, shares: 1 });
  assert.equal(hydrated.items[0].videoUrl, publicUrl);
  assert.equal(hydrated.reason, ranked.reason);
});
