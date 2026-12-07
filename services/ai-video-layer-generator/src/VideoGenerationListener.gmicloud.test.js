import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import VideoSession from './schema/VideoSession.js';
import AIVideoLayerGeneration from './schema/AIVideoLayerGeneration.js';
import {
  buildTransientProviderErrorUpdate,
  generatePendingAiVideoLayerRequests,
  getBaseProviderPendingTimeoutMs,
  pollForAIVideoCompletion,
  protectsAmbiguousVideoSubmission,
  shouldRetryBaseGeneration,
  processVideoGenerationFailed,
} from './VideoGenerationListener.js';
import { requestGenBlazeVideo, generateGenBlazeVideoLayer } from './base/GenBlazeVideoListener.js';

function fixture(t, model) {
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 1 });
  t.after(() => { delete mongoose.connection.readyState; });
  t.mock.method(Math, 'random', () => 0);
  t.mock.method(Date, 'now', () => 2_000_000_000_000);
  t.mock.method(console, 'error', () => {});
  const previous = process.env.SAMSAR_GENBLAZE_ENABLED;
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.SAMSAR_GENBLAZE_ENABLED;
    else process.env.SAMSAR_GENBLAZE_ENABLED = previous;
  });
  const layer = { _id: 'layer', layerAiVideoType: 'sound_effect', aiVideoGenerationStatus: 'PENDING', aiVideoGenerationPending: true };
  const completed = { _id: 'completed', aiVideoGenerationStatus: 'COMPLETED', aiVideoLayer: 'keep.mp4' };
  const session = { layers: [completed, layer], expressGenerationPending: true, expressGenerationStatus: {} };
  const job = {
    _id: 'job', sessionId: 'session', layerId: 'layer', model,
    generationType: 'generate', submittedAdapter: 'gmicloud',
    generationId: 'genblaze-video:existing-job', status: 'PENDING',
    requestSubmitAt: new Date(Date.now()), retryOnFail: true,
    numRetries: 2, rowLocked: false, transientProviderErrorCount: 0,
    dockerAdapterFailoverDisabled: true,
  };
  const row = () => {
    const document = { ...job };
    Object.defineProperty(document, 'toObject', { value: () => ({ ...document }) });
    return document;
  };
  let deleted = false;
  t.mock.method(AIVideoLayerGeneration, 'find', (filter) => {
    const expiredLease = filter.requestLeaseExpiresAt?.$lte && job.requestOwner &&
      job.requestLeaseExpiresAt <= filter.requestLeaseExpiresAt.$lte;
    const matches = !deleted && !job.infrastructureFailureFinalized && (
      expiredLease || filter.status === job.status || filter.status?.$in?.includes(job.status) ||
      (filter.$or && job.status === 'PENDING')
    ) && (filter.rowLocked === undefined || filter.rowLocked === job.rowLocked);
    const query = { exec: async () => matches ? [row()] : [], sort: () => query };
    return query;
  });
  t.mock.method(AIVideoLayerGeneration, 'findById', () => ({ lean: async () => ({ ...job }) }));
  t.mock.method(AIVideoLayerGeneration, 'findByIdAndUpdate', async (id, update) => {
    assert.equal(id, 'job');
    Object.assign(job, update.$set || update);
    for (const [key, value] of Object.entries(update.$inc || {})) job[key] = (job[key] || 0) + value;
    for (const key of Object.keys(update.$unset || {})) delete job[key];
  });
  const applyUpdate = update => {
    Object.assign(job, update.$set || update);
    for (const [key, value] of Object.entries(update.$inc || {})) job[key] = (job[key] || 0) + value;
    for (const key of Object.keys(update.$unset || {})) delete job[key];
    for (const [key, value] of Object.entries(update.$push || {})) (job[key] ||= []).push(value);
  };
  const matchesAttempt = filter => (
    (filter.status === undefined || filter.status === job.status) &&
    (filter.requestOwner === undefined || filter.requestOwner === (job.requestOwner ?? null)) &&
    (filter.rowLocked === undefined || filter.rowLocked === job.rowLocked) &&
    (filter.providerSubmissionAttemptId === undefined || filter.providerSubmissionAttemptId === (job.providerSubmissionAttemptId ?? null)) &&
    (filter.generationId === undefined || filter.generationId === job.generationId ||
      filter.generationId?.$in?.includes(job.generationId ?? null)) &&
    (filter.videoBillingSavedResult !== null || !job.videoBillingSavedResult)
  );
  t.mock.method(AIVideoLayerGeneration, 'findOneAndUpdate', async (filter, update) => {
    if (!matchesAttempt(filter)) return null;
    if (filter.rowLocked === false && job.rowLocked) return null;
    if (filter.providerSubmissionStartedAt === null && job.providerSubmissionStartedAt) return null;
    applyUpdate(update);
    return row();
  });
  t.mock.method(AIVideoLayerGeneration, 'updateOne', async (filter, update) => {
    if (!matchesAttempt(filter)) return { matchedCount: 0 };
    applyUpdate(update);
    return { matchedCount: 1 };
  });
  t.mock.method(VideoSession, 'findById', async () => session);
  t.mock.method(VideoSession, 'updateOne', async (filter, update) => {
    assert.equal(filter['layers._id'], 'layer');
    for (const [key, value] of Object.entries(update.$set)) {
      if (key.startsWith('layers.$.')) layer[key.slice(9)] = value;
      else if (key.startsWith('expressGenerationStatus.')) session.expressGenerationStatus[key.split('.')[1]] = value;
      else session[key] = value;
    }
    return { matchedCount: 1, modifiedCount: 1 };
  });
  t.mock.method(AIVideoLayerGeneration, 'findByIdAndDelete', async () => {
    assert.equal(layer.aiVideoGenerationStatus, 'FAILED');
    deleted = true;
  });
  t.mock.method(AIVideoLayerGeneration, 'deleteOne', async (filter) => {
    if (!matchesAttempt(filter)) return { deletedCount: 0 };
    assert.equal(layer.aiVideoGenerationStatus, 'FAILED');
    deleted = true;
    return { deletedCount: 1 };
  });
  let reply = { status: 'pending' };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, method: options.method });
    assert.equal(options.method, 'GET');
    assert.ok(url.endsWith('/media/requests/existing-job'));
    return {
      ok: true, status: 200, headers: {},
      text: async () => typeof reply === 'string' ? reply : JSON.stringify(reply),
    };
  });
  return { job, layer, completed, session, row, calls, isDeleted: () => deleted,
    respond: value => { reply = value; } };
}

