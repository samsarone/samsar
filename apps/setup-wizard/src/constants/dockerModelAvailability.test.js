import assert from 'node:assert/strict';
import test from 'node:test';

test('Lyria availability chooses Gemini 3.5, then Fal 3.5, then Vertex 3', () => {
  const vertex = { googleCloud: { ok: true } };
  assert.equal(buildDockerAvailableModelsFromProviderResults(vertex).modelProviders.LYRIA3, 'googleCloud');
  assert.equal(buildDockerAvailableModelsFromProviderResults({ ...vertex, fal: { ok: true } }).modelProviders.LYRIA3, 'fal');
  assert.equal(buildDockerAvailableModelsFromProviderResults({
    googleCloud: { ok: true, lyriaGeminiConfigured: true }, fal: { ok: true },
  }).modelProviders.LYRIA3, 'googleCloud');
  const musicOnly = buildDockerAvailableModelsFromProviderResults({
    googleCloud: { ok: true, musicOnly: true, lyriaGeminiConfigured: true },
  });
  assert.deepEqual(musicOnly.models, ['LYRIA3']);
});

import {
  getCanonicalDockerModelKey,
  getDockerModelProviderPriority,
  DOCKER_PROVIDER,
  buildDockerAvailableModelsFromEnabledProviders,
  buildDockerAvailableModelsFromProviderResults,
  buildExpressPipelineAvailability,
  getDockerModelDisplayName,
  orderDockerProviderKeys,
  resolveDockerModelProvider,
} from './dockerModelAvailability.js';

const INFERENCE_MODEL_KEYS = Object.freeze([
  'gpt-6.2-astra',
  'gpt-6.1-sol',
  'claude-opus-5.5',
  'claude-fable-5.2',
  'gemini-4-carbon',
  'KIMIK3',
  'QWEN3.8',
]);

function getAvailableInferenceModels(available) {
  return available.models.filter((model) => INFERENCE_MODEL_KEYS.includes(model));
}

test('GMICloud is displayed before the Samsar adapter', () => {
  assert.deepEqual(
    orderDockerProviderKeys([DOCKER_PROVIDER.SAMSAR, DOCKER_PROVIDER.GMI_CLOUD]),
    [DOCKER_PROVIDER.GMI_CLOUD, DOCKER_PROVIDER.SAMSAR],
  );
});

test('Alibaba Cloud alone exposes Qwen text and image, Wan2.7 Pro, and native Happy Horse video', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.ALIBABA_CLOUD,
  ]);

  assert.deepEqual(available.providers, [DOCKER_PROVIDER.ALIBABA_CLOUD]);
  assert.deepEqual(getAvailableInferenceModels(available), ['QWEN3.8']);
  assert.equal(available.models.includes('QWENIMAGE3PRO'), true);
  assert.equal(available.models.includes('WAN2.7PRO'), true);
  assert.equal(available.models.includes('HAPPYHORSEI2V'), true);
  assert.deepEqual(available.actions, ['assistant', 'chat', 'image', 'video']);
  assert.equal(available.modelProviders['QWEN3.8'], DOCKER_PROVIDER.ALIBABA_CLOUD);
  assert.equal(available.modelProviders.QWENIMAGE3PRO, DOCKER_PROVIDER.ALIBABA_CLOUD);
  assert.equal(available.modelProviders['WAN2.7PRO'], DOCKER_PROVIDER.ALIBABA_CLOUD);
  assert.equal(available.modelProviders.HAPPYHORSEI2V, DOCKER_PROVIDER.ALIBABA_CLOUD);
  assert.equal(
    getDockerModelDisplayName('QWEN3.8', DOCKER_PROVIDER.ALIBABA_CLOUD),
    'Qwen 3.8 Max',
  );
  assert.equal(
    getDockerModelDisplayName('QWENIMAGE3PRO', DOCKER_PROVIDER.ALIBABA_CLOUD),
    'Qwen Image 3.0 Pro',
  );
});

