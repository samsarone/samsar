import assert from 'node:assert/strict';
import test from 'node:test';
import axios from 'axios';
import { fal } from '@fal-ai/client';
import { buildHappyWanInput, HAPPY_WAN_FAL_ENDPOINT as endpoint } from './HappyWan.js';
import { generateHappyHorseImgToVideoLayer, listenToPendingHappyHorseImgToVidRequests } from './HappyHorseI2VListener.js';
import { generateAlibabaHappyHorseImgToVideoLayer, listenToPendingAlibabaHappyHorseImgToVidRequests, buildAlibabaHappyHorseI2VPayload, encodeAlibabaHappyHorseGenerationId, getAlibabaHappyHorseTaskId } from './AlibabaHappyHorseI2VListener.js';
import { getDockerVideoProviderPriority, resolveDockerVideoProvider } from '../consts/DockerProviderPriority.js';
import { buildFalVideoSubmissionReceipt } from '../billing/FalVideoTariffs.js';
import { buildStaticVideoReceipt } from '../billing/StaticVideoTariffs.js';

const model = 'HAPPYWANI2V';
const shot = { model, prompt: 'A singer walks on stage', startImage: 'https://example.com/start.png', duration: 7, generateAudio: false };

test('HappyWan adapters preserve exact clip length, first frame and silent music-video settings', () => {
  const falInput = buildHappyWanInput(shot);
  assert.equal(falInput.start_image_url, shot.startImage);
  assert.equal(falInput.audio, false);
  assert.equal(falInput.duration, 7);
  assert.deepEqual(buildAlibabaHappyHorseI2VPayload(shot), {
    model: 'happywan', input: { prompt: shot.prompt, media: [{ type: 'first_frame', url: shot.startImage }] },
    parameters: { resolution: '720P', duration: 7, audio: false, watermark: false, ratio: 'adaptive' },
  });
  for (const duration of [2, 45]) assert.equal(buildHappyWanInput({ ...shot, duration, generateAudio: true }).audio, true);
  for (const duration of [1, 2.5, 46]) assert.throws(() => buildHappyWanInput({ ...shot, duration }), /duration/);
  assert.throws(() => buildHappyWanInput({ ...shot, startImage: '' }), /opening frame/);
  assert.equal(getAlibabaHappyHorseTaskId(encodeAlibabaHappyHorseGenerationId('task', model)), 'task');
});

test('Fal submits, polls and reads the same HappyWan endpoint', async t => {
  const queue = fal.queue;
  t.mock.method(queue, 'submit', async (id, options) => {
    assert.equal(id, endpoint);
    assert.deepEqual(options.input, buildHappyWanInput(shot));
    return { request_id: 'selected-fal-job' };
  });
  t.mock.method(queue, 'status', async (id, { requestId }) => {
    assert.equal(id, endpoint);
    assert.equal(requestId, 'selected-fal-job');
    return { status: 'COMPLETED' };
  });
  t.mock.method(queue, 'result', async (id) => {
    assert.equal(id, endpoint);
    return { data: { video: { url: 'https://example.com/completed.mp4' } } };
  });
  const generationId = await generateHappyHorseImgToVideoLayer(shot);
  assert.equal((await listenToPendingHappyHorseImgToVidRequests({ ...shot, generationId })).responseStatus, 'COMPLETED');
});

test('production pins Alibaba and sandbox can explicitly choose either configured adapter', t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { SAMSAR_DEPLOYMENT_EDITION: 'production', FAL_API_KEY: 'fixture', DASHSCOPE_API_KEY: 'fixture' };
  assert.deepEqual(getDockerVideoProviderPriority(model), ['alibabaCloud']);
  assert.equal(resolveDockerVideoProvider(model, { preferredProvider: 'fal' }), 'alibabaCloud');
  delete process.env.DASHSCOPE_API_KEY;
  assert.equal(resolveDockerVideoProvider(model), '');
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.DASHSCOPE_API_KEY = 'fixture';
  assert.deepEqual(getDockerVideoProviderPriority(model), ['alibabaCloud', 'fal']);
  for (const provider of ['fal', 'alibabaCloud']) assert.equal(resolveDockerVideoProvider(model, { preferredProvider: provider }), provider);
});

test('adapter receipts seal exact HappyWan seconds and the Fal promotion end', () => {
  const receipt = buildStaticVideoReceipt({ adapter: 'alibabaCloud', model: 'happywan', region: 'international', resolution: '720P', seconds: 7 });
  assert.equal(receipt.tariffRateUsd, 0.1);
  assert.equal(receipt.submittedQuantity, 7);
  const end = Date.parse('2026-12-14T00:00:00Z');
  assert.equal(buildFalVideoSubmissionReceipt(shot, end - 1).tariffRateUsd, 0.05);
  assert.equal(buildFalVideoSubmissionReceipt(shot, end).tariffRateUsd, 0.10);
});

test('native HappyWan submits and polls a prefixed Alibaba task', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { SAMSAR_DEPLOYMENT_EDITION: 'production', DASHSCOPE_API_KEY: 'fixture',
    ALIBABA_API_HOST: 'workspace.ap-southeast-1.maas.aliyuncs.com' };
  t.mock.method(axios, 'post', async (url, body, { headers }) => {
    assert.equal(new URL(url).pathname, '/api/v1/services/aigc/video-generation/video-synthesis');
    assert.equal(headers['X-DashScope-Async'], 'enable');
    assert.deepEqual(body, buildAlibabaHappyHorseI2VPayload(shot));
    return { data: { output: { task_id: 'wan-task' } } };
  });
  t.mock.method(axios, 'get', async url => {
    assert.equal(new URL(url).pathname, '/api/v1/tasks/wan-task');
    return { data: { output: { task_status: 'SUCCEEDED', video_url: 'https://example.com/result.mp4' } } };
  });
  const payload = { ...shot, videoBillingPolicy: 'pipeline' };
  payload.generationId = await generateAlibabaHappyHorseImgToVideoLayer(payload);
  assert.equal(payload.generationId, 'alibaba-happywan:wan-task');
  assert.equal((await listenToPendingAlibabaHappyHorseImgToVidRequests(payload)).remoteUrl, 'https://example.com/result.mp4');
});