function configureHostedGmiRouting(t, models) {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-gmi-routing-'));
  const catalogPath = path.join(temporaryDirectory, 'genblaze-model-catalog.json');
  const seedanceModels = { 'SEEDANCE2.0I2V': 'seedance-2-0-260128', 'SEEDANCE2.5I2V': 'seedance-2-5-260628' };
  fs.writeFileSync(catalogPath, JSON.stringify({
    version: 1,
    provider: 'gmicloud',
    models: Object.fromEntries(models.map(model => [model, {
      video: {
        modelId: seedanceModels[model] || `test-${model.toLowerCase()}`,
        operation: 'video.generate',
      },
    }])),
  }));
  const envOverrides = {
    CURRENT_ENV: 'production',
    SAMSAR_DEPLOYMENT_EDITION: 'production',
    SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED: 'true',
    SAMSAR_EXTERNAL_PROVIDERS_ENABLED: 'false',
    SAMSAR_HOSTED_GENBLAZE_VIDEO_ENABLED: 'true',
    SAMSAR_GENBLAZE_MODEL_CATALOG_PATH: catalogPath,
    // Docker's persisted available-models file can override hosted priorities.
    // These tests need the catalog above to select the intended GMI route.
    SAMSAR_AVAILABLE_MODELS_PATH: path.join(temporaryDirectory, 'unconfigured-available-models.json'),
  };
  const previousEnv = Object.fromEntries(
    Object.keys(envOverrides).map(name => [name, process.env[name]]),
  );
  Object.assign(process.env, envOverrides);
  t.after(() => {
    for (const [name, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });
}

for (const model of ['SEEDANCE2.0I2V', 'VEO3.1', 'VEO3.1FAST', 'HAILUOPRO']) {
  test(`${model}: malformed polls retry the same job, recover, and exhaust without resubmission`, async t => {
    const f = fixture(t, model);
    f.respond('<html>temporary proxy failure</html>');
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.status, 'PENDING');
    assert.equal(f.job.transientProviderErrorCount, 1);
    assert.equal(f.job.expireAt, null);
    assert.equal(f.job.nextAttemptAfter.getTime() - Date.now(), 10_000);
    f.respond({ status: 'pending' });
    f.job.nextAttemptAfter = null;
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.transientProviderErrorCount, 0);
    assert.equal(f.job.expireAt, null);
    f.respond({ status: 'unrecognized' });
    for (const delay of [10_000, 20_000, 40_000, 60_000, 60_000, 0]) {
      f.job.nextAttemptAfter = null;
      await generatePendingAiVideoLayerRequests();
      assert.equal(f.job.nextAttemptAfter === null ? 0 : f.job.nextAttemptAfter.getTime() - Date.now(), delay);
    }
    assert.equal(f.job.status, 'FAILED');
    assert.equal(f.job.retryOnFail, false);
    assert.equal(f.job.providerFailureDefinitive, false);
    assert.equal(f.job.generationId, 'genblaze-video:existing-job');
    assert.equal(shouldRetryBaseGeneration({ generation: f.job, payload: { retryOnFail: true } }), false);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
    assert.equal(f.layer.aiVideoGenerationPending, false);
    assert.match(f.layer.aiVideoGenerationError, /status checks exhausted/);
    assert.deepEqual(f.completed, { _id: 'completed', aiVideoGenerationStatus: 'COMPLETED', aiVideoLayer: 'keep.mp4' });
    assert.equal(f.calls.length, 8);
  });

  test(`${model}: continuously pending jobs time out and finalize without another generation`, async t => {
    const f = fixture(t, model);
    f.job.requestSubmitAt = new Date(Date.now() - 31 * 60_000);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.status, 'FAILED');
    assert.equal(f.job.providerPollingTimedOut, true);
    assert.equal(f.job.providerFailureDefinitive, false);
    assert.equal(f.job.retryOnFail, false);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
    assert.match(f.layer.aiVideoGenerationError, /remained pending/);
    assert.equal(f.calls.length, 1);
  });

  for (const status of ['failed', 'cancelled']) {
    test(`${model}: confirmed ${status} reaches base failure immediately`, async t => {
      const f = fixture(t, model);
      f.respond({ status, error: 'Provider rejected generation.' });
      await pollForAIVideoCompletion(f.row());
      assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
      assert.match(f.layer.aiVideoGenerationError, /Provider rejected generation/);
      assert.equal(f.calls.length, 1);
      assert.equal(f.job.transientProviderErrorCount, 0);
    });
  }
}