test('Qwen Image 3.0 Pro supports standard Alibaba PAYG credentials', () => {
  const credentialTypes = [
    { keyType: 'pay_as_you_go', endpointType: 'pay_as_you_go' },
    { keyType: '', endpointType: '' },
  ];

  for (const metadata of credentialTypes) {
    const available = buildDockerAvailableModelsFromEnabledProviders(
      [DOCKER_PROVIDER.ALIBABA_CLOUD],
      {
        providerKeyTypes: { [DOCKER_PROVIDER.ALIBABA_CLOUD]: metadata.keyType },
        providerEndpointTypes: { [DOCKER_PROVIDER.ALIBABA_CLOUD]: metadata.endpointType },
      },
    );
    assert.equal(available.models.includes('QWENIMAGE3PRO'), true, JSON.stringify(metadata));
  }
});

test('Qwen Image 3.0 Pro is not advertised for Alibaba subscription-plan credentials', () => {
  for (const metadata of [
    { keyType: 'token_plan', endpointType: 'token_plan' },
    { keyType: 'plan', endpointType: 'pay_as_you_go' },
    { keyType: 'coding_plan', endpointType: 'coding_plan' },
  ]) {
    const available = buildDockerAvailableModelsFromProviderResults({
      alibabaCloud: { ok: true, ...metadata },
    });

    assert.equal(available.models.includes('QWENIMAGE3PRO'), false, JSON.stringify(metadata));
    assert.equal(available.models.includes('QWEN3.8'), true, JSON.stringify(metadata));
  }
});

test('Samsar exposes every supported inference model, including Kimi K3', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.SAMSAR,
  ]);

  assert.deepEqual(
    getAvailableInferenceModels(available),
    ['KIMIK3', 'QWEN3.8', 'claude-fable-5.2', 'claude-opus-5.5', 'gemini-4-carbon', 'gpt-6.1-sol', 'gpt-6.2-astra'],
  );
  for (const model of INFERENCE_MODEL_KEYS) {
    assert.equal(available.modelProviders[model], DOCKER_PROVIDER.SAMSAR);
  }
});

test('OpenRouter alone exposes GPT, Claude, Gemini, and Qwen inference', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.OPENROUTER,
  ]);
  assert.deepEqual(
    getAvailableInferenceModels(available),
    ['QWEN3.8', 'claude-fable-5.2', 'claude-opus-5.5', 'gemini-4-carbon', 'gpt-6.1-sol', 'gpt-6.2-astra'],
  );
  assert.deepEqual(available.actions, ['assistant', 'chat']);
  for (const model of ['gpt-6.2-astra', 'claude-opus-5.5', 'gemini-4-carbon', 'QWEN3.8']) {
    assert.equal(available.modelProviders[model], DOCKER_PROVIDER.OPENROUTER);
  }
  assert.equal(available.modelProviders.KIMIK3, undefined);
  assert.equal(
    getDockerModelDisplayName('QWEN3.8', DOCKER_PROVIDER.OPENROUTER),
    'Qwen 3.8 Max',
  );
});

test('Anthropic credentials alone enable Claude inference and assistant', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.ANTHROPIC]);
  assert.deepEqual(getAvailableInferenceModels(available), ['claude-fable-5.2', 'claude-opus-5.5']);
  assert.deepEqual(available.actions, ['assistant', 'chat']);
  assert.equal(available.modelProviders['claude-opus-5.5'], DOCKER_PROVIDER.ANTHROPIC);
  assert.equal(getDockerModelDisplayName('claude-opus-5.5', DOCKER_PROVIDER.ANTHROPIC),
    'Claude Opus 5.5');
});

test('GMICloud exposes only credential-scoped compatible mappings', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      'gpt-6.2-astra': {
        text: { modelId: 'openai/gpt-6.2-astra', operation: 'chat.completions' },
        vision: { modelId: 'openai/gpt-6.2-astra', operation: 'chat.completions' },
      },
      'QWEN3.8': {
        text: { modelId: 'Qwen/Qwen3.8-Max' },
        vision: { modelId: 'Qwen/Qwen3.8-Max' },
      },
      'VEO3.1': { video: { modelId: 'veo-3.1-generate-001' } },
    },
  });

  assert.deepEqual(available.providers, [DOCKER_PROVIDER.GMI_CLOUD]);
  assert.deepEqual(available.models, ['QWEN3.8', 'VEO3.1', 'gpt-6.2-astra']);
  assert.deepEqual(available.actions, ['assistant', 'chat', 'video']);
  assert.equal(available.modelProviders['QWEN3.8'], DOCKER_PROVIDER.GMI_CLOUD);
  assert.equal(available.modelProviders['gemini-4-carbon'], undefined);
  assert.equal(available.modelProviderPriority['gemini-4-carbon'], undefined);
  assert.equal(
    getDockerModelDisplayName('QWEN3.8', DOCKER_PROVIDER.GMI_CLOUD),
    'Qwen 3.8 Max',
  );
});

