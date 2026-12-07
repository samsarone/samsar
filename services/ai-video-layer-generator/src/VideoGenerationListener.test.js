import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AIVideoLayerGeneration from './schema/AIVideoLayerGeneration.js';

import {
  buildBaseAiVideoCompletionUpdate,
  buildBaseGenerationFailureMessage,
  canRetryRejectedGmiCloudSubmission,
  clearLiveAiVideoQueueExpiry,
  buildDockerVideoAdapterRetryPlan,
  buildTransientProviderErrorUpdate,
  buildBaseGenerationTerminalFailureUpdate,
  getPendingPollIntervalMs,
  getExplicitFailureRetryBackoffMs,
  hasRemainingBaseGenerationAttempts,
  getInferenceModelForSession,
  getInferenceSettingsForSession,
  getMaxConcurrentGmiCloudVideoRequests,
  getLipSyncTimeoutMs,
  getRetryLipSyncModel,
  getRetryPromptSeedAction,
  isTransientProviderError,
  isSafeProviderSubmissionRetry,
  isGmiCloudVideoRequest,
  isSubmittedVideoAdapterCompatible,
  resolveSubmittedVideoAdapter,
  resolveVideoSubmissionAdapter,
  resolveCompletedLayerDuration,
  resolveConnectedAudioLayerDuration,
  reservesAiVideoProviderSlot,
  selectAiVideoDispatchRequests,
  selectFilterPassForBaseGenerationRetry,
  shouldRetryBaseGeneration,
  shouldFailStaleLipSyncProviderPoll,
  shouldUseAlibabaNativeHappyHorse,
} from './VideoGenerationListener.js';
import { isTransientMongoError } from './DBString.js';

test('base AI-video completion marks the generated media as available', () => {
  assert.deepEqual(buildBaseAiVideoCompletionUpdate({
    localVideoLink: '/assets/video.mp4',
    remoteAIVideoLink: 'https://static.example/video.mp4',
    startFrameGenerationPath: '/assets/start.png',
    lastFrameGenerationPath: '/assets/end.png',
    thumbnailVideoPath: '/assets/preview.mp4',
  }), {
    aiVideoGenerationPending: false,
    hasAiVideoLayer: true,
    aiVideoLayer: '/assets/video.mp4',
    aiVideoRemoteLink: 'https://static.example/video.mp4',
    aiVideoThumbnailPath: '/assets/start.png',
    aiVideoEndThumbnailPath: '/assets/end.png',
    aiVideoThumbnailVideo: '/assets/preview.mp4',
    aiVideoGenerationStatus: 'COMPLETED',
  });
});

test('accepted lip-sync requests have a bounded wait without resubmitting while still pending', () => {
  const submittedAt = new Date('2026-10-22T18:00:00Z');
  const submittedAtMs = submittedAt.getTime();
  for (const submittedAdapter of ['fal', 'samsar']) {
    const request = {
      model: 'SYNCLIPSYNC', submittedAdapter,
      generationId: 'accepted-request', requestSubmitAt: submittedAt,
    };
    for (const minutes of [14, 30, 31, 59, 60]) {
      assert.equal(shouldFailStaleLipSyncProviderPoll(request, submittedAtMs + minutes * 60_000, {}), false);
    }
    assert.equal(shouldFailStaleLipSyncProviderPoll(request, submittedAtMs + 60 * 60_000 + 1, {}), true);
  }
  assert.equal(shouldFailStaleLipSyncProviderPoll({
    model: 'SYNCLIPSYNC', submittedAdapter: 'fal', requestSubmitAt: submittedAt,
  }, submittedAtMs + 61 * 60_000, {}), true);
  assert.equal(shouldFailStaleLipSyncProviderPoll({
    model: 'CREATIFYLIPSYNC', submittedAdapter: 'fal',
    generationId: 'other-request', requestSubmitAt: submittedAt,
  }, submittedAtMs + 61 * 60_000, {}), true);
});

test('lip-sync polling accepts a positive finite timeout override and otherwise waits 60 minutes', () => {
  const defaultTimeoutMs = 60 * 60_000;
  for (const value of [undefined, '', 'invalid', '0', '-1', 'Infinity', 'NaN']) {
    assert.equal(getLipSyncTimeoutMs({ AI_VIDEO_LIP_SYNC_TIMEOUT_MS: value }), defaultTimeoutMs);
  }
  const env = { AI_VIDEO_LIP_SYNC_TIMEOUT_MS: String(45 * 60_000) };
  assert.equal(getLipSyncTimeoutMs(env), 45 * 60_000);
  const request = { createdAt: new Date('2026-10-22T18:00:00Z') };
  assert.equal(shouldFailStaleLipSyncProviderPoll(request, request.createdAt.getTime() + 45 * 60_000, env), false);
  assert.equal(shouldFailStaleLipSyncProviderPoll(request, request.createdAt.getTime() + 45 * 60_000 + 1, env), true);
});

test('new AI-video queue rows survive provider capacity waits', () => {
  const queued = new AIVideoLayerGeneration({ status: 'INIT', videoBillingPolicy: 'pipeline' });
  assert.equal(queued.expireAt, null);
  assert.equal(AIVideoLayerGeneration.schema.path('expireAt').options.expires, 3600);
});

test('startup clears legacy TTL dates only on live AI-video queue rows', async () => {
  const calls = [];
  const result = { modifiedCount: 2 };
  const Model = {
    updateMany: async (...args) => {
      calls.push(args);
      return result;
    },
  };

  assert.equal(await clearLiveAiVideoQueueExpiry(Model), result);
  assert.deepEqual(calls, [[
    { status: { $in: ['INIT', 'PENDING'] }, expireAt: { $type: 'date' } },
    { $set: { expireAt: null } },
  ]]);
});