function seedanceSoundEffectFixture(t, numRetries) {
  const f = fixture(t, 'SEEDANCE2.5I2V');
  Object.assign(f.job, {
    dockerVideoProvider: 'gmicloud', generationType: 'sound_effect', layerAiVideoType: 'sound_effect',
    isAudioVideoGeneration: true, generateAudio: false, isExpressGeneration: true,
    providerSubmissionAttemptId: 'original-attempt', providerSubmissionStartedAt: new Date(Date.now()),
    startImage: 'https://cdn.example.com/start.png', framesPerSecond: 24, duration: 10, numRetries,
  });
  return f;
}

test('GMICloud Seedance 2.5 polls through 50 minutes and queues one bounded base-video retry', async t => {
  const f = seedanceSoundEffectFixture(t, 0);
  configureHostedGmiRouting(t, ['SEEDANCE2.5I2V']);
  const submittedAt = Date.now() - 49 * 60_000;
  f.job.requestSubmitAt = new Date(submittedAt);
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'PENDING');

  Date.now.mock.mockImplementation(() => submittedAt + 50 * 60_000);
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'PENDING');
  assert.equal(f.job.generationId, 'genblaze-video:existing-job');
  assert.equal(f.job.numRetries, 0);

  const nextPoll = f.job.nextAttemptAfter.getTime();
  Date.now.mock.mockImplementation(() => nextPoll);
  await generatePendingAiVideoLayerRequests();
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'INIT');
  assert.equal(f.job.numRetries, 1);
  assert.equal(f.job.generationId, null);
  assert.equal(f.job.providerSubmissionAttemptId, null);
  assert.equal(f.job.aiVideoPromptOnlySameImageRetry, true);
  assert.equal(f.job.startImage, 'https://cdn.example.com/start.png');
  assert.ok(f.job.nextAttemptAfter.getTime() > Date.now());
  assert.deepEqual(f.job.timedOutProviderAttempts.map(attempt => attempt.generationId), ['genblaze-video:existing-job']);
  assert.equal(f.layer.aiVideoGenerationStatus, 'PENDING');
  assert.equal(f.session.providerNetworkFailure, undefined);
  assert.equal(f.session.expressGenerationStatus.delete_reflow, undefined);
  assert.equal(f.calls.length, 3);

  const submission = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.ok(url.endsWith('/media/requests'));
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'SEEDANCE2.5I2V');
    assert.equal(body.params.generate_audio, true);
    return { ok: true, status: 202, headers: {}, text: async () => '{"request_id":"replacement"}' };
  });
  Date.now.mock.mockImplementation(() => nextPoll + 60_000);
  await generatePendingAiVideoLayerRequests();
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.generationId, 'genblaze-video:replacement');
  assert.equal(f.job.status, 'PENDING');
  assert.equal(f.job.numRetries, 1);
  assert.equal(submission.mock.callCount(), 1);
});