test('GMICloud inference is not advertised until both text and vision routes are verified', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      'gpt-6.2-astra': { text: { modelId: 'openai/gpt-6.2-astra', operation: 'chat.completions' } },
      'gemini-4-carbon': { vision: { modelId: 'google/gemini-4-carbon' } },
      'QWEN3.8': { text: { modelId: 'Qwen/Qwen3.8-Max' } },
    },
  });

  assert.deepEqual(available.models, []);
  assert.deepEqual(available.actions, []);
});

test('GMICloud exposes each credential-scoped exact compatible video model', () => {
  const videoMappings = {
    'VEO3.1FLIV': { video: { modelId: 'veo-3.1-generate-001' } },
    'SEEDANCE2.0I2V': {
      video: { modelId: 'seedance-2-0-260128', operation: 'video.generate' },
    },
    'SEEDANCE2.5I2V': {
      video: { modelId: 'seedance-2-5-260628', operation: 'video.generate' },
    },
    KLINGIMGTOVID3PRO: { video: { modelId: 'kling-v3-image-to-video' } },
    KLINGIMGTOVIDTURBO: { video: { modelId: 'kling-3.0-turbo-i2v' } },
    KLINGIMGTOVIDPRO: { video: { modelId: 'Kling-Image2Video-V1.6-Pro' } },
    'KLINGIMGTOVID2.1MASTER': { video: { modelId: 'Kling-Image2Video-V2.1-Master' } },
    'KLINGIMGTOVID2.1PRO': { video: { modelId: 'Kling-Image2Video-V2.1-Pro' } },
    'KLINGIMGTOVID2.1STANDARD': { video: { modelId: 'Kling-Image2Video-V2.1-Standard' } },
    HAILUOPRO: { video: { modelId: 'Minimax-Hailuo-02' } },
  };
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
  ], { gmiCloudModelMappings: videoMappings });

  for (const model of Object.keys(videoMappings)) {
    assert.equal(available.models.includes(model), true, model);
    assert.equal(available.modelProviders[model], DOCKER_PROVIDER.GMI_CLOUD, model);
    assert.equal(
      available.modelProviderPriority[model].indexOf(DOCKER_PROVIDER.GMI_CLOUD) <
        available.modelProviderPriority[model].indexOf(DOCKER_PROVIDER.FAL),
      true,
      model,
    );
  }
  assert.equal(available.models.includes('SEEDANCE2.0T2V'), false);
  assert.equal(available.models.includes('KLINGTXTTOVID3PRO'), false);
});

test('Seedance 2.0 I2V uses FAL without GMICloud and prefers an exact GMICloud route', () => {
  const falOnly = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.FAL,
  ]);
  assert.equal(falOnly.models.includes('SEEDANCE2.0I2V'), true);
  assert.equal(falOnly.modelProviders['SEEDANCE2.0I2V'], DOCKER_PROVIDER.FAL);
  assert.deepEqual(falOnly.modelProviderPriority['SEEDANCE2.0I2V'], [
    DOCKER_PROVIDER.FAL,
  ]);

  const both = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.FAL,
  ], {
    gmiCloudModelMappings: {
      'SEEDANCE2.0I2V': {
        video: { modelId: 'seedance-2-0-260128', operation: 'video.generate' },
      },
    },
  });

  assert.equal(both.models.includes('SEEDANCE2.0I2V'), true);
  assert.equal(both.modelProviders['SEEDANCE2.0I2V'], DOCKER_PROVIDER.GMI_CLOUD);
  assert.deepEqual(both.modelProviderPriority['SEEDANCE2.0I2V'], [
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.FAL,
  ]);

  const wrongGmiRoute = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.FAL,
  ], {
    gmiCloudModelMappings: {
      'SEEDANCE2.0I2V': {
        video: { modelId: 'seedance-2-0-preview', operation: 'video.generate' },
      },
    },
  });
  assert.equal(wrongGmiRoute.modelProviders['SEEDANCE2.0I2V'], DOCKER_PROVIDER.FAL);
});

