import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareMusicVideoImage } from './MusicVideoImageDelivery.js';

const src = '/assets_v2/frame.png', description = 'Guitarist gripping a microphone.';
function fixture(status = 'ready') {
  const row = { _id: 'job', pipelineType: 'T2MV', musicVideoSessionId: 'session',
    generationStatus: 'PENDING', apiGenerationStatus: 'INIT', imageBillingSavedResult: { attempt: '0:0:1:0' } };
  const writes = [], published = [], calls = [];
  const options = { checkpoint: { image: 'frame.png' },
    Model: { async updateOne(filter, update) {
      assert.equal(filter._id, row._id);
      assert.equal(filter.pipelineType, 'T2MV');
      assert.equal(filter.musicVideoPublishedAt, null);
      for (const [field, value] of Object.entries(update.$set || {})) {
        if (!field.includes('.groundedReview.')) continue;
        assert.equal(filter['imageBillingSavedResult.result.image'], 'frame.png');
        assert.equal(filter['imageBillingSavedResult.attempt'], row.imageBillingSavedResult.attempt);
        assert.equal(filter[field], null);
        (options.checkpoint.groundedReview ??= {})[field.split('.').at(-1)] = value;
      }
      writes.push(update);
      return { matchedCount: 1 };
    } },
    sessions: { async dispatchState() { return { status, themeStyle: ['cel animation'] }; },
      async publish(job, outcome) { published.push(outcome); return true; } },
    persistAsset: async () => src, resolveSubmission: async () => {},
    quality: { describe: async (job, path) => { assert.equal(path, src); calls.push('describe'); return description; },
      score: async (job, actual, style) => { assert.equal(actual, description); assert.deepEqual(style, ['cel animation']); calls.push('score'); return 65; },
      threshold: () => 65, retry: async () => assert.fail('Unexpected regeneration'),
      fallback: () => assert.fail('Unexpected terminal fallback') },
  };
  return { row, options, calls, published, writes, run: () => prepareMusicVideoImage(row, options) };
}

test('only a reserved pending frame without a paid checkpoint can dispatch generation', async () => {
  const f = fixture();
  delete f.options.checkpoint;
  assert.equal(await f.run(), true);
  for (const status of ['wait', 'stopped', 'failed', 'completed']) {
    const held = fixture(status);
    assert.equal(await held.run(), false);
    assert.equal(held.writes.at(-1).$set.rowLocked, false);
    assert.deepEqual(held.calls, []);
    assert.deepEqual(held.published, []);
  }
});

test('a historical cinematic description cannot skip grounded review; the threshold is inclusive', async () => {
  const f = fixture();
  f.options.checkpoint.visionDescription = 'Legacy cinematic frame';
  await f.run();
  const pass = { src, description, score: 65, threshold: 65 };
  assert.deepEqual(f.calls, ['describe', 'score']);
  assert.deepEqual(f.published, [{ status: 'completed', imagePath: src, imageDescription: description,
    score: 65, scoreThreshold: 65, filterPasses: [pass] }]);
  assert.equal(f.writes.at(-1).$set.resultUrl, src);
});

test('a publication outage retries the same grounded score without another provider call', async () => {
  const f = fixture();
  f.options.sessions.publish = async () => false;
  assert.equal(await f.run(), false);
  assert.equal(await f.run(), false);
  assert.deepEqual(f.calls, ['describe', 'score']);
  assert.equal(f.writes.at(-1).$set.rowLocked, false);
});

test('a rejected candidate schedules only the quality retry and never publishes a frame', async () => {
  const f = fixture();
  f.options.quality.score = async () => 0;
  f.options.quality.retry = async (row, pass, match) => {
    assert.equal(pass.score, 0);
    assert.equal(match['imageBillingSavedResult.attempt'], row.imageBillingSavedResult.attempt);
    f.calls.push('retry'); return true;
  };
  assert.equal(await f.run(), false);
  assert.deepEqual(f.calls, ['describe', 'retry']);
  assert.equal(f.published.length, 0);
  assert.ok(f.writes.every(write => !write.$set?.musicVideoPublishedAt));
});

test('terminal fallback publishes the matching earlier asset, observation, score and complete pass history', async () => {
  const f = fixture(), best = { src: '/old.png', description: 'Earlier observation.', score: 48, threshold: 65 };
  f.row.failureHistory = [{ filterPass: best }];
  f.options.quality.score = async () => 18;
  f.options.quality.retry = async () => false;
  f.options.quality.fallback = (_, passes) => {
    assert.deepEqual(passes.map(p => p.score), [48, 18]); return { pass: best, threshold: 42 };
  };
  await f.run();
  assert.equal(f.published[0].imagePath, best.src);
  assert.equal(f.published[0].imageDescription, best.description);
  assert.equal(f.published[0].score, best.score);
  assert.equal(f.published[0].scoreThreshold, 42);
  assert.equal(f.published[0].filterPasses.length, 2);
  f.options.quality.fallback = () => null;
  await f.run();
  assert.equal(f.published[1].status, 'failed');
  assert.equal(f.published[1].imagePath, undefined);
});

test('missing assets, blank descriptions and invalid scores never publish an unscored image', async () => {
  for (const change of [f => { f.options.persistAsset = async () => { throw new Error('missing asset'); }; },
    f => { f.options.quality.describe = async () => ' '; }, f => { f.options.quality.score = async () => null; }]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.run(), { imageBillingPending: true });
    assert.equal(f.published.length, 0);
    assert.ok(f.writes.some(w => w.$inc?.musicVideoDeliveryAttempts === 1));
    f.row.musicVideoDeliveryAttempts = 3;
    await f.run();
    assert.equal(f.published[0].status, 'failed');
  }
});

test('a replaced checkpoint fences the late score before publication', async () => {
  const f = fixture();
  f.options.checkpoint.groundedReview = { description };
  const update = f.options.Model.updateOne;
  f.options.Model.updateOne = (filter, write) => write.$set?.['imageBillingSavedResult.result.groundedReview.score'] != null
    ? { matchedCount: 0 } : update(filter, write);
  await assert.rejects(f.run(), /review changed/);
  assert.deepEqual(f.published, []);
});