test('an exhausted Seedance 2.5 base layer enters delete/reflow without failing its sound-effect stage or session', async t => {
  const f = seedanceSoundEffectFixture(t, 2);
  f.job.requestSubmitAt = new Date(Date.now() - 51 * 60_000);
  await generatePendingAiVideoLayerRequests();
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.calls.length, 1);
  assert.equal(f.job.numRetries, 2);
  assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
  assert.equal(f.layer.aiVideoGenerationPending, false);
  assert.equal(f.layer.processVideoGenerationFailed, true);
  assert.match(f.layer.aiVideoGenerationError, /after 3 attempts/i);
  assert.equal(f.layer.soundEffectVideoGenerationStatus, undefined);
  assert.equal(f.session.expressGenerationStatus.delete_reflow, 'INIT');
  assert.equal(f.session.expressGenerationStatus.timeline_reflowed, 'INIT');
  assert.equal(f.session.expressGenerationPending, true);
  assert.equal(f.session.providerNetworkFailure, undefined);
  assert.equal(f.completed.aiVideoLayer, 'keep.mp4');
  assert.equal(f.isDeleted(), true);
});

test('a rejected native Seedance retry with no alternate frame persists base reflow before deleting the queue row', async t => {
  const f = seedanceSoundEffectFixture(t, 1);
  configureHostedGmiRouting(t, ['SEEDANCE2.5I2V']);
  Object.assign(f.job, {
    status: 'INIT', generationId: null, submittedAdapter: null, fallbackStartImages: [],
    providerSubmissionStartedAt: null, providerSubmissionAttemptId: null,
  });
  const submit = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.ok(url.endsWith('/media/requests'));
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'SEEDANCE2.5I2V');
    assert.deepEqual(body.input_urls, ['https://cdn.example.com/start.png']);
    assert.equal(body.params.generate_audio, true);
    return { ok: false, status: 400, headers: {}, text: async () => JSON.stringify({
      error: { code: 'gmicloud_submit_rejected', message: 'Input image rejected' },
    }) };
  });
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'FAILED');
  assert.equal(f.job.generationId, null);
  assert.ok(f.job.providerSubmissionAttemptId, f.job.lastProviderFailureMessage);
  assert.equal(f.job.providerFailureDefinitive, true);
  assert.equal(f.job.retryOnFail, false);
  assert.equal(f.job.infrastructureFailureCode, undefined);
  assert.equal(f.isDeleted(), false);

  const originalWrite = VideoSession.updateOne;
  t.mock.method(VideoSession, 'updateOne', async () => ({ matchedCount: 0 }));
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.isDeleted(), false);
  assert.equal(f.layer.aiVideoGenerationStatus, 'PENDING');

  t.mock.method(VideoSession, 'updateOne', originalWrite);
  Object.assign(f.job, { rowLocked: true, requestOwner: 'interrupted-worker', requestLeaseExpiresAt: new Date(0) });
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.layer.processVideoGenerationFailed, true);
  assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
  assert.match(f.layer.aiVideoGenerationError, /Input image rejected/);
  assert.equal(f.layer.soundEffectVideoGenerationStatus, undefined);
  assert.equal(f.session.expressGenerationStatus.delete_reflow, 'INIT');
  assert.equal(f.session.expressGenerationStatus.timeline_reflowed, 'INIT');
  assert.equal(f.session.expressGenerationPending, true);
  assert.equal(f.session.providerNetworkFailure, undefined);
  assert.equal(f.job.submissionOutcomeUnknown, false);
  assert.equal(f.isDeleted(), true);
  assert.equal(submit.mock.callCount(), 1);
});

