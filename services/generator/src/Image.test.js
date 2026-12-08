import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Types } from 'mongoose';

import { __testOnly__ } from './Image.js';
import VideoSession from './schema/VideoSession.js';

test('definitive provider rejections prune singular express scenes only after three additional generations', () => {
  const session = { isExpressGeneration: true, narrativeType: 'singular' };
  const rejected = { image: null, status: 422, definitiveAdapterFailure: true,
    error: 'The content could not be processed because it contained material flagged by a content checker.' };
  let payload = { generationRetryCount: 0, failureRetryCount: 0 };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal(__testOnly__.getTerminalGenerationPruneOptions(session, payload, rejected).pruneLayer, false);
    const retry = __testOnly__.getImageGenerationRetryPlan(payload, 1000);
    assert.ok(retry, 'each of the first three failures has one new-generation retry');
    payload = { ...payload, ...retry.setFields, failureRetryCount: attempt + 1 };
  }
  assert.equal(__testOnly__.getImageGenerationRetryPlan(payload, 1000), null);
  assert.deepEqual(__testOnly__.getTerminalGenerationPruneOptions(session, payload, rejected), {
    pruneLayer: true, allowExpressImageLayerPrune: true,
  });
  assert.equal(__testOnly__.getTerminalGenerationPruneOptions(
    { ...session, narrativeType: 'branched' }, payload, rejected,
  ).pruneLayer, true);
  assert.equal(__testOnly__.getTerminalGenerationPruneOptions(
    { ...session, isExpressGeneration: false }, payload, rejected,
  ).pruneLayer, false);
});

test('terminal provider prune requires the current rejection and preserves uncertain or infrastructure outcomes', () => {
  const session = { isExpressGeneration: true };
  const payload = { generationRetryCount: 3, imageSubmissionAttempt: { state: 'REJECTED' } };
  const rejected = { image: null, status: 422, definitiveAdapterFailure: true, error: 'Provider content checker rejected the image.' };
  for (const failure of [
    { ...rejected, definitiveAdapterFailure: false },
    { ...rejected, submissionOutcomeUnknown: true },
    { ...rejected, nonPromptProviderFailure: true },
    { ...rejected, preserveExpressImageLayer: true },
    { ...rejected, providerPollFailure: true },
    { ...rejected, imageBillingPending: true },
    { ...rejected, status: 503 },
    { ...rejected, status: 401 },
    { ...rejected, error: 'API key is not configured.' },
    { ...rejected, image: 'already-returned.png' },
  ]) {
    assert.equal(__testOnly__.getTerminalGenerationPruneOptions(session, payload, failure).pruneLayer, false);
  }
  for (const state of ['SUBMITTING', 'UNKNOWN', 'ACCEPTED', 'COMPLETED']) {
    assert.equal(__testOnly__.getTerminalGenerationPruneOptions(session, {
      ...payload, imageSubmissionAttempt: { state },
    }, rejected).pruneLayer, false, state);
  }
  assert.equal(__testOnly__.getTerminalGenerationPruneOptions(session, {
    ...payload, submissionOutcomeUnknown: true,
  }, rejected).pruneLayer, false);
});

test('prune plans preserve completed images, clips, and selected base-image assets regardless of stale stage flags', () => {
  const surviving = { _id: 'surviving', duration: 5 };
  for (const asset of [
    { imageSession: { generationStatus: 'COMPLETED' } },
    { imageSession: { activeGeneratedImage: 'saved.png' } },
    { imageSession: { activeSelectedImage: 'selected.png' } },
    { imageSession: { activeEditedImage: 'edited.png' } },
    { imageSession: { activeImageRemoteLink: 'https://cdn.example/image.png' } },
    { imageSession: { activeItemList: [{ type: 'image', is_base_image: true, src: 'base.png' }] } },
    { aiVideoGenerationStatus: 'completed' },
    { aiVideoLayer: 'saved.mp4' },
    { aiVideoRemoteLink: 'https://cdn.example/clip.mp4' },
  ]) {
    const result = __testOnly__.buildExpressLayerPrunePlan({
      isExpressGeneration: true,
      layers: [{ _id: 'target', duration: 5, ...asset }, surviving],
    }, 'target');
    assert.deepEqual(result, { pruned: false, handled: true, reason: 'completed_layer' });
  }
  assert.equal(__testOnly__.hasCompletedLayerVisual({ hasAiVideoLayer: true, aiVideoGenerationStatus: 'INIT' }), false);
  assert.equal(__testOnly__.hasCompletedLayerVisual({ imageSession: { activeItemList: [
    { type: 'image', src: 'overlay.png' }, { type: 'image', is_base_image: true, src: ' ' },
  ] } }), false);
});

test('image failure reflow respects parent stop intent and leaves source timeline snapshots intact', () => {
  const active = { isExpressGeneration: true, expressGenerationPending: true };
  assert.equal(__testOnly__.isExpressImageFailureSessionStopped(active), false);
  for (const fields of [
    { expressGenerationPending: false }, { expressGenerationPaused: true },
    { expressGenerationCancelled: true }, { expressGenerationFailed: true },
    { videoLink: 'finished.mp4' }, { remoteURL: 'https://cdn.example/video.mp4' },
    { expressGenerationStatus: { status: 'COMPLETED' } },
    { hostedAgentBilling: { controlIntent: 'PAUSED' } },
  ]) {
    assert.equal(__testOnly__.isExpressImageFailureSessionStopped({ ...active, ...fields }), true);
  }
  const session = { ...active, layers: [
    { _id: 'failed', duration: 5, durationOffset: 0 },
    { _id: 'retained', duration: 5, durationOffset: 5 },
  ], audioLayers: [{ _id: 'audio', connectedLayerId: 'retained', startTime: 6, endTime: 9, duration: 3 }] };
  const before = structuredClone(session);
  const plan = __testOnly__.buildExpressLayerPrunePlan(session, 'failed');
  assert.equal(plan.pruned, true);
  assert.equal(plan.layers[0].durationOffset, 0);
  assert.equal(plan.audioLayers[0].startTime, 1);
  assert.deepEqual(session, before, 'planning must not mutate the snapshot used by compare-and-set guards');
});

test('F2P: joined reroll scoring takes source scene context from the request snapshot', () => {
  const details = __testOnly__.buildImageThemeScoringContextDetailsForPayload({
    movieResourceList: { scenes: [{ visual: 'First-session anime astronaut.' }] },
    layers: [{
      sourceSceneIndex: 0,
      sourceSceneRef: { version: 1, sourceSessionId: 'older-origin', sceneIndex: 0, scene: { visual: 'Older layer snapshot.' } },
    }],
  }, 0, {
    sourceSceneIndex: 0,
    sourceSceneRef: {
      version: 1, sourceSessionId: 'second-origin', sceneIndex: 0,
      scene: { visual: 'Second-session photorealistic coastal warrior.' },
      themeJson: { style: ['photorealistic', 'historical epic'] },
    },
  });

  assert.equal(details.context, 'Scene visual: Second-session photorealistic coastal warrior.');
  assert.equal(details.diagnostics.sourceSceneIndex, 0);
  assert.equal(details.diagnostics.sourceSceneIndexSource, 'payload.sourceSceneRef');
  assert.equal(details.diagnostics.sceneIndexFallbackUsed, false);
});

test('F2P: image-session source snapshot provides scoring context when joined narrative scenes are absent', () => {
  const details = __testOnly__.buildImageThemeScoringContextDetailsForPayload({
    layers: [{ imageSession: { sourceSceneRef: {
      version: 1, sourceSessionId: 'branch-origin', sceneIndex: 4,
      scene: { visual: 'Canonical alternate branch scene.' },
      themeJson: { style: 'oil painting' },
    } } }],
  }, 0);

  assert.equal(details.context, 'Scene visual: Canonical alternate branch scene.');
  assert.equal(details.diagnostics.sourceSceneIndex, 4);
  assert.equal(details.diagnostics.sourceSceneIndexSource, 'layer.imageSession.sourceSceneRef');
});