test('GMICloud video dispatch permits a second request without blocking other adapters', () => {
  const activeRequests = [
    { model: 'SEEDANCEI2V', startImage: 'one.png', dockerVideoProvider: 'gmicloud' },
    { model: 'WANI2V', startImage: 'three.png', dockerVideoProvider: 'fal' },
  ];
  const secondGmiCloud = {
    id: 'second-gmicloud',
    model: 'SEEDANCEI2V',
    startImage: 'four.png',
    dockerVideoProvider: 'gmicloud',
  };
  const falRequests = [
    { id: 'fal-one', model: 'WANI2V', startImage: 'five.png', dockerVideoProvider: 'fal' },
    { id: 'fal-two', model: 'WANI2V', startImage: 'six.png', dockerVideoProvider: 'fal' },
  ];

  assert.deepEqual(
    selectAiVideoDispatchRequests({
      activeRequests,
      initRequests: [secondGmiCloud, ...falRequests],
    }).map(({ id }) => id),
    ['second-gmicloud', 'fal-one', 'fal-two'],
  );
});

test('pending AI video requests remain pinned to their submitted adapter', () => {
  assert.equal(resolveSubmittedVideoAdapter({
    model: 'SEEDANCE2.0I2V',
    status: 'PENDING',
    generationId: 'fal-request-id',
    submittedAdapter: 'fal',
    dockerVideoProvider: 'gmicloud',
    externalProvider: 'gmicloud',
  }), 'fal');

  assert.equal(resolveSubmittedVideoAdapter({
    model: 'SEEDANCE2.0I2V',
    status: 'PENDING',
    generationId: 'genblaze-video:gmi-request-id',
    submittedAdapter: 'gmicloud',
    dockerVideoProvider: 'fal',
  }), 'gmicloud');
});

test('video submission adapter is derived from the actual dispatch path', (t) => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  t.after(() => {
    if (previousEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
  });
  assert.equal(resolveVideoSubmissionAdapter('SEEDANCE2.0I2V', {
    model: 'SEEDANCE2.0I2V',
    dockerVideoProvider: 'fal',
  }), 'fal');
  assert.equal(resolveVideoSubmissionAdapter('RUNWAYML', {
    model: 'RUNWAYML',
    dockerVideoProvider: 'runway',
  }), 'runway');
});

test('AI video polling rejects adapter and model mismatches', () => {
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.5FLASHI2V', 'fal'), true);
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.5FLASHI2V', 'samsar'), true);
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.5FLASHI2V', 'gmicloud'), false);
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.0I2V', 'fal'), true);
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.0I2V', 'gmicloud'), true);
  assert.equal(isSubmittedVideoAdapterCompatible('SEEDANCE2.0I2V', 'googleCloud'), false);
  assert.equal(isSubmittedVideoAdapterCompatible('HAPPYHORSEI2V', 'alibabaCloud'), true);
  assert.equal(isSubmittedVideoAdapterCompatible('WANI2V', 'alibabaCloud'), false);
});

test('GMICloud video dispatch consumes both default provider slots', () => {
  const initRequests = [
    { id: 'gmi-one', model: 'SEEDANCEI2V', startImage: 'two.png', dockerVideoProvider: 'gmicloud' },
    { id: 'gmi-two', model: 'SEEDANCEI2V', startImage: 'three.png', dockerVideoProvider: 'gmicloud' },
    { id: 'fal-one', model: 'WANI2V', startImage: 'four.png', dockerVideoProvider: 'fal' },
    { id: 'fal-two', model: 'WANI2V', startImage: 'five.png', dockerVideoProvider: 'fal' },
    { id: 'fal-three', model: 'WANI2V', startImage: 'six.png', dockerVideoProvider: 'fal' },
  ];

  assert.deepEqual(
    selectAiVideoDispatchRequests({ initRequests }).map(({ id }) => id),
    ['gmi-one', 'gmi-two', 'fal-one', 'fal-two', 'fal-three'],
  );
});

test('saved GMICloud output awaiting billing frees global and provider slots', () => {
  const savedResults = Array.from({ length: 5 }, (_, index) => ({
    id: `completed-${index}`,
    model: 'SEEDANCEI2V',
    status: 'PENDING',
    dockerVideoProvider: 'gmicloud',
    videoBillingSavedResult: { remoteUrl: `https://cdn.example/${index}.mp4` },
  }));
  const initRequests = [
    { id: 'next-gmi-one', model: 'SEEDANCEI2V', startImage: 'one.png', dockerVideoProvider: 'gmicloud' },
    { id: 'next-gmi-two', model: 'SEEDANCEI2V', startImage: 'two.png', dockerVideoProvider: 'gmicloud' },
    { id: 'next-fal', model: 'WANI2V', startImage: 'three.png', dockerVideoProvider: 'fal' },
  ];

  assert.equal(reservesAiVideoProviderSlot(savedResults[0]), false);
  assert.equal(reservesAiVideoProviderSlot({ status: 'PENDING', dockerVideoProvider: 'gmicloud' }), true);
  assert.deepEqual(selectAiVideoDispatchRequests({
    activeRequests: savedResults,
    initRequests,
  }).map(({ id }) => id), ['next-gmi-one', 'next-gmi-two', 'next-fal']);
  assert.deepEqual(selectAiVideoDispatchRequests({
    activeRequests: [
      ...savedResults,
      { status: 'PENDING', model: 'SEEDANCEI2V', dockerVideoProvider: 'gmicloud' },
    ],
    initRequests,
  }).map(({ id }) => id), ['next-gmi-one', 'next-fal']);
});

