import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { Publication } from '../../schema/Publication.js';
import { getRecommendedPublicationPage } from './RecommendedFeed.js';

const day = 86_400_000;
const now = Date.UTC(2026, 10, 23);
function publication(daysAgo, views, sequence = 0) {
  const createdAt = new Date(now - daysAgo * day);
  const seconds = Math.floor(createdAt.getTime() / 1000).toString(16);
  const _id = new mongoose.Types.ObjectId(seconds + sequence.toString(16).padStart(16, '0'));
  return { _id, createdAt, views: { total: views } };
}

function source(t, publications, discovery = false) {
  const baseQuery = { $and: [{ isHidden: false }] };
  const filters = { language: 'en', videoModel: 'HAPPYHORSEI2V' };
  t.mock.method(Publication, 'find', query => {
    assert.deepEqual(query.$and, baseQuery.$and);
    let matches = publications.filter(item => !item.isHidden);
    if (query._id?.$lt) matches = matches.filter(item => String(item._id) < query._id.$lt);
    if (query._id?.$in) matches = matches.filter(item => query._id.$in.includes(String(item._id)));
    return {
      select(fields) {
        assert.deepEqual(fields, {
          _id: 1, createdAt: 1, 'views.total': 1,
          ...(discovery ? { 'likes.count': 1, shares: 1, commentCount: { $cond: [{ $isArray: '$comments' }, { $size: '$comments' }, 0] } } : {}),
        });
        return this;
      },
      sort(order) { assert.deepEqual(order, { _id: -1 }); matches.sort((a, b) => String(b._id).localeCompare(String(a._id))); return this; },
      limit(n) { matches = matches.slice(0, n); return this; },
      lean() { return this; }, async exec() { return matches; },
    };
  });
  return (limit, cursor, query = filters) => getRecommendedPublicationPage({ baseQuery, query, limit, cursor });
}

test('recent viewed publications rise while old blockbusters and legacy missing counters stay reachable', async t => {
  const newClip = publication(0, 0);
  const popular = publication(2, 7);
  const oldHit = publication(15, 1e9);
  const legacy = publication(3, 0);
  delete legacy.createdAt;
  delete legacy.views;
  const page = source(t, [legacy, oldHit, popular, newClip]);
  const result = await page(2);
  assert.deepEqual(result.items, [popular, newClip]);
  const next = await page(5, result.nextCursor);
  assert.deepEqual(next.items, [oldHit, legacy]);
  assert.equal(next.nextCursor, null);
});

test('a tied score prefers the newer release and identical timestamps break ties by ID', async t => {
  const older = publication(2, 1);
  const first = publication(0, 0, 2);
  const second = publication(0, 0, 1);
  const read = source(t, [older, second, first]);
  assert.deepEqual((await read(4)).items, [first, second, older]);
});

test('frozen ordering spans candidate windows despite new uploads and views, and rechecks visibility', async t => {
  const entries = Array.from({ length: 270 }, (_, i) => publication(i / 72, i % 9, i));
  const read = source(t, entries);
  const firstLarge = await read(200);
  const lastLarge = await read(200, firstLarge.nextCursor);
  const expected = [...firstLarge.items, ...lastLarge.items];
  assert.equal(new Set(expected.map(entry => String(entry._id))).size, entries.length);
  const first = await read(2);
  const seen = [...first.items];
  const hide = expected[6];
  hide.isHidden = true;
  // Simulate a new upload and several existing clips changing position after page one.
  entries.unshift(publication(-1, 100, 500));
  expected[0].views.total = 0;
  expected[100].views.total = 50_000;
  let cursor = first.nextCursor;
  while (cursor) {
    assert.ok(cursor.length < 2200);
    const result = await read(31, cursor);
    seen.push(...result.items);
    cursor = result.nextCursor;
  }
  assert.deepEqual(seen, expected.filter(entry => entry !== hide));
});

test('foreign, malformed and oversized ranked cursors receive a client error', async t => {
  const read = source(t, [publication(0, 0), publication(1, 1)]);
  const { nextCursor } = await read(1);
  await assert.rejects(read(1, nextCursor, { language: 'ja' }), { status: 400 });
  for (const cursor of ['507f1f77bcf86cd799439011', 'r1.bad', 'A'.repeat(9000), nextCursor + '!']) {
    await assert.rejects(read(1, cursor), { status: 400 });
  }
});

test('gallery discovery includes social engagement before slicing and scopes its cursor', async t => {
  const fresh = publication(0, 0);
  const shared = { ...publication(2, 0), shares: 2 };
  const discussed = { ...publication(2, 0, 1), commentCount: 2 };
  const liked = { ...publication(2, 0, 2), likes: { count: 2 } };
  const oldHit = publication(30, 90000);
  const read = source(t, [fresh, shared, discussed, liked, oldHit], true);
  const first = await read(2, undefined, { sort: 'discovery' });
  assert.deepEqual(first.items, [shared, discussed]);
  assert.deepEqual((await read(4, first.nextCursor, { sort: 'discovery' })).items, [liked, fresh, oldHit]);
  await assert.rejects(read(2, first.nextCursor, { sort: 'recommended' }), { status: 400 });
});