test('joined image scoring uses the snapshot theme instead of the first joined session style', () => {
  const sourceSceneRef = {
    version: 1, sourceSessionId: 'second-origin', sceneIndex: 0,
    scene: { visual: 'A historical coastal warrior.' },
    themeJson: { style: ['photorealistic', 'historical epic'] },
  };
  const session = {
    parentJsonTheme: JSON.stringify({ style: ['anime', 'cel-shaded'] }),
    layers: [{ sourceSceneRef: { ...sourceSceneRef, themeJson: { style: 'watercolor' } } }],
  };

  assert.equal(
    __testOnly__.buildImageThemeStyleContext(session, 0, { sourceSceneRef }),
    JSON.stringify(['photorealistic', 'historical epic']),
  );
  assert.equal(__testOnly__.buildImageThemeStyleContext(session, 0), 'watercolor');
  assert.equal(__testOnly__.buildImageThemeScoringContextForPayload(session, 0, {
    prompt: 'The current photorealistic retry prompt.', sourceSceneRef,
  }), 'Layer visual prompt: The current photorealistic retry prompt.');
});

test('source snapshot with no specified style does not inherit an unrelated joined style', () => {
  const session = {
    parentJsonTheme: { style: 'anime' },
    layers: [{ imageSession: { sourceSceneRef: {
      version: 1, sourceSessionId: 'unstyled-origin', sceneIndex: 0,
      scene: { visual: 'A scene with no style restriction.' }, themeJson: {},
    } } }],
  };
  assert.equal(__testOnly__.buildImageThemeStyleContext(session, 0), '');
});

test('ordinary render scoring retains parent style formats and request-prompt precedence', () => {
  for (const [style, expected] of [
    ['  cinematic  ', 'cinematic'],
    [['photorealistic', 'film grain'], JSON.stringify(['photorealistic', 'film grain'])],
    [{ medium: 'oil painting' }, JSON.stringify({ medium: 'oil painting' })],
    [[], ''], [{}, ''],
  ]) {
    const session = {
      parentJsonTheme: JSON.stringify({ style }),
      movieResourceList: { scenes: [{ visual: 'Original scene visual.' }] },
      layers: [{ originalImageGenerationPrompt: 'Original image prompt.' }],
    };
    assert.equal(__testOnly__.buildImageThemeStyleContext(session), expected);
    assert.equal(__testOnly__.buildImageThemeStyleContext(session, 0, { prompt: 'Current request.' }), expected);
    assert.equal(__testOnly__.buildImageThemeScoringContextForPayload(session, 0, { prompt: 'Current request.' }),
      'Layer visual prompt: Current request.');
  }
});

test('image scoring context prefers current request prompt over movie resource scene index', () => {
  const context = __testOnly__.buildImageThemeScoringContext(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
        ],
      },
      layers: [
        {
          originalImageGenerationPrompt: 'Kenji layer prompt',
        },
      ],
    },
    0,
    'Kenji current retry prompt',
  );

  assert.equal(context, 'Layer visual prompt: Kenji current retry prompt');
});

test('image scoring context falls back to layer prompt before scene visual', () => {
  const context = __testOnly__.buildImageThemeScoringContext(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
        ],
      },
      layers: [
        {
          originalImageGenerationPrompt: 'Kenji layer prompt',
        },
      ],
    },
    0,
    '',
  );

  assert.equal(context, 'Layer visual prompt: Kenji layer prompt');
});

test('image scoring context does not use layer index as scene index when scene and layer arrays diverge', () => {
  const context = __testOnly__.buildImageThemeScoringContext(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
          { visual: 'Rack scene visual' },
          { visual: 'Kenji scene visual' },
        ],
      },
      layers: [
        {},
      ],
    },
    0,
    '',
  );

  assert.equal(context, '');
});

test('image scoring context uses explicit source scene index when available', () => {
  const context = __testOnly__.buildImageThemeScoringContext(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
          { visual: 'Rack scene visual' },
          { visual: 'Kenji scene visual' },
        ],
      },
      layers: [
        {
          sourceSceneIndex: 2,
        },
      ],
    },
    0,
    '',
  );

  assert.equal(context, 'Scene visual: Kenji scene visual');
});

test('image scoring payload context uses explicit source scene index for reroll scene visual', () => {
  const details = __testOnly__.buildImageThemeScoringContextDetailsForPayload(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
          { visual: 'Rack scene visual' },
          { visual: 'Kenji scene visual' },
        ],
      },
      layers: [
        {},
      ],
    },
    0,
    {
      sourceSceneIndex: 2,
    },
  );

  assert.equal(details.context, 'Scene visual: Kenji scene visual');
  assert.equal(details.diagnostics.contextType, 'scene_visual');
  assert.equal(details.diagnostics.layerDataIndex, 0);
  assert.equal(details.diagnostics.sourceSceneIndex, 2);
  assert.equal(details.diagnostics.sourceSceneIndexSource, 'payload.sourceSceneIndex');
  assert.equal(details.diagnostics.sceneIndexFallbackUsed, false);
});

test('image scoring context diagnostics identifies selected prompt source', () => {
  const details = __testOnly__.buildImageThemeScoringContextDetails(
    {
      movieResourceList: {
        scenes: [
          { visual: 'Asha scene visual' },
        ],
      },
      layers: [
        {
          originalImageGenerationPrompt: 'Kenji layer prompt',
        },
      ],
    },
    0,
    '',
  );

  assert.equal(details.context, 'Layer visual prompt: Kenji layer prompt');
  assert.equal(details.diagnostics.contextType, 'layer_prompt');
  assert.equal(details.diagnostics.selectedPromptSource, 'layer.originalImageGenerationPrompt');
  assert.equal(details.diagnostics.layerDataIndex, 0);
  assert.equal(details.diagnostics.selectedPromptText.length, 'Kenji layer prompt'.length);
});

test('grounded scoring starts at 65 and relaxes to 50 only after multiple score-only failures', () => {
  assert.equal(__testOnly__.getScoreThresholdCutoff('grounded'), 65);
  assert.equal(
    __testOnly__.getScoreThresholdCutoff('grounded', {
      failureRetryCount: 0,
      filterRetryCount: 1,
    }),
    65,
  );
  assert.equal(
    __testOnly__.getScoreThresholdCutoff('grounded', {
      failureRetryCount: 0,
      filterRetryCount: 2,
    }),
    50,
  );
  assert.equal(
    __testOnly__.getImageFilterScoreCutoff('grounded', {
      failureRetryCount: 0,
      filterRetryCount: 2,
    }),
    65,
  );
});

test('exhausted mixed retries retain terminal fallback and scene pruning', () => {
  const policy = __testOnly__.getTerminalFilterFailurePolicy('grounded', {
    failureRetryCount: 1,
    filterRetryCount: 3,
    generationRetryCount: 3,
  }, { narrativeType: 'singular' });

  assert.equal(policy.fallbackScoreCutoff, 42);
  assert.equal(__testOnly__.getImageFilterScoreCutoff('grounded', {
    failureRetryCount: 2,
  }), 41);
  assert.equal(policy.allowExpressLayerPrune, true);
  assert.equal(
    __testOnly__.hasReachedScoreOnlyFilterRelaxation({
      failureRetryCount: 1,
      filterRetryCount: 2,
    }),
    false,
  );
});

test('terminal recovery follows the shared retry budget without granting extra generations', () => {
  for (const counters of [
    { failureRetryCount: 1, filterRetryCount: 2, generationRetryCount: 2 },
    { failureRetryCount: 1, filterRetryCount: 3, generationRetryCount: 3 },
    { failureRetryCount: 1, filterRetryCount: 2 }, // Older row without the shared counter.
    { failureRetryCount: 2, filterRetryCount: 1, generationRetryCount: 3 },
  ]) {
    const exhausted = __testOnly__.getImageGenerationRetryPlan(counters) === null;
    const policy = __testOnly__.getTerminalFilterFailurePolicy('grounded', counters,
      { narrativeType: 'singular' });
    assert.equal(policy.allowExpressLayerPrune, exhausted);
    assert.equal(policy.fallbackScoreCutoff,
      Math.min(__testOnly__.getScoreThresholdCutoff('grounded', counters), exhausted ? 42 : Infinity));
    if (exhausted && counters.failureRetryCount === 1) {
      assert.equal(__testOnly__.getBestFilterPass([
        { score: 34, src: 'first.png' },
        { score: 48, src: 'second.png' },
        { score: 28, src: 'third.png' },
      ], policy.fallbackScoreCutoff).score, 48);
    }
  }
});

test('exhausted filter retries permit recovery even when an older shared counter is lower', () => {
  const payload = { failureRetryCount: 1, filterRetryCount: 3, generationRetryCount: 2 };
  assert.notEqual(__testOnly__.getImageGenerationRetryPlan(payload), null);
  assert.deepEqual(__testOnly__.getTerminalFilterFailurePolicy('grounded', payload,
    { narrativeType: 'singular' }), {
    fallbackScoreCutoff: 42,
    allowExpressLayerPrune: true,
  });
});