test('GMICloud retry backoff reserves the session queue head', () => {
  const nowMs = new Date('2026-08-04T08:00:00.000Z').getTime();
  const delayedQueueHead = {
    id: 'gmi-retry',
    sessionId: 'session-one',
    model: 'SEEDANCEI2V',
    startImage: 'one.png',
    dockerVideoProvider: 'gmicloud',
    nextAttemptAfter: new Date(nowMs + 30_000),
  };
  const laterSameSession = {
    id: 'gmi-next-layer',
    sessionId: 'session-one',
    model: 'SEEDANCEI2V',
    startImage: 'two.png',
    dockerVideoProvider: 'gmicloud',
  };
  const unrelatedProvider = {
    id: 'fal-one',
    sessionId: 'session-one',
    model: 'WANI2V',
    startImage: 'three.png',
    dockerVideoProvider: 'fal',
  };

  assert.deepEqual(
    selectAiVideoDispatchRequests({
      initRequests: [delayedQueueHead, laterSameSession, unrelatedProvider],
      nowMs,
    }).map(({ id }) => id),
    ['fal-one'],
  );

  assert.deepEqual(
    selectAiVideoDispatchRequests({
      initRequests: [delayedQueueHead, laterSameSession, unrelatedProvider],
      nowMs: nowMs + 30_000,
    }).map(({ id }) => id),
    ['gmi-retry', 'fal-one'],
  );
});

test('the provider limit does not change non-GMICloud concurrency', () => {
  const falRequests = Array.from({ length: 6 }, (_, index) => ({
    id: `fal-${index}`,
    model: 'WANI2V',
    startImage: `${index}.png`,
    dockerVideoProvider: 'fal',
  }));

  assert.equal(
    selectAiVideoDispatchRequests({ initRequests: falRequests }).length,
    5,
  );
  assert.equal(isGmiCloudVideoRequest({
    model: 'VEO3.1',
    dockerVideoProvider: 'gmicloud',
  }), true);
});

test('GMICloud concurrency recognizes standalone wrapper rows before submission', () => {
  assert.equal(isGmiCloudVideoRequest({
    model: 'SAMSAR_EXTERNAL_VIDEO',
    originalVideoModel: 'VEO3.1I2V',
    startImage: 'start.png',
    dockerVideoProviderOverride: 'gmicloud',
  }), true);
});

test('GMICloud concurrency defaults to two and remains configurable', () => {
  assert.equal(getMaxConcurrentGmiCloudVideoRequests({}), 2);
  assert.equal(getMaxConcurrentGmiCloudVideoRequests({
    AI_VIDEO_MAX_CONCURRENT_GMICLOUD_REQUESTS: '3',
  }), 3);
});

test('base generation retry picks the next highest scored filter pass for each retry', () => {
  const passes = [
    { score: 0.45, src: 'low.png' },
    { score: 0.95, src: 'best.png' },
    { score: 0.72, src: 'middle.png' },
  ];

  assert.equal(selectFilterPassForBaseGenerationRetry(passes, 0).pass.src, 'best.png');
  assert.equal(selectFilterPassForBaseGenerationRetry(passes, 1).pass.src, 'middle.png');
  assert.equal(selectFilterPassForBaseGenerationRetry(passes, 2).pass.src, 'low.png');
});

test('base generation retry stops after unique filter passes are exhausted', () => {
  const passes = [
    { score: 10, src: 'best.png' },
    { score: 5, src: 'second.png' },
  ];

  const selected = selectFilterPassForBaseGenerationRetry(passes, 4);

  assert.equal(selected, null);
});

test('base generation retry excludes the active image before ranking fallbacks', () => {
  const passes = [
    { score: 10, src: 'generations/current.png', description: 'current' },
    { score: 8, src: 'assets/generations/fallback.png', description: 'fallback' },
  ];

  const selected = selectFilterPassForBaseGenerationRetry(passes, 0, {
    excludeSources: ['/generations/current.png'],
  });

  assert.equal(selected.pass.src, 'assets/generations/fallback.png');
  assert.equal(selected.pass.description, 'fallback');
});

test('legacy express Cosmos jobs retry even when the old queue row omitted the flag', () => {
  assert.equal(shouldRetryBaseGeneration({
    generation: { retryOnFail: false },
    videoSession: { isExpressGeneration: true },
    model: 'COSMOS3SUPERI2V',
  }), true);
  assert.equal(shouldRetryBaseGeneration({
    generation: { retryOnFail: false },
    videoSession: { isExpressGeneration: false },
    model: 'COSMOS3SUPERI2V',
  }), false);
});

test('terminal AI-video errors retain the provider moderation reason', () => {
  const message = buildBaseGenerationFailureMessage({
    tries: 2,
    providerFailureMessage: '400 Input text data may contain inappropriate content.',
  });

  assert.match(message, /failed after 3 attempts/);
  assert.match(message, /inappropriate content/);
});

test('base generation allows exactly three total attempts', () => {
  assert.equal(hasRemainingBaseGenerationAttempts(0), true);
  assert.equal(hasRemainingBaseGenerationAttempts(1), true);
  assert.equal(hasRemainingBaseGenerationAttempts(2), false);
  assert.equal(hasRemainingBaseGenerationAttempts(3), false);
});