test('Seedance 2.5 exposes GMICloud, Samsar, and FAL with exact route validation', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.FAL,
  ], {
    gmiCloudModelMappings: {
      'SEEDANCE2.5I2V': {
        video: { modelId: 'seedance-2-5-260628', operation: 'video.generate' },
      },
    },
  });

  assert.equal(available.modelProviders['SEEDANCE2.5I2V'], DOCKER_PROVIDER.GMI_CLOUD);
  assert.deepEqual(available.modelProviderPriority['SEEDANCE2.5I2V'], [
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.FAL,
  ]);
});

test('Seedance 2.5 Flash is available through Fal and Samsar without reusing the standard GMI model', () => {
  for (const provider of [DOCKER_PROVIDER.FAL, DOCKER_PROVIDER.SAMSAR]) {
    const available = buildDockerAvailableModelsFromEnabledProviders([provider]);
    assert.equal(available.models.includes('SEEDANCE2.5FLASHI2V'), true);
    assert.equal(available.modelProviders['SEEDANCE2.5FLASHI2V'], provider);
    assert.deepEqual(available.modelProviderPriority['SEEDANCE2.5FLASHI2V'], ['fal', 'samsar']);
  }
  const gmi = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.GMI_CLOUD], {
    gmiCloudModelMappings: { 'SEEDANCE2.5FLASHI2V': { video: { modelId: 'seedance-2-5-260628', operation: 'video.generate' } } },
  });
  assert.equal(gmi.models.includes('SEEDANCE2.5FLASHI2V'), false);
  assert.equal(getDockerModelDisplayName('SEEDANCE2.5FLASHI2V'), 'Seedance 2.5 Flash Image to Video');
});

test('Seedream 5.5 never inherits the old GMI 5.0 route and falls back to Fal or Samsar', () => {
  const mappings = { SEEDREAM: { image: { modelId: 'seedream-5.0-pro', operation: 'image.generate' } } };
  const gmi = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.GMI_CLOUD], { gmiCloudModelMappings: mappings });
  assert.equal(gmi.models.includes('SEEDREAM'), false);
  assert.equal(resolveDockerModelProvider('SEEDREAM', [DOCKER_PROVIDER.GMI_CLOUD]), '');
  for (const provider of [DOCKER_PROVIDER.FAL, DOCKER_PROVIDER.SAMSAR]) {
    const available = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.GMI_CLOUD, provider], { gmiCloudModelMappings: mappings });
    assert.equal(available.modelProviders.SEEDREAM, provider);
    assert.deepEqual(available.modelProviderPriority.SEEDREAM, ['fal', 'samsar']);
  }
  assert.equal(getDockerModelDisplayName('SEEDREAM'), 'Seedream 5.5');
});

test('GMICloud exposes only credential-scoped exact speech routes with audio actions', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      OPENAI_TTS: { audio: { modelId: 'gpt-4o-mini-tts' } },
      ELEVENLABS: { audio: { modelId: 'elevenlabs-tts-multilingual-v2' } },
    },
  });

  assert.deepEqual(available.models, ['OPENAI_TTS']);
  assert.deepEqual(available.actions, ['audio']);
  assert.equal(available.modelProviders.OPENAI_TTS, DOCKER_PROVIDER.GMI_CLOUD);
  assert.equal(available.modelProviders.ELEVENLABS, undefined);
  assert.deepEqual(available.modelProviderPriority.OPENAI_TTS, [
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
  ]);
  assert.equal(available.modelProviderPriority.ELEVENLABS, undefined);
});