test('terminal score-only fallback rescues the best singular candidate below the normal cutoff', () => {
  const passes = [
    { score: 42, src: 'attempt-1.png' },
    { score: 49, src: 'attempt-2.png' },
    { score: 44, src: 'attempt-3.png' },
  ];
  const policy = __testOnly__.getTerminalFilterFailurePolicy('grounded', {
    failureRetryCount: 0,
    filterRetryCount: 2,
  });

  assert.equal(policy.fallbackScoreCutoff, 42);
  assert.equal(policy.allowExpressLayerPrune, true);
  assert.deepEqual(
    __testOnly__.getBestFilterPass(passes, policy.fallbackScoreCutoff),
    { pass: passes[1], score: 49 },
  );
  assert.deepEqual(
    __testOnly__.getBestFilterPass([passes[0]], policy.fallbackScoreCutoff),
    { pass: passes[0], score: 42 },
  );
  assert.equal(
    __testOnly__.getBestFilterPass([
      { score: 41, src: 'attempt-1.png' },
      { score: 39, src: 'attempt-2.png' },
      { score: 40, src: 'attempt-3.png' },
    ], policy.fallbackScoreCutoff),
    null,
  );
});

test('singular fallback stays at the normal cutoff before repeated score-only failures', () => {
  for (const [videoTone, normalCutoff] of [['grounded', 65], ['default', 50]]) {
    for (const filterRetryCount of [0, 1]) {
      const policy = __testOnly__.getTerminalFilterFailurePolicy(videoTone, {
        failureRetryCount: 0,
        filterRetryCount,
      }, { narrativeType: 'singular' });

      assert.equal(policy.fallbackScoreCutoff, normalCutoff);
      assert.equal(policy.allowExpressLayerPrune, false);
      assert.equal(__testOnly__.getBestFilterPass([
        { score: 42, src: 'early-attempt.png' },
      ], policy.fallbackScoreCutoff), null);
    }
  }
});

test('relaxed terminal fallback still excludes unusable image candidates', () => {
  const policy = __testOnly__.getTerminalFilterFailurePolicy('grounded', {
    failureRetryCount: 0,
    filterRetryCount: 2,
  });
  const passes = [
    { score: 90, src: 'rejected-aspect.png', aspectRatioRejected: true },
    { score: 80 },
    { score: Number.NaN, src: 'invalid-score.png' },
    { score: 42, src: 'usable-fallback.png' },
  ];

  assert.deepEqual(
    __testOnly__.getBestFilterPass(passes, policy.fallbackScoreCutoff),
    { pass: passes[3], score: 42 },
  );
});

test('branched sessions accept the best terminal image candidate at or above 25 before pruning', () => {
  const passes = [
    { score: 27, src: 'attempt-1.png' },
    { score: 35, src: 'attempt-2.png' },
    { score: 24, src: 'attempt-3.png' },
  ];
  const policy = __testOnly__.getTerminalFilterFailurePolicy(
    'grounded',
    { failureRetryCount: 0, filterRetryCount: 2 },
    { narrativeType: 'branched' },
  );

  assert.equal(policy.fallbackScoreCutoff, 25);
  assert.equal(policy.allowExpressLayerPrune, true);
  assert.deepEqual(
    __testOnly__.getBestFilterPass(passes, policy.fallbackScoreCutoff),
    { pass: passes[1], score: 35 },
  );
  assert.equal(
    __testOnly__.getBestFilterPass([
      { score: 24, src: 'attempt-1.png' },
      { score: 17, src: 'attempt-2.png' },
    ], policy.fallbackScoreCutoff),
    null,
  );
});

test('singular sessions lower only terminal fallback after repeated score-only failures', () => {
  const payload = { failureRetryCount: 0, filterRetryCount: 2 };
  for (const videoTone of ['grounded', 'default']) {
    const policy = __testOnly__.getTerminalFilterFailurePolicy(
      videoTone,
      payload,
      { narrativeType: 'singular' },
    );

    assert.equal(__testOnly__.getScoreThresholdCutoff(videoTone, payload), 50);
    assert.equal(policy.fallbackScoreCutoff, 42);
    assert.equal(policy.allowExpressLayerPrune, true);
  }
});

test('selected image candidate keeps its source, score, and description aligned', () => {
  assert.deepEqual(__testOnly__.buildActiveImageCandidate({
    src: 'generations/selected.png',
    remoteSrc: '/generations/selected.png',
    description: 'A presenter points to the quarterly chart.',
    score: '82',
  }), {
    src: 'generations/selected.png',
    remoteSrc: '/generations/selected.png',
    description: 'A presenter points to the quarterly chart.',
    score: 82,
  });
});

test('selected image candidate explicitly clears a missing description', () => {
  assert.deepEqual(__testOnly__.buildActiveImageCandidate({
    src: 'generations/replacement.png',
    description: null,
    score: null,
  }), {
    src: 'generations/replacement.png',
    remoteSrc: '',
    description: '',
    score: null,
  });
});

test('optional image scores preserve missing values and numeric zero', () => {
  assert.equal(__testOnly__.normalizeOptionalScore(null), null);
  assert.equal(__testOnly__.normalizeOptionalScore(''), null);
  assert.equal(__testOnly__.normalizeOptionalScore('not-a-score'), null);
  assert.equal(__testOnly__.normalizeOptionalScore(0), 0);
  assert.equal(__testOnly__.normalizeOptionalScore('0'), 0);
});

test('provider inappropriate-content responses use the safety retry path', () => {
  assert.equal(
    __testOnly__.isSafetyRejectionMessage('400 Input text data may contain inappropriate content.'),
    true,
  );
});

test('image generation retries use bounded exponential backoff', () => {
  const firstDelay = __testOnly__.getImageGenerationRetryDelayMs(1);
  const secondDelay = __testOnly__.getImageGenerationRetryDelayMs(2);
  const thirdDelay = __testOnly__.getImageGenerationRetryDelayMs(3);

  assert.ok(firstDelay >= 250);
  assert.equal(secondDelay, Math.min(firstDelay * 2, thirdDelay));
  assert.ok(thirdDelay >= secondDelay);
  assert.ok(thirdDelay <= 30000);
  assert.equal(
    __testOnly__.getImageGenerationNextAttemptAfter(1, 1000).getTime(),
    1000 + firstDelay,
  );
  assert.equal(
    __testOnly__.getImageGenerationNextAttemptAfter(1, 1000, 60000).getTime(),
    61000,
  );
});

test('image failures and quality rejections share at most three new generation attempts', () => {
  let row = { generationRetryCount: 0, failureRetryCount: 0, filterRetryCount: 0 };
  for (let retry = 1; retry <= 3; retry++) {
    const plan = __testOnly__.getImageGenerationRetryPlan(row, 1000);
    assert.equal(plan.setFields.generationRetryCount, retry);
    assert.equal(plan.setFields.nextAttemptAfter.getTime(),
      1000 + __testOnly__.getImageGenerationRetryDelayMs(retry));
    for (const field of ['apiRequestId', 'apiSubmittedAt', 'providerSubmissionAccepted', 'providerResultUrl']) {
      assert.equal(plan.unsetFields[field], '');
    }
    row = { ...row, ...plan.setFields };
    if (retry % 2) row.failureRetryCount++;
    else row.filterRetryCount++;
  }
  assert.equal(__testOnly__.getImageGenerationRetryPlan(row), null);
  assert.equal(__testOnly__.getImageGenerationRetryPlan({ generationRetryCount: 4 }), null);
});

test('old failure and filter counters cannot grant a fresh three-retry budget', () => {
  assert.equal(__testOnly__.getImageGenerationRetryCount({ failureRetryCount: 1, filterRetryCount: 2 }), 3);
  assert.equal(__testOnly__.getImageGenerationRetryPlan({ generationRetryCount: null,
    failureRetryCount: 1, filterRetryCount: 2 }), null);
  assert.equal(__testOnly__.getImageGenerationRetryCount({ generationRetryCount: 2,
    failureRetryCount: 2, filterRetryCount: 2 }), 2);
});

for (const failureMessage of ['Seedream result failed (422): Generation rejected.',
  'Input text data may contain inappropriate content.']) {
  test(`every retry repairs the prompt when the rewrite model echoes or fails: ${failureMessage}`, async () => {
    const original = 'A cinematic wide shot of a fictional scientist in a subway station.';
    const prompts = new Set([original]);
    let previous = original;
    for (let retry = 1; retry <= 3; retry++) {
      const prompt = await __testOnly__.getAlteredPromptForRetry(original, retry, failureMessage,
        previous, 'generation_failure', 'gemini-4-carbon', undefined, {
          getAlternatePromptFromPrompt: async () => {
            if (retry === 2) throw new Error('Rewrite unavailable');
            return previous;
          },
        });
      assert.equal(prompts.has(prompt), false);
      assert.match(prompt, /subway station/);
      prompts.add(prompt);
      previous = prompt;
    }
  });
}