test('Infinitezoom retries retain the resolved swirl and zoom strategy', () => {
  assert.equal(getRetryPromptSeedAction({
    promptSeedContext: {
      sceneAction: 'Original narrative action',
      resolvedPrompt: 'Camera swirls clockwise and zooms in',
      promptStrategy: 'infinitezoom',
    },
    currentLayer: { prompt: 'Current layer prompt' },
    fallbackPrompt: 'Previously generated prompt',
  }), 'Camera swirls clockwise and zooms in');

  assert.equal(getRetryPromptSeedAction({
    promptSeedContext: {
      sceneAction: 'Original narrative action',
      resolvedPrompt: 'Previously generated meta prompt',
      promptStrategy: 'image_to_video_meta_prompt',
    },
    currentLayer: { prompt: 'Current layer prompt' },
  }), 'Original narrative action');
});

test('session inference override wins for express generation retries', async () => {
  assert.equal(await getInferenceModelForSession({
    expressGenerationInferenceModel: 'Qwen 3.8 Max',
    inferenceModel: 'gemini-4-carbon',
  }), 'QWEN3.8');
  assert.equal(await getInferenceModelForSession({
    inferenceModel: 'gemini-4-carbon',
  }), 'gemini-4-carbon');
  assert.equal(await getInferenceModelForSession({
    expressGenerationInferenceModel: 'Kimi K3',
  }), 'kimi-k3');
});

test('request inference settings win over express session and account fallbacks', async () => {
  assert.deepEqual(await getInferenceSettingsForSession({
    expressGenerationInferenceModel: 'gemini-4-carbon',
    expressGenerationInferenceModelAuthorization: 'deployed',
  }, {
    inferenceModel: 'Qwen 3.8 Max',
    selectedInferenceModelAuthorization: 'native',
  }), {
    model: 'QWEN3.8',
    authorization: 'native',
  });
});

test('express session authorization wins over generic session authorization', async () => {
  assert.deepEqual(await getInferenceSettingsForSession({
    expressGenerationInferenceModel: 'Qwen 3.8 Max',
    inferenceModel: 'gemini-4-carbon',
    expressGenerationInferenceModelAuthorization: 'deployed',
    inferenceModelAuthorization: 'native',
  }), {
    model: 'QWEN3.8',
    authorization: 'deployed',
  });
});

test('GPT 6.2 Astra effort follows explicit request, legacy alias, and session precedence', async () => {
  assert.deepEqual(await getInferenceSettingsForSession({
    inferenceModel: 'gpt-6.2-astra',
    inferenceEffort: 'xhigh',
  }), {
    model: 'gpt-6.2-astra',
    effort: 'xhigh',
    authorization: '',
  });
  assert.deepEqual(await getInferenceSettingsForSession({}, {
    inferenceModel: 'gpt-6.2-astra-xhigh',
  }), {
    model: 'gpt-6.2-astra',
    effort: 'xhigh',
    authorization: '',
  });
  assert.deepEqual(await getInferenceSettingsForSession({
    inferenceModel: 'gpt-6.2-astra-xhigh',
    inferenceEffort: 'xhigh',
  }, {
    inferenceModel: 'gpt-6.2-astra-xhigh',
    effort: 'high',
  }), {
    model: 'gpt-6.2-astra',
    effort: 'high',
    authorization: '',
  });
});

test('connected audio duration is clamped to the connected scene duration', () => {
  assert.equal(
    resolveConnectedAudioLayerDuration({
      generationType: 'sound_effect',
      generatedAudioDuration: 11.4,
      layerDuration: 8,
    }),
    8,
  );
  assert.equal(
    resolveConnectedAudioLayerDuration({
      generationType: 'speech',
      generatedAudioDuration: 11.4,
      layerDuration: 8,
    }),
    8,
  );
});

test('lip-sync completion cannot shorten the source scene timeline', () => {
  assert.equal(
    resolveCompletedLayerDuration({
      currentLayerDuration: 4.87,
      generatedLayerDuration: 4.04,
      generatedFrameCount: 97,
      framesPerSecond: 24,
      model: 'SYNCLIPSYNC',
      isAudioVideoGeneration: true,
    }),
    4.87,
  );
});

test('lip-sync completion keeps the existing duration for frame-rounding differences', () => {
  assert.equal(
    resolveCompletedLayerDuration({
      currentLayerDuration: 4.87,
      generatedLayerDuration: 4.875,
      generatedFrameCount: 117,
      framesPerSecond: 24,
      model: 'SYNCLIPSYNC',
      isAudioVideoGeneration: true,
    }),
    4.87,
  );
});

test('lip-sync retries alternate between the two fallback models', () => {
  assert.equal(getRetryLipSyncModel('SYNCLIPSYNC'), 'HUMMINGBIRDLIPSYNC');
  assert.equal(getRetryLipSyncModel('HUMMINGBIRDLIPSYNC'), 'SYNCLIPSYNC');
  assert.equal(getRetryLipSyncModel('KLINGLIPSYNC'), 'KLINGLIPSYNC');
});

test('non-lip-sync completion follows generated duration', () => {
  assert.equal(
    resolveCompletedLayerDuration({
      currentLayerDuration: 4.87,
      generatedLayerDuration: 2.16,
      model: 'COSMOS3SUPERI2V',
      isAudioVideoGeneration: false,
    }),
    2.16,
  );
});