test('Docker advertises ElevenLabs speech only through Fal', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.ELEVENLABS,
    DOCKER_PROVIDER.FAL,
  ]);
  assert.equal(available.modelProviders.ELEVENLABS, DOCKER_PROVIDER.FAL);
  assert.deepEqual(available.modelProviderPriority.ELEVENLABS, [DOCKER_PROVIDER.FAL]);
  assert.equal(
    buildDockerAvailableModelsFromEnabledProviders([
      DOCKER_PROVIDER.SAMSAR,
      DOCKER_PROVIDER.ELEVENLABS,
    ]).modelProviders.ELEVENLABS,
    undefined,
  );
});

test('Samsar keeps moderation available when OpenRouter owns inference routing', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.OPENROUTER,
    DOCKER_PROVIDER.SAMSAR,
  ]);

  assert.equal(available.modelProviders['gpt-6.2-astra'], DOCKER_PROVIDER.OPENROUTER);
  assert.equal(available.actions.includes('moderation'), true);
});

test('validated GMI inference is preferred over Samsar only for mapped models', () => {
  const enabledProviders = [
    DOCKER_PROVIDER.OPENROUTER,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.GMI_CLOUD,
  ];
  const available = buildDockerAvailableModelsFromEnabledProviders(enabledProviders, {
    gmiCloudModelMappings: {
      'gpt-6.2-astra': {
        text: { modelId: 'openai/gpt-6.2-astra', operation: 'chat.completions' },
        vision: { modelId: 'openai/gpt-6.2-astra', operation: 'chat.completions' },
      },
    },
  });

  assert.deepEqual(available.modelProviderPriority['gpt-6.2-astra'], [
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.OPENROUTER,
  ]);
  assert.equal(available.modelProviders['gpt-6.2-astra'], DOCKER_PROVIDER.GMI_CLOUD);
  assert.deepEqual(available.modelProviderPriority['gemini-4-carbon'], [
    DOCKER_PROVIDER.GOOGLE_CLOUD,
    DOCKER_PROVIDER.OPENROUTER,
    DOCKER_PROVIDER.SAMSAR,
  ]);
  assert.equal(available.modelProviders['gemini-4-carbon'], DOCKER_PROVIDER.OPENROUTER);
});

test('no enabled provider exposes no Qwen model', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([]);

  assert.equal(available.models.includes('QWEN3.8'), false);
  assert.equal(available.modelProviders['QWEN3.8'], undefined);
});

test('Qwen priority is native Alibaba, GMICloud, Samsar, then OpenRouter', () => {
  const enabledProviders = [
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.OPENROUTER,
    DOCKER_PROVIDER.ALIBABA_CLOUD,
  ];
  const available = buildDockerAvailableModelsFromEnabledProviders(enabledProviders);

  assert.equal(
    resolveDockerModelProvider('QWEN3.8', enabledProviders),
    DOCKER_PROVIDER.ALIBABA_CLOUD,
  );
  assert.equal(available.modelProviders['QWEN3.8'], DOCKER_PROVIDER.ALIBABA_CLOUD);
  assert.deepEqual(available.modelProviderPriority['QWEN3.8'], [
    DOCKER_PROVIDER.ALIBABA_CLOUD,
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.OPENROUTER,
  ]);

  assert.equal(
    resolveDockerModelProvider('QWEN3.8', [DOCKER_PROVIDER.SAMSAR, DOCKER_PROVIDER.OPENROUTER]),
    DOCKER_PROVIDER.SAMSAR,
  );
  assert.equal(
    resolveDockerModelProvider('QWEN3.8', [DOCKER_PROVIDER.GMI_CLOUD, DOCKER_PROVIDER.OPENROUTER]),
    DOCKER_PROVIDER.GMI_CLOUD,
  );
  assert.equal(
    resolveDockerModelProvider('QWEN3.8', [DOCKER_PROVIDER.SAMSAR, DOCKER_PROVIDER.GMI_CLOUD]),
    DOCKER_PROVIDER.GMI_CLOUD,
  );
});