test('concurrent schedulers can claim an unlocked ImageGeneration only once', async () => {
  let rowLocked = false;
  const filters = [];
  const imageGenerationModel = {
    async findOneAndUpdate(filter, update, options) {
      filters.push(filter);
      await Promise.resolve();
      if (rowLocked) {
        return null;
      }
      rowLocked = update.$set.rowLocked;
      return { _id: filter._id, rowLocked };
    },
  };

  const claims = await Promise.all([
    __testOnly__.claimPendingImageGenerationRequest('shared-request', imageGenerationModel),
    __testOnly__.claimPendingImageGenerationRequest('shared-request', imageGenerationModel),
  ]);

  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(filters.length, 2);
  assert.equal(filters[0]._id, 'shared-request');
  assert.equal(filters[0].rowLocked, false);
  assert.equal(Array.isArray(filters[0].$and), true);
});

test('atomic ImageGeneration claims recheck terminal status and retry backoff', () => {
  const now = new Date('2026-08-02T12:00:00.000Z');
  const filter = __testOnly__.buildPendingImageGenerationEligibilityFilter(now);
  const [operationEligibility, retryEligibility] = filter.$and;
  const [generationEligibility, editEligibility] = operationEligibility.$or;

  assert.deepEqual(generationEligibility, {
    operationType: 'GENERATE',
    generationStatus: { $nin: ['COMPLETED', 'FAILED', 'CANCELLED'] },
    apiGenerationStatus: { $nin: ['COMPLETED', 'FAILED', 'CANCELLED'] },
  });
  assert.deepEqual(editEligibility, {
    operationType: { $in: ['EDIT', 'UPSCALE'] },
    editStatus: { $nin: ['COMPLETED', 'FAILED', 'CANCELLED'] },
    apiEditStatus: { $nin: ['COMPLETED', 'FAILED', 'CANCELLED'] },
  });
  assert.deepEqual(retryEligibility.$or.at(-1), {
    nextAttemptAfter: { $lte: now },
  });
});

test('final GeneratedImage persistence is idempotent per ImageGeneration request', async () => {
  const documents = new Map();
  const optionsSeen = [];
  const generatedImageModel = {
    async findOneAndUpdate(filter, update, options) {
      optionsSeen.push(options);
      await Promise.resolve();
      const key = String(filter._id);
      if (!documents.has(key)) {
        documents.set(key, { _id: key, ...structuredClone(update.$setOnInsert) });
      }
      return documents.get(key);
    },
  };
  const payload = {
    _id: 'image-generation-1',
    apiRequestId: 'samsar-external-image:provider-result-1',
  };

  const results = await Promise.all([
    __testOnly__.persistFinalGeneratedImageForRequest(payload, {
      url: 'first-download.png',
      generationType: 'generate',
    }, { generatedImageModel }),
    __testOnly__.persistFinalGeneratedImageForRequest(payload, {
      url: 'duplicate-download.png',
      generationType: 'generate',
    }, { generatedImageModel }),
  ]);

  assert.equal(documents.size, 1);
  assert.equal(results[0]._id, 'image-generation-1');
  assert.equal(results[1]._id, 'image-generation-1');
  assert.equal(documents.get('image-generation-1').sourceRequestId, 'image-generation-1');
  assert.equal(
    documents.get('image-generation-1').sourceProviderRequestId,
    'samsar-external-image:provider-result-1',
  );
  assert.ok(optionsSeen.every((options) => (
    options.upsert === true &&
    options.new === true &&
    options.setDefaultsOnInsert === true
  )));
});

test('distinct ImageGeneration requests remain distinct GeneratedImage records', async () => {
  const documents = new Map();
  const generatedImageModel = {
    async findOneAndUpdate(filter, update) {
      const key = String(filter._id);
      documents.set(key, { _id: key, ...structuredClone(update.$setOnInsert) });
      return documents.get(key);
    },
  };

  await __testOnly__.persistFinalGeneratedImageForRequest(
    { _id: 'image-generation-a', apiRequestId: 'provider-a' },
    { url: 'a.png', generationType: 'generate' },
    { generatedImageModel },
  );
  await __testOnly__.persistFinalGeneratedImageForRequest(
    { _id: 'image-generation-b', apiRequestId: 'provider-b' },
    { url: 'b.png', generationType: 'generate' },
    { generatedImageModel },
  );

  assert.equal(documents.size, 2);
});

test('GeneratedImage duplicate-key races resolve to the already-persisted final record', async () => {
  const existing = {
    _id: 'image-generation-race',
    url: 'winner.png',
    generationType: 'generate',
  };
  const generatedImageModel = {
    async findOneAndUpdate() {
      const error = new Error('duplicate key');
      error.code = 11000;
      throw error;
    },
    async findById(requestId) {
      assert.equal(requestId, 'image-generation-race');
      return existing;
    },
  };

  const result = await __testOnly__.persistFinalGeneratedImageForRequest(
    { _id: 'image-generation-race', apiRequestId: 'provider-race' },
    { url: 'loser.png', generationType: 'generate' },
    { generatedImageModel },
  );

  assert.equal(result, existing);
});