test('terminal base failure leaves express session active for delete reflow', () => {
  const update = buildBaseGenerationTerminalFailureUpdate(
    { layerAiVideoType: 'narration' },
    'AI video generation failed after 3 attempts.'
  );

  assert.equal(update['layers.$.aiVideoGenerationStatus'], 'FAILED');
  assert.equal(update['layers.$.aiVideoGenerationPending'], false);
  assert.equal(update['expressGenerationStatus.delete_reflow'], 'INIT');
  assert.equal(update['expressGenerationStatus.timeline_reflowed'], 'INIT');
  assert.equal(Object.hasOwn(update, 'expressGenerationPending'), false);
  assert.equal(Object.hasOwn(update, 'expressGenerationFailed'), false);
  assert.equal(Object.hasOwn(update, 'expressGenerationStatus.status'), false);
  assert.equal(Object.hasOwn(update, 'expressGenerationStatus.ai_video_generation'), false);
});

test('terminal character base failure also disables pending lip sync on that layer', () => {
  const update = buildBaseGenerationTerminalFailureUpdate(
    { layerAiVideoType: 'character' },
    'AI video generation failed after 3 attempts.'
  );

  assert.equal(update['layers.$.lipSyncGenerationPending'], false);
});

test('Runway polling 429 is treated as transient provider backoff, not failure', () => {
  const error = {
    message: 'Request failed with status code 429',
    response: {
      status: 429,
      headers: { 'retry-after': '12' },
    },
  };

  assert.equal(isTransientProviderError(error), true);

  const update = buildTransientProviderErrorUpdate(
    { status: 'PENDING', transientProviderErrorCount: 0 },
    error,
    'poll'
  );

  assert.equal(update.set.status, 'PENDING');
  assert.equal(update.set.rowLocked, false);
  assert.equal(update.set.lastTransientProviderErrorStatus, 429);
  assert.equal(update.set.transientProviderErrorPhase, 'poll');
  assert.deepEqual(update.inc, { transientProviderErrorCount: 1 });
  assert.ok(update.set.nextAttemptAfter instanceof Date);
  assert.equal(Object.hasOwn(update.set, 'numRetries'), false);
});

test('image-to-video 429 retries the same adapter and stops after three explicit rejections', () => {
  const request = {
    model: 'COSMOS3SUPERI2V',
    prompt: 'Keep this exact prompt',
    startImage: '/persistent/assets/start.png',
    status: 'INIT',
    transientProviderErrorCount: 0,
  };
  const rateLimitError = {
    message: 'rate limited',
    response: { status: 429, headers: {} },
  };

  assert.equal(isSafeProviderSubmissionRetry(rateLimitError), true);
  const firstRejection = buildTransientProviderErrorUpdate(
    request,
    rateLimitError,
    'submit',
  );
  assert.equal(firstRejection.set.status, 'INIT');
  assert.equal(firstRejection.set.transientProviderErrorExhausted, false);

  const thirdRejection = buildTransientProviderErrorUpdate({
    ...request,
    transientProviderErrorCount: 2,
  }, rateLimitError, 'submit');
  assert.equal(thirdRejection.set.status, 'FAILED');
  assert.equal(thirdRejection.set.retryOnFail, false);
  assert.equal(thirdRejection.set.transientProviderErrorExhausted, true);
  assert.equal(thirdRejection.set.providerFailureDefinitive, true);
  assert.equal(thirdRejection.set.submissionOutcomeUnknown, false);
});

test('image-to-video submit 503 is not safe to resubmit because acceptance is ambiguous', () => {
  const error = {
    message: 'Service unavailable',
    response: { status: 503, headers: {} },
  };

  assert.equal(isTransientProviderError(error), true);
  assert.equal(isSafeProviderSubmissionRetry(error), false);
});

test('explicit GMICloud unusable-token rejection retries the same request only within the bounded submit budget', () => {
  const error = {
    code: 'gmicloud_token_unusable',
    message: 'GMICloud submit failed (500): 1004: token is unusable',
    response: { status: 503, headers: {} },
  };
  const request = {
    model: 'SEEDANCE2.0I2V',
    dockerVideoProvider: 'gmicloud',
    status: 'INIT',
    transientProviderErrorCount: 0,
  };

  assert.equal(isSafeProviderSubmissionRetry(error), true);
  assert.equal(isSafeProviderSubmissionRetry({ ...error, response: { status: 502 } }), false);
  const firstRejection = buildTransientProviderErrorUpdate(request, error, 'submit');
  assert.equal(firstRejection.set.status, 'INIT');
  assert.equal(firstRejection.set.lastProviderFailureMessage, error.message);
  assert.equal(firstRejection.set.submissionOutcomeUnknown, false);

  const thirdRejection = buildTransientProviderErrorUpdate({
    ...request,
    transientProviderErrorCount: 2,
  }, error, 'submit');
  assert.equal(thirdRejection.set.status, 'FAILED');
  assert.equal(thirdRejection.set.retryOnFail, false);
  assert.equal(thirdRejection.set.providerFailureDefinitive, true);
  assert.equal(thirdRejection.set.submissionOutcomeUnknown, false);
});