test('Kimi K3 priority is the native Kimi API, then Samsar', () => {
  const enabledProviders = [
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.KIMI,
  ];
  const available = buildDockerAvailableModelsFromEnabledProviders(enabledProviders);

  assert.equal(
    resolveDockerModelProvider('KIMIK3', enabledProviders),
    DOCKER_PROVIDER.KIMI,
  );
  assert.equal(available.modelProviders.KIMIK3, DOCKER_PROVIDER.KIMI);
  assert.deepEqual(available.modelProviderPriority.KIMIK3, [
    DOCKER_PROVIDER.KIMI,
    DOCKER_PROVIDER.SAMSAR,
  ]);
  assert.equal(getDockerModelDisplayName('KIMIK3', DOCKER_PROVIDER.KIMI), 'Kimi K3');

  assert.equal(
    resolveDockerModelProvider('KIMIK3', [DOCKER_PROVIDER.SAMSAR]),
    DOCKER_PROVIDER.SAMSAR,
  );
  for (const alias of ['kimi-k3', 'Kimi K3', 'kimi_k3', 'Moonshot K3']) {
    assert.equal(
      resolveDockerModelProvider(alias, enabledProviders),
      DOCKER_PROVIDER.KIMI,
    );
    assert.equal(getDockerModelDisplayName(alias), 'Kimi K3');
  }
});

test('GPTImage 2.6 uses Sunburst adapters and excludes legacy GMI routes', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.FAL,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      'GPTIMAGE2.5': { image: { modelId: 'gpt-image-2-generate' } },
    },
  });

  assert.deepEqual(available.modelProviderPriority['GPTIMAGE2.5'], [
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.FAL,
  ]);
  assert.equal(available.modelProviders['GPTIMAGE2.5'], DOCKER_PROVIDER.OPENAI);
  assert.equal(
    resolveDockerModelProvider('GPTIMAGE2.5', [DOCKER_PROVIDER.GMI_CLOUD, DOCKER_PROVIDER.FAL]),
    DOCKER_PROVIDER.FAL,
  );
});

test('legacy GMI GPT Image routes cannot enable Sunburst without a supported adapter', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.GMI_CLOUD], {
    gmiCloudModelMappings: {
      'GPTIMAGE2.5': { image: { modelId: 'gpt-image-2-generate' } },
      'GPTIMAGE2.5EDIT': { image: { modelId: 'gpt-image-2-edit' } },
    },
  });
  for (const key of ['GPTIMAGE2.5', 'GPTIMAGE2.5EDIT']) {
    assert.equal(available.models.includes(key), false);
    assert.equal(available.modelProviders[key], undefined);
  }
  assert.equal(getDockerModelDisplayName('GPTIMAGE2.5'), 'GPTImage 2.6');
});

test('image editing excludes GMI for Sunburst while retaining other verified routes', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.GOOGLE_CLOUD,
    DOCKER_PROVIDER.FAL,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      'GPTIMAGE2.5EDIT': { image: { modelId: 'gpt-image-2-edit' } },
      NANOBANANA2EDIT: { image: { modelId: 'gemini-3.1-flash-image' } },
      BRIA_ERASER: { image: { modelId: 'bria-eraser' } },
      BRIA_GENFILL: { image: { modelId: 'bria-genfill' } },
    },
  });

  assert.deepEqual(available.modelProviderPriority['GPTIMAGE2.5EDIT'], [
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.SAMSAR,
  ]);
  assert.deepEqual(available.modelProviderPriority.NANOBANANA2EDIT, [
    DOCKER_PROVIDER.GOOGLE_CLOUD,
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.FAL,
  ]);
  assert.deepEqual(available.modelProviderPriority.BRIA_ERASER, [
    DOCKER_PROVIDER.GMI_CLOUD,
    DOCKER_PROVIDER.SAMSAR,
    DOCKER_PROVIDER.FAL,
  ]);
  assert.equal(available.actions.includes('image_edit'), true);
});