test('standalone image generation failures advance to the next configured adapter and clear stale request state', () => {
  const previous = {
    CURRENT_ENV: process.env.CURRENT_ENV,
    SAMSAR_DEPLOYMENT_EDITION: process.env.SAMSAR_DEPLOYMENT_EDITION,
    ALIBABA_API_KEY: process.env.ALIBABA_API_KEY,
    FAL_API_KEY: process.env.FAL_API_KEY,
    SAMSAR_API_KEY: process.env.SAMSAR_API_KEY,
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH,
  };

  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.ALIBABA_API_KEY = 'configured';
  process.env.FAL_API_KEY = 'configured';
  delete process.env.SAMSAR_API_KEY;
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = '/tmp/missing-model-adapter-preferences.json';

  try {
    const retryState = __testOnly__.getImageGenerationAdapterRetryState(
      {
        model: 'WAN2.7PRO',
        adapterProvider: 'alibabaCloud',
        apiGenerationStatus: 'PENDING',
        apiRequestId: 'provider-request-1',
        externalProvider: 'alibabaCloud',
      },
      { rotateAdapter: true },
    );

    assert.equal(retryState.provider, 'fal');
    assert.equal(retryState.setFields.adapterProvider, 'fal');
    assert.equal(retryState.setFields.adapterProviderOverride, 'fal');
    assert.deepEqual(retryState.unsetFields, {
      apiRequestId: '',
      apiSubmittedAt: '',
      externalProvider: '',
      submittedAdapter: '',
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});

test('standalone low-score retries stay on one adapter and clear only the completed provider request', () => {
  const previous = {
    CURRENT_ENV: process.env.CURRENT_ENV,
    SAMSAR_DEPLOYMENT_EDITION: process.env.SAMSAR_DEPLOYMENT_EDITION,
    ALIBABA_API_KEY: process.env.ALIBABA_API_KEY,
    FAL_API_KEY: process.env.FAL_API_KEY,
    SAMSAR_API_KEY: process.env.SAMSAR_API_KEY,
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH,
  };

  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.ALIBABA_API_KEY = 'configured';
  process.env.FAL_API_KEY = 'configured';
  delete process.env.SAMSAR_API_KEY;
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = '/tmp/missing-model-adapter-preferences.json';

  try {
    const retryState = __testOnly__.getImageGenerationAdapterRetryState({
      model: 'WAN2.7PRO',
      adapterProvider: 'alibabaCloud',
      adapterProviderOverride: 'alibabaCloud',
      apiGenerationStatus: 'COMPLETED',
      apiRequestId: 'provider-request-1',
      externalProvider: 'alibabaCloud',
    });

    assert.equal(retryState.provider, 'alibabaCloud');
    assert.deepEqual(retryState.setFields, {
      adapterProvider: 'alibabaCloud',
      adapterProviderOverride: 'alibabaCloud',
    });
    assert.deepEqual(retryState.unsetFields, {
      apiRequestId: '',
      apiSubmittedAt: '',
      externalProvider: '',
      submittedAdapter: '',
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});

test('Nano Banana GMI routing preserves exact Pro ratios and bypasses only unsupported Pro ratios', (t) => {
  const environmentKeys = [
    'CURRENT_ENV',
    'SAMSAR_DEPLOYMENT_EDITION',
    'SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED',
    'SAMSAR_GENBLAZE_ENABLED',
    'SAMSAR_GENBLAZE_MODEL_CATALOG_PATH',
    'SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH',
    'FAL_API_KEY',
    'SAMSAR_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS_JSON_B64',
    'GOOGLE_APPLICATION_CREDENTIALS_JSON',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_PROJECT_ID',
    'GCP_PROJECT',
    'GCLOUD_PROJECT',
    'PROJECT_ID',
    'K_SERVICE',
    'GAE_SERVICE',
    'FUNCTION_TARGET',
  ];
  const previousEnvironment = Object.fromEntries(
    environmentKeys.map((key) => [key, process.env[key]]),
  );
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-nano-gmi-routing-'));
  const catalogPath = path.join(temporaryDirectory, 'catalog.json');
  const preferencesPath = path.join(temporaryDirectory, 'missing-preferences.json');

  t.after(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  fs.writeFileSync(catalogPath, JSON.stringify({
    version: 1,
    provider: 'gmicloud',
    models: {
      NANOBANANA2: { image: { modelId: 'gemini-3.1-flash-image' } },
      NANOBANANAPRO: { image: { modelId: 'gemini-3-pro-image' } },
    },
  }));
  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = 'true';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = catalogPath;
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = preferencesPath;
  process.env.FAL_API_KEY = 'configured';
  delete process.env.SAMSAR_API_KEY;
  for (const key of environmentKeys.filter(
    (key) => key.startsWith('GOOGLE_') || key.startsWith('GCLOUD_') ||
      ['GCP_PROJECT', 'PROJECT_ID', 'K_SERVICE', 'GAE_SERVICE', 'FUNCTION_TARGET'].includes(key),
  )) {
    delete process.env[key];
  }

  assert.equal(
    __testOnly__.resolveImageProviderForModel('NANOBANANA2', { aspectRatio: '3:2' }),
    'gmicloud',
  );
  assert.equal(
    __testOnly__.resolveImageProviderForModel('NANOBANANAPRO', { aspectRatio: '4:5' }),
    'gmicloud',
  );
  assert.equal(
    __testOnly__.resolveImageProviderForModel('NANOBANANAPRO', { aspectRatio: '3:2' }),
    'fal',
  );
  assert.equal(
    __testOnly__.resolveImageProviderForModel('NANOBANANAPRO', {
      aspect_ratio: '2:3',
      adapterProviderOverride: 'gmicloud',
    }),
    'fal',
  );
  assert.equal(
    __testOnly__.resolveImageProviderForModel('NANOBANANAPRO', {
      aspectRatio: '3:2',
      adapterProviderOverride: 'gmicloud',
      apiRequestId: 'genblaze-image:already-submitted',
    }),
    'gmicloud',
  );

  const retryState = __testOnly__.getImageGenerationAdapterRetryState(
    {
      model: 'NANOBANANAPRO',
      aspectRatio: '3:2',
      adapterProvider: 'samsar',
    },
    { rotateAdapter: true },
  );
  assert.equal(retryState.provider, 'fal');
});

test('production image retries never enable standalone adapter rotation', () => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';

  try {
    assert.deepEqual(
      __testOnly__.getImageGenerationAdapterRetryState({
        model: 'WAN2.7PRO',
        adapterProvider: 'alibabaCloud',
      }),
      {
        provider: '',
        setFields: {},
        unsetFields: {},
      },
    );
  } finally {
    if (previousEdition === undefined) {
      delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    } else {
      process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
    }
  }
});

test('Qwen Image 3 resolves only to configured Alibaba Cloud with adapter routing enabled', () => {
  const environmentKeys = [
    'CURRENT_ENV',
    'SAMSAR_DEPLOYMENT_EDITION',
    'SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED',
    'ALIBABA_API_KEY',
    'DASHSCOPE_API_KEY',
    'ALIBABA_CLOUD_API_KEY',
    'QWEN_API_KEY',
    'ALIBABA_API_KEY_TYPE',
    'ALIBABA_API_ENDPOINT_TYPE',
    'FAL_API_KEY',
    'SAMSAR_API_KEY',
  ];
  const previous = Object.fromEntries(
    environmentKeys.map((key) => [key, process.env[key]]),
  );

  try {
    process.env.CURRENT_ENV = 'standalone';
    process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
    process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = 'true';
    for (const key of [
      'ALIBABA_API_KEY',
      'DASHSCOPE_API_KEY',
      'ALIBABA_CLOUD_API_KEY',
      'QWEN_API_KEY',
      'ALIBABA_API_KEY_TYPE',
      'ALIBABA_API_ENDPOINT_TYPE',
    ]) {
      delete process.env[key];
    }
    process.env.FAL_API_KEY = 'fal-key';
    process.env.SAMSAR_API_KEY = 'samsar-key';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      '',
    );

    process.env.ALIBABA_API_KEY = 'alibaba-key';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO', {
        adapterProviderOverride: 'fal',
      }),
      'alibabaCloud',
    );

    process.env.ALIBABA_API_KEY_TYPE = 'pay_as_you_go';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'pay_as_you_go';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      'alibabaCloud',
    );

    process.env.ALIBABA_API_KEY_TYPE = 'token_plan';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'token_plan';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      '',
    );

    process.env.ALIBABA_API_KEY_TYPE = 'plan';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'pay_as_you_go';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      '',
    );

    process.env.ALIBABA_API_KEY_TYPE = 'coding_plan';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      '',
    );

    process.env.ALIBABA_API_KEY_TYPE = 'pay_as_you_go';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'token_plan';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO'),
      '',
    );

    process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'pay_as_you_go';
    assert.equal(
      __testOnly__.resolveImageProviderForModel('QWENIMAGE3PRO', {
        submittedAdapter: 'alibabaCloud',
        apiGenerationStatus: 'PENDING',
      }),
      'alibabaCloud',
    );
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('production GPT Image uses OpenAI for new jobs and preserves pending Fal jobs', () => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  try {
    assert.equal(__testOnly__.resolveImageProviderForModel('GPTIMAGE2.5', {
      apiGenerationStatus: 'INIT',
    }), 'openai');
    assert.equal(__testOnly__.resolveImageEditProviderForModel('GPTIMAGE2.5EDIT', {
      apiEditStatus: 'INIT',
    }), 'openai');
    assert.equal(__testOnly__.resolveImageProviderForModel('GPTIMAGE2.5', {
      apiGenerationStatus: 'PENDING',
      apiRequestId: 'existing-fal-request',
      externalProvider: 'fal',
    }), 'fal');
    assert.equal(__testOnly__.resolveImageProviderForModel('GPTIMAGE2.5', {
      apiGenerationStatus: 'PENDING',
      apiRequestId: 'existing-fal-request',
      submittedAdapter: 'fal',
    }), 'fal');
  } finally {
    if (previousEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
  }
});

test('pending production image requests remain pinned to their submitted adapter', () => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';

  try {
    assert.equal(
      __testOnly__.resolveImageProviderForModel('NANOBANANA2', {
        apiGenerationStatus: 'PENDING',
        apiRequestId: 'fal-request-id',
        submittedAdapter: 'fal',
        adapterProvider: 'gmicloud',
        externalProvider: 'gmicloud',
      }),
      'fal',
    );
    assert.equal(
      __testOnly__.resolveImageEditProviderForModel('NANOBANANAPROEDIT', {
        apiEditStatus: 'PENDING',
        apiRequestId: 'fal-edit-request-id',
        submittedAdapter: 'fal',
        externalProvider: 'gmicloud',
      }),
      'fal',
    );
  } finally {
    if (previousEdition === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
  }
});

