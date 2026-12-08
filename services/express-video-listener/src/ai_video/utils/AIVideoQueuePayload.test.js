import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildRetryableImageToVideoQueuePayload,
  getInitialVideoAdapter,
} from './AIVideoQueuePayload.js';
import { VIDEO_MODEL_PRICES } from '../../consts/ModelPrices.js';
import AIVideoLayerGeneration from '../../schema/AIVideoLayerGeneration.js';

const retryContext = {
  startImageDescription: '  The selected frame description.  ',
  initialStartImageSources: [
    'generations/selected.png',
    'generations/selected.png',
  ],
  fallbackStartImages: [{
    src: 'generations/fallback.png',
    description: '  The fallback frame description.  ',
    score: null,
    rank: 0,
  }],
  promptSeedContext: {
    sceneAction: 'A presenter points at a chart.',
    cameraTransition: 'Slow pan right.',
  },
  userInferenceModel: 'QWEN3.8',
  selectedInferenceModelAuthorization: 'native',
};

const retryableImageToVideoModels = [
  'CUSTOM_IMAGE_TO_VIDEO',
  'HAILUO',
  'KLINGIMGTOVID3PRO',
  'LUMA',
  'PIKA2.2I2V',
  'PIXVERSEI2V',
  'RUNWAYML',
  'SEEDANCEI2V',
  'SEEDANCE2.0I2V',
  'SEEDANCE2.5I2V',
  'SKYREELSI2V',
  'SORA2',
  'VEOI2V',
  'VIDUI2V',
  'WANI2V',
  'COSMOS3SUPERI2V',
  'VEO3.1I2V',
  'HAPPYHORSEI2V',
];

test('F2P: queued image-to-video retries preserve the immutable scene context including scene zero', () => {
  const sourceSceneRef = {
    version: 1, sourceSessionId: 'original-session', sceneIndex: 0,
    scene: { visual: 'A watchman at the gate.' }, sounds: [], themeJson: { setting: 'Coastal gate' },
  };
  const payload = buildRetryableImageToVideoQueuePayload({
    model: 'HAPPYHORSEI2V', videoSessionId: 'copy-session', layerId: 'layer-1',
    sourceSceneIndex: 0, sourceSceneRef,
    prompt: 'Animate the watchman.', duration: 10, useStartFrame: true,
  }, { startImage: 'https://static.example/frame.png' });
  assert.equal(payload.sourceSceneIndex, 0);
  assert.deepEqual(payload.sourceSceneRef, sourceSceneRef);
  assert.notEqual(payload.sourceSceneRef, sourceSceneRef);
  assert.equal(payload.startImage, 'https://static.example/frame.png');
  assert.equal(payload.duration, 10);
  assert.equal(payload.retryOnFail, true);
  const persisted = new AIVideoLayerGeneration(payload).toObject();
  assert.equal(persisted.sourceSceneIndex, 0);
  assert.deepEqual(persisted.sourceSceneRef, sourceSceneRef);
});

test('unsent pipeline video requests retain their queue record while capacity is full', () => {
  const payload = buildRetryableImageToVideoQueuePayload({
    videoSessionId: 'session-1', layerId: 'layer-1', model: 'SEEDANCE2.0I2V',
    videoBillingPolicy: 'pipeline',
  });
  assert.equal(payload.expireAt, null);
  assert.equal(new AIVideoLayerGeneration({ status: 'INIT' }).expireAt, null);
  assert.equal(AIVideoLayerGeneration.schema.path('expireAt').options.expires, 3600);
});

for (const model of retryableImageToVideoModels) {
  test(`${model} queue payload serializes fallback retry context`, () => {
    const queuePayload = buildRetryableImageToVideoQueuePayload({
      videoSessionId: 'session-1',
      layerId: 'layer-1',
      prompt: 'Animate this frame.',
      model,
      useStartFrame: true,
      useEndFrame: false,
      ...retryContext,
    }, {
      startImage: 'https://static.example.com/selected.png',
    });

    assert.equal(queuePayload.model, model);
    assert.equal(queuePayload.retryOnFail, true);
    assert.equal(queuePayload.startImageDescription, 'The selected frame description.');
    assert.deepEqual(queuePayload.initialStartImageSources, ['generations/selected.png']);
    assert.deepEqual(queuePayload.fallbackStartImages, [{
      src: 'generations/fallback.png',
      description: 'The fallback frame description.',
      score: null,
      rank: 0,
    }]);
    assert.deepEqual(queuePayload.promptSeedContext, retryContext.promptSeedContext);
    assert.equal(queuePayload.userInferenceModel, 'QWEN3.8');
    assert.equal(queuePayload.selectedInferenceModelAuthorization, 'native');
  });
}

test('Seedance 2.0 keeps standalone provider billing with production rate metadata', () => {
  const pricing = VIDEO_MODEL_PRICES.find((model) => model.key === 'SEEDANCE2.0I2V');
  assert.equal(pricing?.providerBilled, true);
  assert.equal(pricing?.isPerSecondPricing, true);
  assert.deepEqual(pricing?.prices, [
    { aspectRatio: '16:9', price: 150 },
    { aspectRatio: '9:16', price: 150 },
  ]);
  assert.equal(pricing?.pricingDistribution?.total, 40);
});