test('Happy Horse resolves Alibaba then Samsar then FAL', () => {
  assert.equal(
    resolveDockerModelProvider('HAPPYHORSEI2V', [
      DOCKER_PROVIDER.SAMSAR,
      DOCKER_PROVIDER.FAL,
      DOCKER_PROVIDER.ALIBABA_CLOUD,
    ]),
    DOCKER_PROVIDER.ALIBABA_CLOUD,
  );
  assert.equal(
    resolveDockerModelProvider('HAPPYHORSEI2V', [
      DOCKER_PROVIDER.SAMSAR,
      DOCKER_PROVIDER.FAL,
    ]),
    DOCKER_PROVIDER.SAMSAR,
  );
  assert.equal(
    resolveDockerModelProvider('HAPPYHORSEI2V', [DOCKER_PROVIDER.SAMSAR]),
    DOCKER_PROVIDER.SAMSAR,
  );
});

test('Wan2.7 Pro resolves Alibaba then FAL then Samsar', () => {
  assert.equal(
    resolveDockerModelProvider('WAN2.7PRO', [
      DOCKER_PROVIDER.SAMSAR,
      DOCKER_PROVIDER.FAL,
      DOCKER_PROVIDER.ALIBABA_CLOUD,
    ]),
    DOCKER_PROVIDER.ALIBABA_CLOUD,
  );
  assert.equal(
    resolveDockerModelProvider('WAN2.7PRO', [DOCKER_PROVIDER.SAMSAR, DOCKER_PROVIDER.FAL]),
    DOCKER_PROVIDER.FAL,
  );
  assert.equal(
    resolveDockerModelProvider('WAN2.7PRO', [DOCKER_PROVIDER.SAMSAR]),
    DOCKER_PROVIDER.SAMSAR,
  );
  const gmiOnly = buildDockerAvailableModelsFromEnabledProviders([
    DOCKER_PROVIDER.GMI_CLOUD,
  ], {
    gmiCloudModelMappings: {
      'WAN2.7PRO': { image: { modelId: 'wan2.7-image-pro' } },
    },
  });
  assert.equal(gmiOnly.models.includes('WAN2.7PRO'), false);
});

test('provider model display names are clean and stable', () => {
  assert.equal(getDockerModelDisplayName('GPTIMAGE2.5EDIT'), 'GPTImage 2.6 Edit');
  assert.equal(getDockerModelDisplayName('elevenlabs_music'), 'ElevenLabs Music');
});

test('Samsar alone enables the complete Express pipeline model set', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.SAMSAR]);
  const expressAvailability = buildExpressPipelineAvailability(available);

  assert.equal(expressAvailability.isReady, true);
  assert.deepEqual(expressAvailability.missingRequirements, []);
});

test('Fal needs an inference provider for the complete Express pipeline model set', () => {
  const falOnly = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.FAL]);
  const falOnlyExpressAvailability = buildExpressPipelineAvailability(falOnly);

  assert.equal(falOnlyExpressAvailability.isReady, false);
  assert.deepEqual(
    falOnlyExpressAvailability.missingRequirements.map((requirement) => requirement.key),
    ['inference'],
  );

  for (const inferenceProvider of [
    DOCKER_PROVIDER.OPENAI,
    DOCKER_PROVIDER.GOOGLE_CLOUD,
    DOCKER_PROVIDER.KIMI,
    DOCKER_PROVIDER.ALIBABA_CLOUD,
    DOCKER_PROVIDER.OPENROUTER,
  ]) {
    const inferenceAndFal = buildDockerAvailableModelsFromEnabledProviders([
      inferenceProvider,
      DOCKER_PROVIDER.FAL,
    ]);
    assert.equal(
      buildExpressPipelineAvailability(inferenceAndFal).isReady,
      true,
      `${inferenceProvider} plus Fal should enable the complete Express pipeline model set`,
    );
  }
});

test('an inference-only config reports every missing Express media type', () => {
  const available = buildDockerAvailableModelsFromEnabledProviders([DOCKER_PROVIDER.OPENROUTER]);
  const expressAvailability = buildExpressPipelineAvailability(available);

  assert.deepEqual(
    expressAvailability.missingRequirements.map((requirement) => requirement.label),
    ['Image generation', 'Video', 'Speech', 'Backing track', 'Lip sync', 'Sound effect'],
  );
});


test('legacy GPT 5.6 selections retain the Astra setup catalog', () => {
  for (const model of ['gpt-6.2-astra', 'gpt-5.6-sol', 'gpt-6-astra']) {
    assert.deepEqual(getDockerModelProviderPriority(model), getDockerModelProviderPriority('gpt-6.2-astra'));
    assert.ok(getDockerModelProviderPriority(model).includes('openai'));
  }
});