test('only an explicit GMICloud submit rejection with another scored image can retry', () => {
  const request = {
    model: 'SEEDANCE2.0I2V',
    startImage: 'generations/selected.png',
    initialStartImageSources: ['generations/selected.png'],
    fallbackStartImages: [
      { src: 'generations/selected.png', score: 99 },
      { src: 'generations/alternate.png', score: 80 },
    ],
    retryOnFail: true,
    dockerVideoProvider: 'gmicloud',
  };
  const rejection = {
    code: 'gmicloud_submit_rejected',
    response: { status: 400 },
  };

  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, request), true);
  const nativeSoundScene = {
    ...request, model: 'SEEDANCE2.5I2V', isAudioVideoGeneration: true, generationType: 'sound_effect',
  };
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, nativeSoundScene), true);
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, {
    ...nativeSoundScene, videoLink: 'https://cdn.example.com/base.mp4',
    samsarExternalProviderStage: 'sound_effect_generation',
  }), false);
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, {
    ...request,
    attemptedFallbackStartImageSources: ['generations/alternate.png'],
  }), false);
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, {
    ...request,
    fallbackStartImages: [],
  }), false);
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, {
    ...request,
    retryOnFail: false,
  }), false);
  assert.equal(canRetryRejectedGmiCloudSubmission(rejection, {
    ...request,
    dockerVideoProvider: 'fal',
  }), false);
  assert.equal(canRetryRejectedGmiCloudSubmission({
    code: 'server_error',
    response: { status: 502 },
  }, request), false);
  assert.equal(canRetryRejectedGmiCloudSubmission({
    code: 'invalid_input',
    response: { status: 400 },
  }, request), false);
});

test('nested fetch network failures are treated as transient provider errors', () => {
  const error = new TypeError('fetch failed', {
    cause: Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }),
  });

  assert.equal(isTransientProviderError(error), true);
});

test('standalone text-to-video 429 uses the same bounded safe-submit retry contract', (t) => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  const previousEnvironment = process.env.CURRENT_ENV;
  t.after(() => {
    if (previousEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
    if (previousEnvironment === undefined) delete process.env.CURRENT_ENV;
    else process.env.CURRENT_ENV = previousEnvironment;
  });
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.CURRENT_ENV = 'standalone';

  const request = {
    model: 'VEO3.1',
    prompt: 'A landscape at sunrise',
    status: 'INIT',
    transientProviderErrorCount: 2,
  };
  const rateLimitError = {
    message: 'rate limited',
    response: { status: 429, headers: {} },
  };

  const thirdRejection = buildTransientProviderErrorUpdate(
    request,
    rateLimitError,
    'submit',
  );
  assert.equal(thirdRejection.set.status, 'FAILED');
  assert.equal(thirdRejection.set.providerFailureDefinitive, true);
  assert.equal(thirdRejection.set.submissionOutcomeUnknown, false);
});

test('hosted text-to-video bounds explicit rejected submissions like Docker', (t) => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  const previousEnvironment = process.env.CURRENT_ENV;
  t.after(() => {
    if (previousEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
    if (previousEnvironment === undefined) delete process.env.CURRENT_ENV;
    else process.env.CURRENT_ENV = previousEnvironment;
  });
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  process.env.CURRENT_ENV = 'production';

  const update = buildTransientProviderErrorUpdate({
    model: 'VEO3.1',
    status: 'INIT',
    transientProviderErrorCount: 2,
  }, {
    message: 'rate limited',
    response: { status: 429, headers: {} },
  }, 'submit');

  assert.equal(update.set.status, 'FAILED');
  assert.equal(update.set.transientProviderErrorExhausted, true);
});

test('definitive standalone failures rotate through the saved adapter order', (t) => {
  const envKeys = [
    'CURRENT_ENV',
    'SAMSAR_DEPLOYMENT_EDITION',
    'SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH',
    'ALIBABA_API_KEY',
    'FAL_API_KEY',
    'SAMSAR_API_KEY',
  ];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-video-retry-plan-'));
  const preferencesPath = path.join(temporaryDirectory, 'model-adapter-preferences.json');
  t.after(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    envKeys.forEach((key) => {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    });
  });
  fs.writeFileSync(preferencesPath, JSON.stringify({
    modelProviderPriority: {
      HAPPYHORSEI2V: ['alibabaCloud', 'fal', 'samsar'],
      'VEO3.1': ['samsar', 'fal'],
    },
  }));
  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = preferencesPath;
  process.env.ALIBABA_API_KEY = 'alibaba-key';
  process.env.FAL_API_KEY = 'fal-key';
  process.env.SAMSAR_API_KEY = 'samsar-key';

  assert.deepEqual(buildDockerVideoAdapterRetryPlan({
    model: 'HAPPYHORSEI2V',
    startImage: '/persistent/assets/start.png',
    dockerVideoProvider: 'alibabaCloud',
    providerFailureDefinitive: true,
  }), {
    model: 'HAPPYHORSEI2V',
    currentProvider: 'alibabaCloud',
    nextProvider: 'fal',
    attemptedProviders: ['alibabaCloud'],
  });

  assert.deepEqual(buildDockerVideoAdapterRetryPlan({
    model: 'HAPPYHORSEI2V',
    startImage: '/persistent/assets/start.png',
    dockerVideoProvider: 'fal',
    dockerAdapterAttemptedProviders: ['alibabaCloud'],
    providerFailureDefinitive: true,
  }), {
    model: 'HAPPYHORSEI2V',
    currentProvider: 'fal',
    nextProvider: 'samsar',
    attemptedProviders: ['alibabaCloud', 'fal'],
  });

  assert.deepEqual(buildDockerVideoAdapterRetryPlan({
    model: 'VEO3.1',
    prompt: 'A landscape at sunrise',
    dockerVideoProvider: 'samsar',
    providerFailureDefinitive: true,
  }), {
    model: 'VEO3.1',
    currentProvider: 'samsar',
    nextProvider: 'fal',
    attemptedProviders: ['samsar'],
  });
});