test('an expired worker lease resumes the persisted Seedance timeout once without polling the replaced attempt', async t => {
  const f = seedanceSoundEffectFixture(t, 0);
  Object.assign(f.job, {
    status: 'FAILED', providerPollingTimedOut: true, providerFailureDefinitive: false,
    rowLocked: true, requestOwner: 'interrupted-worker', requestLeaseExpiresAt: new Date(0),
    timedOutProviderAttempts: [{ generationId: f.job.generationId,
      requestSubmitAt: new Date(Date.now() - 51 * 60_000), timedOutAt: new Date(Date.now()) }],
  });
  await generatePendingAiVideoLayerRequests();
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'INIT');
  assert.equal(f.job.numRetries, 1);
  assert.equal(f.job.generationId, null);
  assert.equal(f.job.timedOutProviderAttempts.length, 1);
  assert.equal(f.calls.length, 0);
  assert.equal(f.session.providerNetworkFailure, undefined);
});

test('the extended polling deadline applies only to GMICloud Seedance 2.5', () => {
  const model = 'SEEDANCE2.5I2V';
  assert.equal(getBaseProviderPendingTimeoutMs({ model, generationId: 'genblaze-video:older-job' }), 50 * 60_000);
  assert.equal(getBaseProviderPendingTimeoutMs({ model, submittedAdapter: 'fal' }), 31 * 60_000);
  assert.equal(getBaseProviderPendingTimeoutMs({ model: 'SEEDANCE2.0I2V', submittedAdapter: 'gmicloud' }), 30 * 60_000);
});

test('a successful final Seedance poll after the deadline retains its output for settlement', async t => {
  const f = seedanceSoundEffectFixture(t, 0);
  configureHostedGmiRouting(t, ['SEEDANCE2.5I2V']);
  f.job.requestSubmitAt = new Date(Date.now() - 51 * 60_000);
  // Without a billing account, delivery pauses at settlement before downloading the asset.
  f.job.videoBillingPolicy = 'adapter';
  const url = 'https://cdn.example.com/original-result.mp4';
  f.respond({ status: 'succeeded', assets: [{ url }] });
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.calls.length, 1);
  assert.equal(f.job.generationId, 'genblaze-video:existing-job');
  assert.equal(f.job.numRetries, 0);
  assert.equal(f.job.videoBillingSavedResult?.remoteUrl, url);
  assert.equal(f.job.timedOutProviderAttempts, undefined);
  assert.equal(f.session.providerNetworkFailure, undefined);
});

