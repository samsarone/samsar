import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getAudioDurationSeconds } from './AudioDuration.js';

test('ffprobe preserves fractional playback seconds and rejects unreadable audio', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'song-duration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'song.au');
  // Sun AU header followed by one byte per mono mu-law sample.
  const sampleCount = 12345;
  const sampleRate = 8000;
  const header = Buffer.alloc(24);
  header.write('.snd');
  [header.length, sampleCount, 1, sampleRate, 1].forEach((value, i) => header.writeUInt32BE(value, (i + 1) * 4));
  await writeFile(file, Buffer.concat([header, Buffer.alloc(sampleCount, 0xff)]));
  assert.equal(await getAudioDurationSeconds(file), sampleCount / sampleRate);
  await writeFile(file, 'corrupt master');
  await assert.rejects(getAudioDurationSeconds(file));
});