test('adapter retry plan refuses ambiguous submissions and hosted production', (t) => {
  const envKeys = [
    'CURRENT_ENV',
    'SAMSAR_DEPLOYMENT_EDITION',
    'SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED',
    'FAL_API_KEY',
    'SAMSAR_API_KEY',
  ];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  t.after(() => {
    envKeys.forEach((key) => {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    });
  });
  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.FAL_API_KEY = 'fal-key';
  process.env.SAMSAR_API_KEY = 'samsar-key';

  const ambiguousRequest = {
    model: 'COSMOS3SUPERI2V',
    startImage: '/persistent/assets/start.png',
    dockerVideoProvider: 'fal',
    providerFailureDefinitive: true,
    submissionOutcomeUnknown: true,
  };
  assert.equal(buildDockerVideoAdapterRetryPlan(ambiguousRequest), null);

  assert.equal(buildDockerVideoAdapterRetryPlan({
    model: 'SEEDANCE2.0I2V',
    startImage: 'https://media.example/start.png',
    dockerVideoProvider: 'samsar',
    dockerAdapterFailoverDisabled: true,
    providerFailureDefinitive: true,
    submissionOutcomeUnknown: false,
  }), null);

  process.env.CURRENT_ENV = 'production';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = 'true';
  assert.equal(buildDockerVideoAdapterRetryPlan({
    ...ambiguousRequest,
    submissionOutcomeUnknown: false,
  }), null);
});

test('Samsar external pending video status uses a three-second polling cadence', () => {
  assert.equal(
    getPendingPollIntervalMs('SAMSAR_EXTERNAL_VIDEO', {
      samsarExternalProvider: true,
    }),
    3000,
  );
});

test('explicit provider failures use deterministic exponential retry backoff', () => {
  assert.equal(getExplicitFailureRetryBackoffMs(0), 10000);
  assert.equal(getExplicitFailureRetryBackoffMs(1), 20000);
  assert.equal(getExplicitFailureRetryBackoffMs(2), 40000);
  assert.equal(getExplicitFailureRetryBackoffMs(3), 60000);
});

test('an unreachable managed media tunnel defers provider submission for retry', () => {
  const error = Object.assign(new Error('fresh provider media URL unavailable'), {
    code: 'SAMSAR_MEDIA_TUNNEL_UNREACHABLE',
    retryable: true,
  });

  assert.equal(isTransientProviderError(error), true);
  const update = buildTransientProviderErrorUpdate(
    { status: 'INIT', transientProviderErrorCount: 0 },
    error,
    'submit',
  );
  assert.equal(update.set.status, 'INIT');
  assert.equal(update.set.rowLocked, false);
  assert.equal(update.set.transientProviderErrorPhase, 'submit');
  assert.equal(update.set.transientProviderErrorExhausted, false);
  assert.deepEqual(update.inc, { mediaTunnelRefreshErrorCount: 1 });
  assert.equal(Object.hasOwn(update.inc, 'transientProviderErrorCount'), false);
});

test('managed media tunnel refreshes exhaust a bounded preparation budget', () => {
  const error = Object.assign(new Error('fresh provider media URL unavailable'), {
    code: 'SAMSAR_MEDIA_TUNNEL_UNREACHABLE',
    retryable: true,
  });

  const update = buildTransientProviderErrorUpdate(
    {
      status: 'INIT',
      model: 'SYNCLIPSYNC',
      transientProviderErrorCount: 99,
      mediaTunnelRefreshErrorCount: 12,
    },
    error,
    'submit',
  );

  assert.equal(update.set.status, 'FAILED');
  assert.equal(update.set.nextAttemptAfter, null);
  assert.equal(update.set.transientProviderErrorExhausted, true);
  assert.equal(update.set.infrastructureFailureCode, 'PROVIDER_NETWORK_RETRY_EXHAUSTED');
  assert.deepEqual(update.inc, { mediaTunnelRefreshErrorCount: 1 });
});

test('repeated transient provider errors are promoted to FAILED for normal retry handling', () => {
  const error = {
    message: 'Internal Server Error',
    response: { status: 500, headers: {} },
  };

  const update = buildTransientProviderErrorUpdate(
    { status: 'PENDING', transientProviderErrorCount: 99 },
    error,
    'poll'
  );

  assert.equal(update.set.status, 'FAILED');
  assert.equal(update.set.rowLocked, false);
  assert.equal(update.set.nextAttemptAfter, null);
  assert.equal(update.set.expireAt, null);
  assert.equal(update.set.transientProviderErrorExhausted, true);
  assert.equal(Object.hasOwn(update.set, 'numRetries'), false);
});

test('stale base provider polling transient errors are promoted to FAILED', () => {
  const error = {
    message: 'Internal Server Error',
    response: { status: 500, headers: {} },
  };

  const update = buildTransientProviderErrorUpdate(
    {
      status: 'PENDING',
      model: 'HAPPYHORSEI2V',
      transientProviderErrorCount: 1,
      requestSubmitAt: new Date(Date.now() - 31 * 60 * 1000),
    },
    error,
    'poll'
  );

  assert.equal(update.set.status, 'FAILED');
  assert.equal(update.set.transientProviderErrorExhausted, true);
});