test('Seedance 2.5 carries production pricing and supported duration units', () => {
  const pricing = VIDEO_MODEL_PRICES.find((model) => model.key === 'SEEDANCE2.5I2V');
  assert.equal(pricing?.providerBilled, true);
  assert.equal(pricing?.isPerSecondPricing, true);
  assert.deepEqual(pricing?.prices, [
    { aspectRatio: '16:9', price: 50 },
    { aspectRatio: '9:16', price: 50 },
  ]);
  assert.deepEqual(pricing?.units, [5, 10, 15]);
  assert.equal(pricing?.pricingDistribution?.total, 50);
});

test('production Seedance 2.0 queue requests are born pinned to GMICloud', () => {
  assert.equal(getInitialVideoAdapter('SEEDANCE2.0I2V', {
    CURRENT_ENV: 'production',
    SAMSAR_DEPLOYMENT_EDITION: 'production',
  }), 'gmicloud');
  assert.equal(getInitialVideoAdapter('SEEDANCE2.0I2V', {
    CURRENT_ENV: 'docker',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
  }), '');
  assert.equal(getInitialVideoAdapter('SEEDANCEI2V', {
    CURRENT_ENV: 'production',
  }), '');
});

test('production Seedance 2.5 external queues are born pinned to GMICloud', () => {
  assert.equal(getInitialVideoAdapter('SEEDANCE2.5I2V', {
    CURRENT_ENV: 'production',
    SAMSAR_DEPLOYMENT_EDITION: 'production',
  }), 'gmicloud');
  assert.equal(getInitialVideoAdapter('SEEDANCE2.5I2V', {
    CURRENT_ENV: 'docker',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
  }), '');

  const queuePayload = buildRetryableImageToVideoQueuePayload({
    model: 'SEEDANCE2.5I2V',
    videoSessionId: 'session-25',
    layerId: 'layer-25',
    prompt: 'Animate this frame.',
    duration: 15,
  }, {}, {
    CURRENT_ENV: 'production',
    SAMSAR_DEPLOYMENT_EDITION: 'production',
  });
  assert.equal(queuePayload.dockerVideoProvider, 'gmicloud');
});

test('queue payload preserves model-specific image and generation overrides', () => {
  const queuePayload = buildRetryableImageToVideoQueuePayload({
    videoSessionId: 'session-1',
    layerId: 'layer-1',
    prompt: 'Animate this frame.',
    model: 'MODEL_WITH_SPECIAL_OPTIONS',
    useStartFrame: true,
    useEndFrame: true,
    combineLayers: true,
    duration: 9,
    ...retryContext,
  }, {
    startImage: 'https://static.example.com/start.png',
    endImage: 'https://static.example.com/end.png',
    useEndFrame: false,
    combineLayers: false,
    duration: 5,
    animationType: 'small',
    generationType: 'sound_effect',
    layerAiVideoType: 'sound_effect',
    generateAudio: true,
    isAudioVideoGeneration: true,
    isAudioVideoLayer: true,
    audioPrompt: 'Quiet footsteps on wood.',
  });

  assert.equal(queuePayload.startImage, 'https://static.example.com/start.png');
  assert.equal(queuePayload.endImage, 'https://static.example.com/end.png');
  assert.equal(queuePayload.useEndFrame, false);
  assert.equal(queuePayload.combineLayers, false);
  assert.equal(queuePayload.duration, 5);
  assert.equal(queuePayload.animationType, 'small');
  assert.equal(queuePayload.generationType, 'sound_effect');
  assert.equal(queuePayload.layerAiVideoType, 'sound_effect');
  assert.equal(queuePayload.generateAudio, true);
  assert.equal(queuePayload.isAudioVideoGeneration, true);
  assert.equal(queuePayload.isAudioVideoLayer, true);
  assert.equal(queuePayload.audioPrompt, 'Quiet footsteps on wood.');
});

test('queue payload preserves the original model for standalone provider routing', () => {
  const queuePayload = buildRetryableImageToVideoQueuePayload({
    videoSessionId: 'session-1',
    layerId: 'layer-1',
    prompt: 'Animate this frame.',
    model: 'SAMSAR_EXTERNAL_VIDEO',
    originalVideoModel: 'SEEDANCE2.0I2V',
    useStartFrame: true,
    useEndFrame: false,
  });

  assert.equal(queuePayload.model, 'SAMSAR_EXTERNAL_VIDEO');
  assert.equal(queuePayload.originalVideoModel, 'SEEDANCE2.0I2V');
});

test('HappyWan seeds the production queue with Alibaba and leaves sandbox adapter selection to the worker', () => {
  const payload = { model: 'HAPPYWANI2V', duration: 9 };
  const hosted = buildRetryableImageToVideoQueuePayload(payload, {}, { SAMSAR_DEPLOYMENT_EDITION: 'production' });
  assert.equal(hosted.model, payload.model);
  assert.equal(hosted.duration, 9);
  assert.equal(hosted.dockerVideoProvider, 'alibabaCloud');
  const standalone = buildRetryableImageToVideoQueuePayload(payload, {}, { SAMSAR_DEPLOYMENT_EDITION: 'standalone' });
  assert.equal(standalone.dockerVideoProvider, undefined);
});