for (const numRetries of [0, 2]) {
  test(`an unreadable final Seedance status uses base recovery on attempt ${numRetries + 1}`, async t => {
    const f = seedanceSoundEffectFixture(t, numRetries);
    const submittedAt = Date.now() - 49 * 60_000;
    f.job.requestSubmitAt = new Date(submittedAt);
    f.respond('<html>gateway error</html>');
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.status, 'PENDING');
    assert.equal(f.job.generationId, 'genblaze-video:existing-job');
    assert.equal(f.job.timedOutProviderAttempts, undefined);

    Date.now.mock.mockImplementation(() => submittedAt + 51 * 60_000);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.status, 'FAILED');
    assert.equal(f.job.providerFailureDefinitive, false);
    assert.equal(f.job.infrastructureFailureCode, undefined);
    assert.match(f.job.lastProviderFailureMessage, /status was unavailable at the polling deadline/);
    assert.equal(f.job.timedOutProviderAttempts.length, 1);
    assert.equal(f.job.timedOutProviderAttempts[0].generationId, 'genblaze-video:existing-job');
    await generatePendingAiVideoLayerRequests();
    if (numRetries === 0) {
      assert.equal(f.job.status, 'INIT');
      assert.equal(f.job.numRetries, 1);
    } else {
      assert.equal(f.layer.processVideoGenerationFailed, true);
      assert.equal(f.session.expressGenerationStatus.delete_reflow, 'INIT');
      assert.equal(f.isDeleted(), true);
    }
    assert.equal(f.session.providerNetworkFailure, undefined);
  });
}

test('a completed Seedance render keeps its delivery retries after the render deadline', t => {
  const f = seedanceSoundEffectFixture(t, 0);
  f.job.requestSubmitAt = new Date(Date.now() - 51 * 60_000);
  f.job.videoBillingSavedResult = { remoteUrl: 'https://cdn.example.com/completed.mp4' };
  const update = buildTransientProviderErrorUpdate(f.job,
    Object.assign(new Error('download timed out'), { code: 'ETIMEDOUT' }), 'output');
  assert.equal(update.set.status, 'PENDING');
  assert.equal(update.set.transientProviderErrorExhausted, false);
  assert.equal(update.set.infrastructureFailureCode, undefined);
});

test('a definitive Seedance media download failure retains the infrastructure error', async t => {
  const f = seedanceSoundEffectFixture(t, 0);
  f.respond({ status: 'failed', error: 'Input frame download failed.',
    detail: [{ type: 'file_download_error', msg: 'Input frame download failed.' }] });
  await generatePendingAiVideoLayerRequests();
  assert.equal(f.job.status, 'FAILED');
  assert.equal(f.job.infrastructureFailureCode, 'PROVIDER_MEDIA_DOWNLOAD_FAILED');
  assert.equal(f.job.retryOnFail, false);
  assert.equal(f.job.numRetries, 0);
  assert.equal(f.job.timedOutProviderAttempts, undefined);
  assert.equal(f.session.providerNetworkFailure.stage, 'ai_video_generation');
});

for (const status of ['pending', 'succeeded', 'failed', 'unavailable']) {
  test(`a late ${status} poll from the replaced Seedance attempt cannot overwrite the active retry`, async t => {
    const f = seedanceSoundEffectFixture(t, 0);
    configureHostedGmiRouting(t, ['SEEDANCE2.5I2V']);
    f.job.videoBillingPolicy = 'adapter';
    f.job.requestSubmitAt = new Date(Date.now() - 51 * 60_000);
    const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(options.method, 'GET');
      assert.ok(url.endsWith('/media/requests/existing-job'));
      Object.assign(f.job, {
        generationId: 'genblaze-video:replacement', numRetries: 1, requestOwner: 'replacement-owner',
        requestSubmitAt: new Date(Date.now()), nextAttemptAfter: new Date(Date.now() + 60_000),
      });
      if (status === 'unavailable') {
        return { ok: false, status: 503, headers: {}, text: async () => '{"error":"busy"}' };
      }
      return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify({
        status, assets: status === 'succeeded' ? [{ url: 'https://cdn.example.com/obsolete.mp4' }] : [],
      }) };
    });
    await generatePendingAiVideoLayerRequests();
    assert.equal(request.mock.callCount(), 1);
    assert.equal(f.job.status, 'PENDING');
    assert.equal(f.job.generationId, 'genblaze-video:replacement');
    assert.equal(f.job.requestOwner, 'replacement-owner');
    assert.equal(f.job.nextAttemptAfter.getTime(), Date.now() + 60_000);
    assert.equal(f.job.numRetries, 1);
    assert.equal(f.job.transientProviderErrorCount, 0);
    assert.equal(f.job.videoBillingSavedResult, undefined);
    assert.equal(f.layer.aiVideoGenerationStatus, 'PENDING');
    assert.equal(f.session.providerNetworkFailure, undefined);
  });
}