test('hosted Happy Horse uses native Alibaba when adapter routing is configured', () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-hosted-video-routing-'));
  const originalCurrentEnv = process.env.CURRENT_ENV;
  const originalEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  const originalDockerRouting = process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED;
  const originalAvailableModelsPath = process.env.SAMSAR_AVAILABLE_MODELS_PATH;
  const originalAlibabaApiKey = process.env.ALIBABA_API_KEY;
  const originalFalApiKey = process.env.FAL_API_KEY;
  try {
    process.env.CURRENT_ENV = 'production';
    process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
    process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = 'true';
    process.env.SAMSAR_AVAILABLE_MODELS_PATH = path.join(temporaryDirectory, 'unconfigured-available-models.json');
    process.env.ALIBABA_API_KEY = 'alibaba-key';
    process.env.FAL_API_KEY = 'fal-key';

    assert.equal(shouldUseAlibabaNativeHappyHorse({ model: 'HAPPYHORSEI2V' }), true);
    delete process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED;
    assert.equal(shouldUseAlibabaNativeHappyHorse({ model: 'HAPPYHORSEI2V' }), false);
  } finally {
    if (originalCurrentEnv === undefined) delete process.env.CURRENT_ENV;
    else process.env.CURRENT_ENV = originalCurrentEnv;
    if (originalEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = originalEdition;
    if (originalDockerRouting === undefined) delete process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED;
    else process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = originalDockerRouting;
    if (originalAvailableModelsPath === undefined) delete process.env.SAMSAR_AVAILABLE_MODELS_PATH;
    else process.env.SAMSAR_AVAILABLE_MODELS_PATH = originalAvailableModelsPath;
    if (originalAlibabaApiKey === undefined) delete process.env.ALIBABA_API_KEY;
    else process.env.ALIBABA_API_KEY = originalAlibabaApiKey;
    if (originalFalApiKey === undefined) delete process.env.FAL_API_KEY;
    else process.env.FAL_API_KEY = originalFalApiKey;
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('Docker Happy Horse uses native Alibaba only when it wins provider priority', () => {
  const originalCurrentEnv = process.env.CURRENT_ENV;
  const originalPreferencesPath = process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH;
  const originalAlibabaApiKey = process.env.ALIBABA_API_KEY;
  const originalFalApiKey = process.env.FAL_API_KEY;
  const originalSamsarApiKey = process.env.SAMSAR_API_KEY;
  try {
    process.env.CURRENT_ENV = 'docker';
    process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = path.join(
      os.tmpdir(),
      `samsar-no-saved-video-providers-${process.pid}.json`,
    );
    process.env.ALIBABA_API_KEY = 'alibaba-key';
    process.env.FAL_API_KEY = 'fal-key';
    process.env.SAMSAR_API_KEY = 'samsar-key';
    assert.equal(shouldUseAlibabaNativeHappyHorse({ model: 'HAPPYHORSEI2V' }), false);
    delete process.env.SAMSAR_API_KEY;
    assert.equal(shouldUseAlibabaNativeHappyHorse({ model: 'HAPPYHORSEI2V' }), true);
    assert.equal(shouldUseAlibabaNativeHappyHorse({
      model: 'HAPPYHORSEI2V',
      dockerVideoProviderOverride: 'fal',
    }), false);

    delete process.env.ALIBABA_API_KEY;
    assert.equal(shouldUseAlibabaNativeHappyHorse({ model: 'HAPPYHORSEI2V' }), false);
  } finally {
    if (originalCurrentEnv === undefined) delete process.env.CURRENT_ENV;
    else process.env.CURRENT_ENV = originalCurrentEnv;
    if (originalPreferencesPath === undefined) delete process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH;
    else process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = originalPreferencesPath;
    if (originalAlibabaApiKey === undefined) delete process.env.ALIBABA_API_KEY;
    else process.env.ALIBABA_API_KEY = originalAlibabaApiKey;
    if (originalFalApiKey === undefined) delete process.env.FAL_API_KEY;
    else process.env.FAL_API_KEY = originalFalApiKey;
    if (originalSamsarApiKey === undefined) delete process.env.SAMSAR_API_KEY;
    else process.env.SAMSAR_API_KEY = originalSamsarApiKey;
  }
});

test('Happy Horse polling keeps persisted native and legacy FAL task routing stable', () => {
  assert.equal(shouldUseAlibabaNativeHappyHorse({
    model: 'HAPPYHORSEI2V',
    generationId: 'alibaba-happyhorse:task-123',
  }), true);
  assert.equal(shouldUseAlibabaNativeHappyHorse({
    model: 'HAPPYHORSEI2V',
    generationId: 'legacy-fal-request-id',
  }), false);
});

test('Mongo server selection timeouts are treated as transient DB errors', () => {
  const error = {
    name: 'MongoServerSelectionError',
    message: 'connection timed out',
    cause: {
      name: 'MongoNetworkTimeoutError',
      message: 'connection timed out',
    },
  };

  assert.equal(isTransientMongoError(error), true);
});

test('non-Mongo application errors are not treated as transient DB errors', () => {
  const error = new Error('Provider returned invalid payload');

  assert.equal(isTransientMongoError(error), false);
});

for (const model of ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2']) {
  test(`${model} keeps explicit and persisted effort for video vision retries`, async () => {
    assert.deepEqual(await getInferenceSettingsForSession({
      inferenceModel: model, inferenceEffort: 'xhigh',
    }), { model, effort: 'xhigh', authorization: '' });
    assert.deepEqual(await getInferenceSettingsForSession({}, {
      inferenceModel: `${model}-xhigh`, effort: 'high',
    }), { model, effort: 'high', authorization: '' });
  });
}

test('standalone sessions without a default retain their explicit inference setting', async (t) => {
  const previousEnv = process.env;
  t.after(() => { process.env = previousEnv; });
  process.env = { SAMSAR_DEPLOYMENT_EDITION: 'standalone' };
  assert.deepEqual(await getInferenceSettingsForSession(), { model: '', authorization: '' });
  assert.equal(await getInferenceModelForSession({ inferenceModel: 'claude-opus-5.5' }), 'claude-opus-5.5');
});