for (const [model, native, aliases] of [
  ['gpt-6.1-sol', DOCKER_PROVIDER.OPENAI, ['GPT 6.1 Sol', 'openai/gpt-6.1-sol-xhigh']],
  ['claude-fable-5.2', DOCKER_PROVIDER.ANTHROPIC, ['claude-fable-5-2', 'anthropic/claude-fable-5.2-xhigh']],
  ['claude-opus-5.5', DOCKER_PROVIDER.ANTHROPIC, ['claude-opus-5-5', 'Claude Opus 5.5 Extra High']],
]) {
  test(`${model} stays distinct in setup, native routing, and remote fallback`, () => {
    for (const alias of [model, ...aliases]) {
      assert.equal(getCanonicalDockerModelKey(alias), model);
      assert.deepEqual(getDockerModelProviderPriority(alias), [native, 'openrouter', 'samsar']);
    }
    const available = buildDockerAvailableModelsFromEnabledProviders([native, 'openrouter', 'samsar']);
    assert.equal(available.modelProviders[model], native);
    assert.equal(resolveDockerModelProvider(model, ['openrouter', 'samsar']), 'openrouter');
    const gmiOnly = buildDockerAvailableModelsFromEnabledProviders(['gmicloud']);
    assert.equal(gmiOnly.models.includes(model), false);
  });
}

test('all GPT and Claude choices satisfy setup inference readiness', () => {
  for (const model of ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2']) {
    const status = buildExpressPipelineAvailability({ models: [model], actions: ['chat', 'assistant'] });
    assert.equal(status.requirements.find((item) => item.key === 'inference').isAvailable, true);
  }
});


test('Astra 6.2 requires exact current GenBlaze text and vision operations', () => {
  for (const [key, modelId, operation, advertised] of [
    ['gpt-6.2-astra', 'tenant/openai/gpt-6.2-astra', 'chat.completions', true],
    ['gpt-6-astra', 'openai/gpt-6-astra', 'chat.completions', false],
    ['gpt-6.2-astra', 'openai/gpt-6-astra', 'chat.completions', false],
    ['gpt-6.2-astra', 'openai/gpt-6.2-astra', 'responses.create', false],
    ['gpt-6.2-astra', 'openai/gpt-6.2-astra', undefined, false],
  ]) {
    const route = { modelId, operation };
    const available = buildDockerAvailableModelsFromEnabledProviders(['gmicloud'], {
      gmiCloudModelMappings: { [key]: { text: route, vision: route } },
    });
    assert.equal(available.models.includes('gpt-6.2-astra'), advertised, JSON.stringify(route));
  }
});

test('Kling Image 4 is available through fal and Samsar without legacy GMI routes', () => {
  for (const provider of ['fal', 'samsar']) {
    const available = buildDockerAvailableModelsFromEnabledProviders([provider]);
    assert.ok(available.models.includes('KLINGIMAGE4'));
    assert.equal(available.modelProviders.KLINGIMAGE4, provider);
    assert.ok(available.actions.includes('image'));
  }
  const available = buildDockerAvailableModelsFromEnabledProviders(['gmicloud'], {
    gmiCloudModelMappings: { KLINGIMAGE4: { image: { modelId: 'kling-v3-image' } } },
  });
  assert.equal(available.models.includes('KLINGIMAGE4'), false);
  assert.equal(getDockerModelDisplayName('KLINGIMAGE4'), 'Kling Image 4');
});

test('HappyWan is available through Alibaba or Fal with no GMI substitution', () => {
  for (const provider of [DOCKER_PROVIDER.ALIBABA_CLOUD, DOCKER_PROVIDER.FAL]) {
    assert.equal(resolveDockerModelProvider('HAPPYWANI2V', [provider]), provider);
  }
  for (const provider of [DOCKER_PROVIDER.GMI_CLOUD, DOCKER_PROVIDER.SAMSAR]) {
    assert.equal(resolveDockerModelProvider('HAPPYWANI2V', [provider]), '');
  }
});