test('GMI T2V submission protection applies in hosted deployments too', t => {
  const previous = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'hosted';
  t.after(() => {
    if (previous === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previous;
  });
  for (const model of ['VEO3.1', 'VEO3.1FAST', 'HAILUOPRO']) {
    assert.equal(protectsAmbiguousVideoSubmission({ model, dockerVideoProvider: 'gmicloud' }), true);
  }
  assert.equal(protectsAmbiguousVideoSubmission({ model: 'SYNCLIPSYNC', dockerVideoProvider: 'fal' }), true);
  assert.equal(protectsAmbiguousVideoSubmission({ model: 'SEEDANCE2.0I2V', generationType: 'sound_effect', dockerVideoProvider: 'gmicloud' }), true);
});

test('accepted submissions without a request ID remain ambiguous and must not be resubmitted', async () => {
  await assert.rejects(generateGenBlazeVideoLayer({ model: 'VEO3.1' }, {
    request: async () => ({}),
  }), error => error.status === 502 && error.code === 'invalid_upstream_response');
});

for (const status of [403, 429, 502, 503]) {
  test(`non-JSON HTTP ${status} retains its status and retry headers`, async () => {
    await assert.rejects(requestGenBlazeVideo('/media/requests/job', {
      env: { SAMSAR_GENBLAZE_ENABLED: 'true' },
      fetchImpl: async () => ({ ok: false, status, headers: { 'Retry-After': '20' }, text: async () => '<html>error</html>' }),
    }), error => error.status === status && error.headers['retry-after'] === '20');
  });
}

test('Seedance 2.0 retries explicit GMICloud 1004 submissions and accepts the next successful job', async t => {
  const fixtureState = fixture(t, 'SEEDANCE2.0I2V');
  configureHostedGmiRouting(t, ['SEEDANCE2.0I2V']);
  Object.assign(fixtureState.job, {
    status: 'INIT',
    generationId: null,
    dockerVideoProvider: 'gmicloud',
    framesPerSecond: 24,
    numRetries: 0,
    startImage: 'https://static.example/start.png',
  });
  let submissions = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.ok(url.endsWith('/media/requests'));
    assert.equal(JSON.parse(options.body).model, 'SEEDANCE2.0I2V');
    submissions++;
    return {
      ok: submissions > 1,
      status: submissions > 1 ? 202 : 503,
      headers: {},
      text: async () => JSON.stringify(submissions > 1
        ? { request_id: 'recovered-job', status: 'pending' }
        : { error: {
          code: 'gmicloud_token_unusable',
          message: 'GMICloud submit failed (500): 1004: token is unusable',
        } }),
    };
  });

  await generatePendingAiVideoLayerRequests();
  assert.equal(submissions, 1);
  assert.equal(fixtureState.job.status, 'INIT');
  assert.equal(fixtureState.job.transientProviderErrorCount, 1);
  assert.equal(fixtureState.job.submissionOutcomeUnknown, false);
  fixtureState.job.nextAttemptAfter = null;
  await generatePendingAiVideoLayerRequests();
  assert.equal(submissions, 2);
  assert.equal(fixtureState.job.status, 'PENDING');
  assert.equal(fixtureState.job.generationId, 'genblaze-video:recovered-job');
  assert.equal(fixtureState.job.transientProviderErrorCount, 0);
});

for (const body of ['', 'null', '[]', '"unexpected"']) {
  test(`invalid successful envelope ${JSON.stringify(body)} is retryable`, async () => {
    await assert.rejects(requestGenBlazeVideo('/media/requests/job', {
      env: { SAMSAR_GENBLAZE_ENABLED: 'true' },
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => body }),
    }), error => error.status === 502);
  });
}