test('standalone Image List enhancement retries advance edit adapters and clear stale requests', () => {
  const previous = {
    CURRENT_ENV: process.env.CURRENT_ENV,
    SAMSAR_DEPLOYMENT_EDITION: process.env.SAMSAR_DEPLOYMENT_EDITION,
    GOOGLE_APPLICATION_CREDENTIALS_JSON: process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON,
    FAL_API_KEY: process.env.FAL_API_KEY,
    SAMSAR_API_KEY: process.env.SAMSAR_API_KEY,
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH,
  };

  process.env.CURRENT_ENV = 'standalone';
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON = '{"type":"service_account"}';
  process.env.FAL_API_KEY = 'configured';
  process.env.SAMSAR_API_KEY = 'configured';
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = '/tmp/missing-model-adapter-preferences.json';

  try {
    const retryState = __testOnly__.getImageEditAdapterRetryState({
      model: 'NANOBANANAPROEDIT',
      adapterProvider: 'googleCloud',
      apiEditStatus: 'PENDING',
      apiRequestId: 'google-native-nanobanana-edit:request-1',
    });

    assert.equal(retryState.provider, 'fal');
    assert.deepEqual(retryState.setFields, {
      adapterProvider: 'fal',
      adapterProviderOverride: 'fal',
    });
    assert.deepEqual(retryState.unsetFields, {
      apiRequestId: '',
      apiSubmittedAt: '',
      externalProvider: '',
      submittedAdapter: '',
    });
    assert.equal(
      __testOnly__.getImageEditAdapterRetryState({
        model: 'NANOBANANAPROEDIT',
        adapterProvider: 'samsar',
      }).provider,
      '',
    );
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});

test('production Image List enhancement retries never enable standalone edit-adapter rotation', () => {
  const previousEdition = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';

  try {
    assert.deepEqual(
      __testOnly__.getImageEditAdapterRetryState({
        model: 'NANOBANANAPROEDIT',
        adapterProvider: 'googleCloud',
      }),
      {
        provider: '',
        setFields: {},
        unsetFields: {},
      },
    );
  } finally {
    if (previousEdition === undefined) {
      delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    } else {
      process.env.SAMSAR_DEPLOYMENT_EDITION = previousEdition;
    }
  }
});

test('GenBlaze standalone generation persists its local download before publishing a result URL', async () => {
  const uploads = [];
  const resultUrl = await __testOnly__.resolveStandaloneGenerationResultUrl({
    image: 'generation_gmi.png',
    resultUrl: 'https://upstream.gmicloud.example/temporary.png',
    resultUrls: ['https://upstream.gmicloud.example/temporary.png'],
  }, {
    externalProvider: 'gmicloud',
    apiRequestId: 'genblaze-image:sealed-job',
  }, {
    getAssetsRoot: () => '/mounted/assets',
    uploadImage: async (absolutePath, remotePath) => {
      uploads.push({ absolutePath, remotePath });
      return 'https://f000.backblazeb2.com/file/samsar/temp_images/generations/generation_gmi.png';
    },
  });

  assert.equal(
    resultUrl,
    'https://f000.backblazeb2.com/file/samsar/temp_images/generations/generation_gmi.png',
  );
  assert.deepEqual(uploads, [{
    absolutePath: '/mounted/assets/generations/generation_gmi.png',
    remotePath: 'generations/generation_gmi.png',
  }]);
});

test('GenBlaze standalone edit request ids also replace temporary upstream result URLs', async () => {
  let uploadCount = 0;
  const resultUrl = await __testOnly__.resolveStandaloneGenerationResultUrl({
    image: 'generation_edit.png',
    resultUrl: 'https://upstream.gmicloud.example/edit.png',
  }, {
    apiRequestId: 'genblaze-image-edit:sealed-job',
  }, {
    getAssetsRoot: () => '/assets',
    uploadImage: async () => {
      uploadCount += 1;
      return 'https://public.example/persisted-edit.png';
    },
  });

  assert.equal(resultUrl, 'https://public.example/persisted-edit.png');
  assert.equal(uploadCount, 1);
  assert.equal(__testOnly__.isGenBlazeImageCompletion({
    apiRequestId: 'genblaze-image-edit:sealed-job',
  }), true);
});

test('non-GenBlaze adapters preserve their existing upstream result URL contract', async () => {
  let uploadCount = 0;
  const resultUrl = await __testOnly__.resolveStandaloneGenerationResultUrl({
    image: 'generation_native.png',
    resultUrl: 'https://native-provider.example/result.png',
  }, {
    externalProvider: 'fal',
  }, {
    getAssetsRoot: () => '/assets',
    uploadImage: async () => {
      uploadCount += 1;
      return 'https://should-not-be-used.example/result.png';
    },
  });

  assert.equal(resultUrl, 'https://native-provider.example/result.png');
  assert.equal(uploadCount, 0);
});

test('retryable vision failures return to the normal express image retry path', () => {
  assert.equal(__testOnly__.shouldRetryUnhandledGenerationTask({
    operationType: 'GENERATE',
    isBatchGeneration: true,
  }, {
    nonPromptProviderFailure: true,
    preserveExpressImageLayer: true,
  }), true);

  assert.equal(__testOnly__.shouldRetryUnhandledGenerationTask({
    operationType: 'GENERATE',
    isBatchGeneration: true,
  }, new Error('Unexpected coding error')), false);

  assert.equal(__testOnly__.shouldRetryUnhandledGenerationTask({
    operationType: 'GENERATE',
    isBatchGeneration: true,
  }, {
    nonPromptProviderFailure: true,
    preserveExpressImageLayer: true,
    submissionOutcomeUnknown: true,
  }), false);
});

test('persisted ambiguous submission state fails closed even when recovery loses the error flag', () => {
  assert.equal(
    __testOnly__.hasUnsafeImageSubmissionOutcome(
      { image: null, error: 'transport failed' },
      { submissionOutcomeUnknown: true },
    ),
    true,
  );
  assert.equal(
    __testOnly__.hasUnsafeImageSubmissionOutcome(
      { image: null, submissionOutcomeUnknown: true },
      { submissionOutcomeUnknown: false },
    ),
    true,
  );
  assert.equal(
    __testOnly__.hasUnsafeImageSubmissionOutcome(
      { image: null, error: 'definitive rejection' },
      { submissionOutcomeUnknown: false },
    ),
    false,
  );
});

test('timeline reflow shifts only later layers and their connected audio', () => {
  const layers = [
    { _id: 'layer-1', durationOffset: 0, duration: 5 },
    { _id: 'layer-3', durationOffset: 10, duration: 5 },
  ];
  const audioLayers = [
    {
      connectedLayerId: 'layer-3',
      connectedLayerStartTimeOffset: 2,
      startTime: 12,
      endTime: 14,
      duration: 2,
    },
    {
      generationType: 'music',
      startTime: 0,
      endTime: 15,
      duration: 15,
    },
  ];

  const totalDuration = __testOnly__.reflowLayersAndConnectedAudio(layers, audioLayers);

  assert.equal(totalDuration, 10);
  assert.equal(layers[0].durationOffset, 0);
  assert.equal(layers[1].durationOffset, 5);
  assert.equal(audioLayers[0].connectedLayerStartTimeOffset, 2);
  assert.equal(audioLayers[0].startTime, 7);
  assert.equal(audioLayers[0].endTime, 9);
  assert.equal(audioLayers[1].startTime, 0);
  assert.equal(audioLayers[1].endTime, 10);
});

test('score-only prune plan removes the failed layer and its connected audio', () => {
  const plan = __testOnly__.buildExpressLayerPrunePlan({
    isExpressGeneration: true,
    layers: [
      {
        _id: 'layer-1',
        durationOffset: 0,
        duration: 5,
        layerBaseAiImageType: 'scene',
        layerAiVideoType: 'scene',
      },
      {
        _id: 'layer-2',
        durationOffset: 5,
        duration: 5,
        layerBaseAiImageType: 'sound_effect',
        layerAiVideoType: 'sound_effect',
      },
      {
        _id: 'layer-3',
        durationOffset: 10,
        duration: 5,
        layerBaseAiImageType: 'scene',
        layerAiVideoType: 'scene',
      },
    ],
    audioLayers: [
      {
        _id: 'failed-layer-audio',
        connectedLayerId: 'layer-2',
        startTime: 5,
        endTime: 10,
        duration: 5,
      },
      {
        _id: 'later-layer-audio',
        connectedLayerId: 'layer-3',
        startTime: 11,
        endTime: 14,
        duration: 3,
      },
      {
        _id: 'music',
        generationType: 'music',
        startTime: 0,
        endTime: 15,
        duration: 15,
      },
    ],
  }, 'layer-2');

  assert.equal(plan.pruned, true);
  assert.deepEqual(plan.layers.map((layer) => layer._id), ['layer-1', 'layer-3']);
  assert.equal(plan.layers[1].durationOffset, 5);
  assert.equal(plan.layers[1].frameGenerationPending, true);
  assert.deepEqual(
    plan.audioLayers.map((audioLayer) => audioLayer._id),
    ['later-layer-audio', 'music'],
  );
  assert.equal(plan.audioLayers[0].startTime, 6);
  assert.equal(plan.audioLayers[0].endTime, 9);
  assert.equal(plan.audioLayers[1].endTime, 10);
  assert.equal(plan.totalDuration, 10);
});

function buildBranchedPruneSession() {
  const layer = (id, duration) => ({
    _id: id,
    duration,
    layerBaseAiImageType: 'scene',
    layerAiVideoType: 'scene',
  });
  const timelineEntry = (layerId, sceneIndex, duration, durationOffset) => ({
    assetKey: `asset:${layerId}`,
    layerId,
    sceneIndex,
    sequenceIndex: sceneIndex,
    pathSequenceIndex: sceneIndex,
    duration,
    durationOffset,
    startTime: durationOffset,
    endTime: durationOffset + duration,
    frames: [`frame:${layerId}`],
    frameGenerationStatus: 'COMPLETED',
    frameGenerationPending: false,
  });
  const choice = ({ branchPointId, parentNodeId, nodeId, level, divergenceSceneIndex, switchAtSeconds }) => ({
    branchPointId,
    parentNodeId,
    nodeId,
    level,
    divergenceSceneIndex,
    switchAtSeconds,
    pathName: `Choose ${nodeId}`,
    pathDescription: `Continue through ${nodeId}.`,
  });
  const leftRootChoice = () => choice({
    branchPointId: 'branch:root',
    parentNodeId: 'root',
    nodeId: 'root.1',
    level: 1,
    divergenceSceneIndex: 0,
    switchAtSeconds: 4,
  });
  const rightRootChoice = () => choice({
    branchPointId: 'branch:root',
    parentNodeId: 'root',
    nodeId: 'root.2',
    level: 1,
    divergenceSceneIndex: 0,
    switchAtSeconds: 4,
  });
  const nestedChoice = (parentNodeId, nodeId, switchAtSeconds) => choice({
    branchPointId: `branch:${parentNodeId}`,
    parentNodeId,
    nodeId,
    level: 2,
    divergenceSceneIndex: 2,
    switchAtSeconds,
  });
  const makePath = ({ pathId, middleLayerId, branchRootLayerId, leafLayerId, duration }) => {
    const middleDuration = duration === 16 ? 4 : 5;
    const offsets = [0, 4, 4 + middleDuration, 4 + (middleDuration * 2)];
    const selectionTrail = pathId.startsWith('root.1')
      ? [leftRootChoice(), nestedChoice('root.1', pathId, 12)]
      : [rightRootChoice(), nestedChoice('root.2', pathId, 14)];
    return {
      pathId,
      leafNodeId: pathId,
      nodeIds: ['root', pathId.split('.').slice(0, 2).join('.'), pathId],
      duration,
      selectionTrail,
      branchPointId: selectionTrail[1].branchPointId,
      divergenceSceneIndex: 2,
      switchAtSeconds: selectionTrail[1].switchAtSeconds,
      timeline: [
        timelineEntry('shared-root', 0, 4, offsets[0]),
        timelineEntry(middleLayerId, 1, middleDuration, offsets[1]),
        timelineEntry(branchRootLayerId, 2, middleDuration, offsets[2]),
        timelineEntry(leafLayerId, 3, middleDuration, offsets[3]),
      ],
      audioTimeline: [
        {
          audioLayerId: branchRootLayerId === 'failed-branch-root'
            ? 'failed-audio'
            : `audio:${branchRootLayerId}`,
          connectedLayerId: branchRootLayerId,
          sceneIndex: 2,
          duration: middleDuration,
          startTime: offsets[2],
          endTime: offsets[2] + middleDuration,
        },
        {
          audioLayerId: `audio:${leafLayerId}`,
          connectedLayerId: leafLayerId,
          sceneIndex: 3,
          duration: middleDuration,
          startTime: offsets[3],
          endTime: offsets[3] + middleDuration,
        },
        {
          audioLayerId: 'music',
          duration,
          startTime: 0,
          endTime: duration,
        },
      ],
    };
  };
  const branchPoints = [
    {
      branchPointId: 'branch:root',
      parentNodeId: 'root',
      level: 1,
      divergenceSceneIndex: 0,
      divergencePaths: [
        { childNodeId: 'root.1', path_name: 'Left' },
        { childNodeId: 'root.2', path_name: 'Right' },
      ],
    },
    {
      branchPointId: 'branch:root.1',
      parentNodeId: 'root.1',
      level: 2,
      divergenceSceneIndex: 2,
      divergencePaths: [
        { childNodeId: 'root.1.1', path_name: 'Left one' },
        { childNodeId: 'root.1.2', path_name: 'Left two' },
      ],
    },
    {
      branchPointId: 'branch:root.2',
      parentNodeId: 'root.2',
      level: 2,
      divergenceSceneIndex: 2,
      divergencePaths: [
        { childNodeId: 'root.2.1', path_name: 'Right one' },
        { childNodeId: 'root.2.2', path_name: 'Right two' },
      ],
    },
  ];
  const branchRenderPaths = [
    makePath({
      pathId: 'root.1.1',
      middleLayerId: 'left-middle',
      branchRootLayerId: 'failed-branch-root',
      leafLayerId: 'left-leaf-one',
      duration: 16,
    }),
    makePath({
      pathId: 'root.1.2',
      middleLayerId: 'left-middle',
      branchRootLayerId: 'failed-branch-root',
      leafLayerId: 'left-leaf-two',
      duration: 16,
    }),
    makePath({
      pathId: 'root.2.1',
      middleLayerId: 'right-middle',
      branchRootLayerId: 'right-branch-root',
      leafLayerId: 'right-leaf-one',
      duration: 19,
    }),
    makePath({
      pathId: 'root.2.2',
      middleLayerId: 'right-middle',
      branchRootLayerId: 'right-branch-root',
      leafLayerId: 'right-leaf-two',
      duration: 19,
    }),
  ];
  const choicePoints = branchPoints.map((branchPoint) => ({
    branchPointId: branchPoint.branchPointId,
    parentNodeId: branchPoint.parentNodeId,
    level: branchPoint.level,
    divergenceSceneIndex: branchPoint.divergenceSceneIndex,
    switchAtSeconds: branchPoint.parentNodeId === 'root'
      ? 4
      : (branchPoint.parentNodeId === 'root.1' ? 12 : 14),
    options: branchPoint.divergencePaths.map((option, optionIndex) => ({
      childNodeId: option.childNodeId,
      branchOrdinal: optionIndex + 1,
      branchingHint: option.path_name,
      leafPathIds: branchRenderPaths
        .filter((path) => path.nodeIds.includes(option.childNodeId))
        .map((path) => path.pathId),
    })),
  }));

  return {
    isExpressGeneration: true,
    narrativeType: 'branched',
    defaultBranchPathId: 'root.1.1',
    layers: [
      layer('shared-root', 4),
      layer('left-middle', 4),
      layer('failed-branch-root', 4),
      layer('left-leaf-one', 4),
      layer('left-leaf-two', 4),
      layer('right-middle', 5),
      layer('right-branch-root', 5),
      layer('right-leaf-one', 5),
      layer('right-leaf-two', 5),
    ],
    audioLayers: [
      { _id: 'failed-audio', connectedLayerId: 'failed-branch-root', generationType: 'speech', duration: 4 },
      { _id: 'audio:left-leaf-one', connectedLayerId: 'left-leaf-one', generationType: 'speech', duration: 4 },
      { _id: 'audio:left-leaf-two', connectedLayerId: 'left-leaf-two', generationType: 'speech', duration: 4 },
      { _id: 'audio:right-branch-root', connectedLayerId: 'right-branch-root', generationType: 'speech', duration: 5 },
      { _id: 'audio:right-leaf-one', connectedLayerId: 'right-leaf-one', generationType: 'speech', duration: 5 },
      { _id: 'audio:right-leaf-two', connectedLayerId: 'right-leaf-two', generationType: 'speech', duration: 5 },
      { _id: 'music', generationType: 'music', duration: 19 },
    ],
    branchRenderPaths,
    branchingMeta: {
      rootNodeId: 'root',
      branchSceneIndices: [0, 2],
      branchPoints,
      leafNodeIds: branchRenderPaths.map((path) => path.pathId),
      nodeCount: 7,
    },
    branchingTimeline: {
      schemaVersion: 'branching_timeline.v1',
      timing: { origin: 'media', unit: 'seconds' },
      rootNodeId: 'root',
      defaultPathId: 'root.1.1',
      choicePoints,
    },
  };
}

test('branched prune moves a failed branch root to the previous scene without losing children', () => {
  const session = buildBranchedPruneSession();
  const sourceNodeIds = session.branchRenderPaths.map((path) => [...path.nodeIds]);
  const sourceLeftOptions = structuredClone(
    session.branchingTimeline.choicePoints[1].options,
  );
  const sourceRightPaths = structuredClone(session.branchRenderPaths.slice(2));

  const plan = __testOnly__.buildExpressLayerPrunePlan(
    session,
    'failed-branch-root',
  );

  assert.equal(plan.pruned, true);
  assert.equal(plan.branched, true);
  assert.equal(plan.branchRenderPaths.length, 4);
  assert.deepEqual(
    plan.branchRenderPaths.map((path) => path.nodeIds),
    sourceNodeIds,
    'narrative branch ancestry must remain intact',
  );
  assert.deepEqual(
    plan.branchRenderPaths.slice(2),
    sourceRightPaths,
    'sibling branch paths must not be retimed or rewritten',
  );
  assert.deepEqual(
    plan.layers.map((candidate) => candidate._id),
    session.layers.map((candidate) => candidate._id)
      .filter((candidateId) => candidateId !== 'failed-branch-root'),
  );
  assert.equal(plan.audioLayers.some((audio) => audio._id === 'failed-audio'), false);

  for (const path of plan.branchRenderPaths.slice(0, 2)) {
    assert.deepEqual(
      path.timeline.map((entry) => entry.layerId),
      ['shared-root', 'left-middle', path.pathId.endsWith('.1') ? 'left-leaf-one' : 'left-leaf-two'],
    );
    assert.deepEqual(path.timeline.map((entry) => entry.sceneIndex), [0, 1, 2]);
    assert.deepEqual(path.timeline.map((entry) => entry.sequenceIndex), [0, 1, 2]);
    assert.equal(path.duration, 12);
    assert.equal(path.selectionTrail[1].divergenceSceneIndex, 1);
    assert.equal(path.selectionTrail[1].switchAtSeconds, 8);
    assert.equal(path.timeline[2].durationOffset, 8);
    assert.equal(path.timeline[2].frameGenerationPending, true);
    assert.equal(path.timeline[2].frames.length, 0);
    assert.equal(path.audioTimeline.some((audio) => audio.audioLayerId === 'failed-audio'), false);
    assert.equal(path.audioTimeline.find((audio) => audio.audioLayerId === 'music').endTime, 12);
  }

  const leftBranchPoint = plan.branchingMeta.branchPoints.find(
    (branchPoint) => branchPoint.parentNodeId === 'root.1',
  );
  const rightBranchPoint = plan.branchingMeta.branchPoints.find(
    (branchPoint) => branchPoint.parentNodeId === 'root.2',
  );
  assert.equal(leftBranchPoint.divergenceSceneIndex, 1);
  assert.equal(rightBranchPoint.divergenceSceneIndex, 2);
  assert.deepEqual(plan.branchingMeta.branchSceneIndices, [0, null]);
  assert.deepEqual(leftBranchPoint.divergencePaths, session.branchingMeta.branchPoints[1].divergencePaths);

  const leftChoicePoint = plan.branchingTimeline.choicePoints.find(
    (choicePoint) => choicePoint.parentNodeId === 'root.1',
  );
  assert.equal(leftChoicePoint.divergenceSceneIndex, 1);
  assert.equal(leftChoicePoint.switchAtSeconds, 8);
  assert.deepEqual(leftChoicePoint.options, sourceLeftOptions);
  assert.equal(plan.totalDuration, 19, 'the longest unaffected sibling path remains authoritative');
});

test('branched prune reflows only the failed node path and its descendant leaves', () => {
  const session = buildBranchedPruneSession();
  const sourceRightPaths = structuredClone(session.branchRenderPaths.slice(2));
  const sourceRootOptions = structuredClone(
    session.branchingTimeline.choicePoints[0].options,
  );

  const plan = __testOnly__.buildExpressLayerPrunePlan(session, 'left-middle');

  assert.equal(plan.pruned, true);
  assert.deepEqual(plan.branchRenderPaths.slice(2), sourceRightPaths);
  assert.deepEqual(
    plan.branchRenderPaths.slice(0, 2).map((path) => path.timeline.map((entry) => entry.layerId)),
    [
      ['shared-root', 'failed-branch-root', 'left-leaf-one'],
      ['shared-root', 'failed-branch-root', 'left-leaf-two'],
    ],
  );
  assert.equal(plan.branchRenderPaths[0].selectionTrail[0].switchAtSeconds, 4);
  assert.equal(plan.branchRenderPaths[0].selectionTrail[1].divergenceSceneIndex, 1);
  assert.equal(plan.branchRenderPaths[0].selectionTrail[1].switchAtSeconds, 8);
  assert.equal(plan.branchRenderPaths[0].timeline[1].durationOffset, 4);
  assert.equal(plan.branchRenderPaths[0].timeline[2].durationOffset, 8);
  assert.deepEqual(plan.branchingTimeline.choicePoints[0].options, sourceRootOptions);
  assert.equal(plan.branchRenderPaths.every((path) => path.timeline.length === 3 || path.timeline.length === 4), true);
});

test('branched prune accepts hydrated mongoose session subdocuments without losing layer fields', () => {
  const fixture = buildBranchedPruneSession();
  const layerIdByName = new Map(fixture.layers.map((layer) => [
    layer._id,
    new Types.ObjectId(),
  ]));
  fixture.layers.forEach((layer) => {
    layer._id = layerIdByName.get(layer._id);
  });
  fixture.audioLayers.forEach((audioLayer) => {
    audioLayer._id = new Types.ObjectId();
    if (audioLayer.connectedLayerId) {
      audioLayer.connectedLayerId = layerIdByName.get(audioLayer.connectedLayerId).toString();
    }
  });
  fixture.branchRenderPaths.forEach((path) => {
    path.timeline.forEach((entry) => {
      entry.layerId = layerIdByName.get(entry.layerId).toString();
    });
    path.audioTimeline.forEach((entry) => {
      if (entry.connectedLayerId) {
        entry.connectedLayerId = layerIdByName.get(entry.connectedLayerId).toString();
      }
    });
  });
  const sessionDocument = new VideoSession(fixture);
  const failedLayerId = layerIdByName.get('failed-branch-root').toString();

  const plan = __testOnly__.buildExpressLayerPrunePlan(
    sessionDocument,
    failedLayerId,
  );

  assert.equal(plan.pruned, true);
  assert.equal(plan.layers.some((layer) => layer._id.toString() === failedLayerId), false);
  const followingLayerId = layerIdByName.get('left-leaf-one').toString();
  const followingLayer = plan.layers.find(
    (layer) => layer._id.toString() === followingLayerId,
  );
  assert.equal(followingLayer.duration, 4);
  assert.equal(followingLayer.layerBaseAiImageType, 'scene');
  assert.equal(followingLayer.frameGenerationPending, true);
});

test('branched prune preserves every branch when the first scene is the choice anchor', () => {
  const session = buildBranchedPruneSession();
  const sourceOptions = session.branchingTimeline.choicePoints.map(
    (choicePoint) => structuredClone(choicePoint.options),
  );

  const plan = __testOnly__.buildExpressLayerPrunePlan(session, 'shared-root');

  assert.equal(plan.pruned, true);
  assert.equal(plan.branchRenderPaths.length, 4);
  assert.equal(plan.branchRenderPaths.every((path) => path.timeline.length === 3), true);
  for (const path of plan.branchRenderPaths) {
    assert.equal(path.selectionTrail[0].divergenceSceneIndex, null);
    assert.equal(path.selectionTrail[0].switchAtSeconds, 0);
  }
  assert.equal(plan.branchingMeta.branchPoints[0].divergenceSceneIndex, null);
  assert.equal(plan.branchingTimeline.choicePoints[0].switchAtSeconds, 0);
  assert.deepEqual(
    plan.branchingTimeline.choicePoints.map((choicePoint) => choicePoint.options),
    sourceOptions,
  );
});

test('only production with the private module installed can claim T2MV frames and recover terminal outcomes', () => {
  const now = new Date();
  const community = __testOnly__.buildPendingImageGenerationEligibilityFilter(now, false);
  assert.deepEqual(community.pipelineType, { $ne: 'T2MV' });
  const production = __testOnly__.buildPendingImageGenerationEligibilityFilter(now, true);
  assert.deepEqual(production.$or[1], { pipelineType: 'T2MV', operationType: 'GENERATE', musicVideoPublishedAt: null });
  assert.ok(production.$and[0].$or.some(item => item.pipelineType === 'T2MV' && item.imageDeliveryPending));
});