for (const model of ['VEO3.1', 'VEO3.1FAST', 'HAILUOPRO']) {
  test(`${model}: wrapped submit 403 does not resubmit or enter Google fallback`, async t => {
    const f = fixture(t, model);
    configureHostedGmiRouting(t, [model]);
    Object.assign(f.job, { status: 'INIT', generationId: null, dockerVideoProvider: 'gmicloud', framesPerSecond: 24, numRetries: 0 });
    let submissions = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.ok(url.endsWith('/media/requests'));
      assert.equal(JSON.parse(options.body).model, model);
      submissions++;
      return {
        ok: false, status: 502, headers: {},
        text: async () => JSON.stringify({ error: {
          code: 'server_error', message: 'GMICloud submit failed (500): Backend error (403). Please try again.',
        } }),
      };
    });
    await generatePendingAiVideoLayerRequests();
    assert.equal(submissions, 1);
    assert.equal(f.job.status, 'FAILED');
    assert.equal(f.job.submissionOutcomeUnknown, true);
    assert.equal(f.job.providerFailureDefinitive, false);
    assert.equal(f.job.retryOnFail, false);
    await generatePendingAiVideoLayerRequests();
    assert.equal(submissions, 1);
    assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
    assert.match(f.layer.aiVideoGenerationError, /Backend error \(403\)/);
  });
}

for (const response of [{ status: 'succeeded', assets: [] }, { status: 'succeeded', assets: [{ url: 'invalid' }] }]) {
  test(`incomplete success response is retried without failing the provider job: ${JSON.stringify(response)}`, async t => {
    const f = fixture(t, 'VEO3.1');
    f.respond(response);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.job.status, 'PENDING');
    assert.equal(f.job.transientProviderErrorCount, 1);
    assert.equal(f.layer.aiVideoGenerationStatus, 'PENDING');
    assert.equal(f.calls.length, 1);
  });
}

for (const [model, generationType, field] of [
  ['SEEDANCE2.0I2V', 'sound_effect', 'soundEffectVideoGenerationStatus'],
  ['SEEDANCE2.5I2V', 'sound_effect', 'soundEffectVideoGenerationStatus'],
  ['SYNCLIPSYNC', 'lip_sync', 'lipSyncVideoGenerationStatus'],
]) {
  test(`explicit ${model} ${generationType} failure retains its separate handler`, async t => {
    const f = fixture(t, model);
    Object.assign(f.job, { generationType, retryOnFail: false, videoLink: 'https://cdn.example.com/base.mp4' });
    f.layer.aiVideoGenerationStatus = 'COMPLETED';
    f.layer.aiVideoGenerationPending = false;
    if (generationType === 'lip_sync') f.layer.layerAiVideoType = 'ai_video';
    let saved = false;
    t.mock.method(VideoSession, 'findById', async () => ({ layers: [f.layer], save: async () => { saved = true; } }));
    t.mock.method(AIVideoLayerGeneration, 'findByIdAndDelete', async () => { assert.equal(saved, true); });
    await processVideoGenerationFailed(f.job);
    assert.equal(f.layer[field], 'FAILED');
    assert.equal(f.layer.aiVideoGenerationStatus, 'COMPLETED');
  });
}

for (const status of [401, 403]) {
  test(`poll HTTP ${status} cannot trigger HappyHorse's automatic express retry`, async t => {
    const f = fixture(t, 'HAPPYHORSEI2V');
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(options.method, 'GET');
      return { ok: false, status, headers: {}, text: async () => '<html>access denied</html>' };
    });
    for (let attempt = 0; attempt < 6; attempt++) { f.job.nextAttemptAfter = null; await generatePendingAiVideoLayerRequests(); }
    assert.equal(f.job.status, 'FAILED');
    assert.equal(f.job.infrastructureFailureCode, 'PROVIDER_POLL_REJECTED');
    assert.equal(f.job.transientProviderErrorCount, 0);
    assert.equal(shouldRetryBaseGeneration({ generation: f.job, videoSession: { isExpressGeneration: true } }), false);
    await generatePendingAiVideoLayerRequests();
    assert.equal(f.layer.aiVideoGenerationStatus, 'FAILED');
    assert.match(f.layer.aiVideoGenerationError, new RegExp(`status ${status}`));
  });
}
