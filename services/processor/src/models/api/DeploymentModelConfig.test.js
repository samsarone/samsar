import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { getDefaultUserInferenceModel } from '../../consts/InferenceModels.js';
import {
  filterModelsForDeploymentAvailability,
  hasRuntimeGenBlazeCatalogRoute,
  mergeRuntimeInferenceDeploymentAvailability,
  readDeploymentAvailableModels,
} from './DeploymentModelConfig.js';

const ENV_KEYS = [
  'CURRENT_ENV',
  'SAMSAR_DEPLOYMENT_EDITION',
  'SAMSAR_EDITION',
  'SAMSAR_RUNTIME',
  'ALIBABA_API_KEY',
  'DASHSCOPE_API_KEY',
  'ALIBABA_CLOUD_API_KEY',
  'QWEN_API_KEY',
  'ALIBABA_API_KEY_TYPE',
  'ALIBABA_API_ENDPOINT_TYPE',
  'FAL_API_KEY',
  'SAMSAR_API_KEY',
  'SAMSAR_EXTERNAL_INFERENCE_ENABLED',
  'OPENROUTER_API_KEY',
  'SAMSAR_GENBLAZE_ENABLED',
  'SAMSAR_GENBLAZE_BASE_URL',
  'SAMSAR_GENBLAZE_MODEL_CATALOG_PATH',
  'OPENAI_API_KEY',
  'KIMI_K3_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS_JSON',
  'SAMSAR_AVAILABLE_MODELS_PATH',
  'SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH',
];
const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function clearEnv() {
  ENV_KEYS.forEach((key) => delete process.env[key]);
}

function restoreEnv() {
  ENV_KEYS.forEach((key) => {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  });
}

test.afterEach(restoreEnv);

test('Gemini 4 availability retains provider ordering', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['googleCloud'],
    models: ['gemini-4-carbon'],
    modelProviders: { 'gemini-4-carbon': 'googleCloud' },
    modelProviderPriority: { 'gemini-4-carbon': ['googleCloud', 'openrouter'] },
  });
  assert.ok(result.models.includes('gemini-4-carbon'));
  assert.equal(result.modelProviders['gemini-4-carbon'], 'googleCloud');
  assert.deepEqual(result.modelProviderPriority['gemini-4-carbon'], ['googleCloud', 'openrouter']);
});

test('a raw Alibaba key enables native Qwen and Alibaba media models', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.ALIBABA_API_KEY = 'test-key';

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['openai'],
    models: ['gpt-6.2-astra'],
    actions: ['chat'],
  });

  assert.deepEqual(result.providers, ['openai', 'alibabaCloud']);
  assert.deepEqual(result.models, [
    'gpt-6.2-astra',
    'QWEN3.8',
    'HAPPYWANI2V',
    'HAPPYHORSEI2V',
    'WAN2.7PRO',
    'QWENIMAGE3PRO',
  ]);
  assert.deepEqual(result.actions, ['chat', 'assistant', 'image', 'video']);
  assert.equal(result.modelProviders['QWEN3.8'], 'alibabaCloud');
  assert.equal(result.modelProviders.QWENIMAGE3PRO, 'alibabaCloud');
  assert.deepEqual(result.modelProviderPriority.QWENIMAGE3PRO, ['alibabaCloud']);
  assert.deepEqual(result.defaultModelProviderPriority.QWENIMAGE3PRO, ['alibabaCloud']);
});

test('Qwen Image 3.0 Pro accepts saved PAYG metadata but rejects Alibaba plan metadata', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.ALIBABA_API_KEY = 'test-key';
  const configured = {
    providers: ['alibabaCloud'],
    models: ['QWENIMAGE3PRO'],
    actions: ['image'],
    modelProviders: { QWENIMAGE3PRO: 'alibabaCloud' },
    modelProviderPriority: { QWENIMAGE3PRO: ['alibabaCloud'] },
  };

  const backwardCompatible = mergeRuntimeInferenceDeploymentAvailability(configured);
  assert.equal(backwardCompatible.models.includes('QWENIMAGE3PRO'), true);
  assert.equal(backwardCompatible.modelProviders.QWENIMAGE3PRO, 'alibabaCloud');

  for (const providerMetadata of [
    { providerKeyTypes: { alibabaCloud: 'pay_as_you_go' } },
    { providerEndpointTypes: { alibabaCloud: 'pay_as_you_go' } },
    {
      providerKeyTypes: { alibabaCloud: 'pay_as_you_go' },
      providerEndpointTypes: { alibabaCloud: 'pay_as_you_go' },
    },
  ]) {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      ...configured,
      ...providerMetadata,
    });
    assert.equal(result.models.includes('QWENIMAGE3PRO'), true);
    assert.equal(result.modelProviders.QWENIMAGE3PRO, 'alibabaCloud');
    assert.deepEqual(result.modelProviderPriority.QWENIMAGE3PRO, ['alibabaCloud']);
    assert.deepEqual(result.defaultModelProviderPriority.QWENIMAGE3PRO, ['alibabaCloud']);
  }

  for (const providerMetadata of [
    { providerKeyTypes: { alibabaCloud: 'token_plan' } },
    { providerKeyTypes: { alibabaCloud: 'plan' } },
    { providerEndpointTypes: { alibabaCloud: 'token_plan' } },
    { providerKeyTypes: { alibabaCloud: 'coding_plan' } },
    { providerEndpointTypes: { alibabaCloud: 'coding_plan' } },
  ]) {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      ...configured,
      ...providerMetadata,
    });
    assert.equal(result.models.includes('QWENIMAGE3PRO'), false);
    assert.equal(result.modelProviders.QWENIMAGE3PRO, undefined);
    assert.equal(result.modelProviderPriority.QWENIMAGE3PRO, undefined);
    assert.equal(result.defaultModelProviderPriority.QWENIMAGE3PRO, undefined);
  }
});

test('preserves Alibaba plan metadata for Docker clients', () => {
  const originalApiKey = process.env.ALIBABA_API_KEY;
  const originalKeyType = process.env.ALIBABA_API_KEY_TYPE;
  const originalEndpointType = process.env.ALIBABA_API_ENDPOINT_TYPE;
  try {
    process.env.ALIBABA_API_KEY = 'alibaba-key';
    process.env.ALIBABA_API_KEY_TYPE = 'token_plan';
    process.env.ALIBABA_API_ENDPOINT_TYPE = 'token_plan';
    const result = mergeRuntimeInferenceDeploymentAvailability({
      providers: ['alibabaCloud'],
      models: ['QWEN3.8'],
      modelProviders: { 'QWEN3.8': 'alibabaCloud' },
    });
    assert.equal(result.providerKeyTypes.alibabaCloud, 'token_plan');
    assert.equal(result.providerEndpointTypes.alibabaCloud, 'token_plan');
  } finally {
    if (originalApiKey === undefined) delete process.env.ALIBABA_API_KEY;
    else process.env.ALIBABA_API_KEY = originalApiKey;
    if (originalKeyType === undefined) delete process.env.ALIBABA_API_KEY_TYPE;
    else process.env.ALIBABA_API_KEY_TYPE = originalKeyType;
    if (originalEndpointType === undefined) delete process.env.ALIBABA_API_ENDPOINT_TYPE;
    else process.env.ALIBABA_API_ENDPOINT_TYPE = originalEndpointType;
  }
});

test('hosted runtime omits Qwen even when saved configuration selected Alibaba', () => {
  clearEnv();

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['alibabaCloud'],
    models: ['gpt-6.2-astra', 'QWEN3.8'],
    actions: ['chat', 'assistant'],
    modelProviders: {
      'gpt-6.2-astra': 'openai',
      'QWEN3.8': 'alibabaCloud',
    },
    modelProviderPriority: {
      'gpt-6.2-astra': ['openai', 'samsar'],
      'QWEN3.8': ['alibabaCloud'],
    },
  });

  assert.deepEqual(result.models, ['gpt-6.2-astra']);
  assert.deepEqual(result.modelProviders, {
    'gpt-6.2-astra': 'openai',
    'QWEN3.8': 'alibabaCloud',
  });
  assert.deepEqual(result.modelProviderPriority, {
    'gpt-6.2-astra': ['openai', 'samsar'],
    'QWEN3.8': ['alibabaCloud'],
  });
});

test('production Docker keeps production model-filtering policy', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  process.env.SAMSAR_RUNTIME = 'docker';

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['alibabaCloud'],
    models: ['gpt-6.2-astra', 'QWEN3.8'],
    actions: ['chat', 'assistant'],
    modelProviders: {
      'gpt-6.2-astra': 'openai',
      'QWEN3.8': 'alibabaCloud',
    },
  });

  assert.deepEqual(result.models, ['gpt-6.2-astra']);
});

test('Docker retains Qwen only for an explicit validated Alibaba model selection', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';

  const configured = {
    providers: ['alibaba_cloud'],
    models: ['QWEN3.8', 'WAN2.7PRO'],
    actions: ['assistant', 'chat', 'image'],
    modelProviders: {
      'QWEN3.8': 'dashscope',
      'WAN2.7PRO': 'fal',
    },
    modelProviderPriority: {
      'QWEN3.8': ['alibabaCloud', 'samsar'],
      'WAN2.7PRO': ['alibabaCloud', 'fal', 'samsar'],
    },
  };

  const result = mergeRuntimeInferenceDeploymentAvailability(configured);

  assert.deepEqual(result.models, ['QWEN3.8', 'WAN2.7PRO']);
  assert.deepEqual(result.modelProviders, configured.modelProviders);
  assert.deepEqual(result.modelProviderPriority, configured.modelProviderPriority);
});

test('canonicalizes saved Qwen 3.8 Max selections to QWEN3.8', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['alibabaCloud'],
    models: ['QWEN3.8'],
    modelProviders: { 'QWEN3.8': 'alibabaCloud' },
    modelProviderPriority: { 'QWEN3.8': ['alibabaCloud', 'samsar'] },
  });

  assert.deepEqual(result.models, ['QWEN3.8']);
  assert.deepEqual(result.modelProviders, { 'QWEN3.8': 'alibabaCloud' });
  assert.deepEqual(result.modelProviderPriority, {
    'QWEN3.8': ['alibabaCloud', 'samsar'],
  });
});

test('Docker drops Qwen when any saved Alibaba authorization field is missing or mismatched', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';

  const base = {
    providers: ['alibabaCloud'],
    models: ['QWEN3.8'],
    modelProviders: { 'QWEN3.8': 'alibabaCloud' },
  };

  assert.deepEqual(
    mergeRuntimeInferenceDeploymentAvailability({ ...base, providers: ['samsar'] }).models,
    [],
  );
  assert.deepEqual(
    mergeRuntimeInferenceDeploymentAvailability({
      ...base,
      modelProviders: { 'QWEN3.8': 'samsar' },
    }).models,
    [],
  );
  assert.deepEqual(
    mergeRuntimeInferenceDeploymentAvailability({ ...base, modelProviders: {} }).models,
    [],
  );
});

test('standalone Samsar advertises inference and Seedance video models', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_API_KEY = 'test-key';

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['samsar'],
    models: ['gpt-6.2-astra'],
  });

  assert.deepEqual(result.providers, ['samsar']);
  assert.deepEqual(result.models, [
    'gpt-6.2-astra',
    'gpt-6.1-sol',
    'claude-opus-5.5',
    'claude-fable-5.2',
    'gemini-4-carbon',
    'gemini-4-neon',
    'QWEN3.8',
    'KIMIK3',
    'HAPPYHORSEI2V',
    'WAN2.7PRO',
    'KLINGIMAGE4',
    'GPTIMAGE2.5',
    'VEO3.1I2V',
    'SEEDANCE2.0I2V',
    'SEEDANCE2.5I2V',
    'SEEDREAM',
    'SEEDANCE2.5FLASHI2V',
    'KLINGIMGTOVID4',
    'KLINGTXTTOVID4',
  ]);
  assert.deepEqual(result.actions, ['chat', 'assistant', 'image', 'video']);
  assert.equal(result.modelProviders['SEEDANCE2.0I2V'], 'samsar');
  assert.equal(result.modelProviders['SEEDANCE2.5I2V'], 'samsar');
});

test('Kimi runtime credentials advertise K3 with native-first provider selection', () => {
  clearEnv();
  process.env.KIMI_K3_API_KEY = 'test-kimi-key';

  const result = mergeRuntimeInferenceDeploymentAvailability({});

  assert.deepEqual(result.providers, ['kimi']);
  assert.deepEqual(result.models, ['KIMIK3']);
  assert.deepEqual(result.actions, ['chat', 'assistant']);
  assert.equal(result.modelProviders.KIMIK3, 'kimi');
  assert.deepEqual(result.modelProviderPriority.KIMIK3, ['kimi', 'samsar']);
});

test('OpenRouter runtime credentials advertise all inference models without media models', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';

  const result = mergeRuntimeInferenceDeploymentAvailability({});
  assert.deepEqual(result.providers, ['openrouter']);
  assert.deepEqual(result.models, ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8']);
  assert.deepEqual(result.actions, ['chat', 'assistant']);
  assert.deepEqual(result.modelProviders, {
    'gpt-6.2-astra': 'openrouter',
    'gpt-6.1-sol': 'openrouter',
    'claude-opus-5.5': 'openrouter',
    'claude-fable-5.2': 'openrouter',
    'gemini-4-carbon': 'openrouter',
    'gemini-4-neon': 'openrouter',
    'QWEN3.8': 'openrouter',
  });
});

test('standalone raw provider credentials expose declared branched media capabilities', () => {
  const mergeForStandalone = (credentials) => {
    clearEnv();
    process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
    Object.assign(process.env, credentials);
    return mergeRuntimeInferenceDeploymentAvailability({});
  };

  const openai = mergeForStandalone({ OPENAI_API_KEY: 'test-openai-key' });
  assert.deepEqual(openai.models, ['gpt-6.2-astra', 'gpt-6.1-sol', 'GPTIMAGE2.5']);
  assert.deepEqual(openai.actions, ['chat', 'assistant', 'image']);

  const google = mergeForStandalone({
    GOOGLE_APPLICATION_CREDENTIALS_JSON: '{"project_id":"test-project"}',
  });
  assert.deepEqual(google.models, [
    'gemini-4-carbon',
    'gemini-4-neon',
    'VEO3.1I2V',
    'VEO3.1I2VFAST',
  ]);
  assert.deepEqual(google.actions, ['chat', 'assistant', 'video']);

  const fal = mergeForStandalone({ FAL_API_KEY: 'test-fal-key' });
  assert.equal(fal.models.includes('NANOBANANAPRO'), true);
  assert.equal(fal.models.includes('SEEDANCE2.0I2V'), true);

  const samsar = mergeForStandalone({ SAMSAR_API_KEY: 'test-samsar-key' });
  assert.equal(samsar.models.includes('GPTIMAGE2.5'), true);
  assert.equal(samsar.models.includes('VEO3.1I2V'), true);
  assert.equal(samsar.models.includes('VEO3.1I2VFAST'), false);
});

test('GenBlaze runtime advertises exact GMICloud Qwen text and vision inference', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.SAMSAR_GENBLAZE_BASE_URL = 'http://genblaze:8080/v1';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-genblaze-catalog-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'QWEN3.8': {
        text: { modelId: 'Qwen/Qwen3.8-Max', operation: 'chat.completions' },
        vision: { modelId: 'Qwen/Qwen3.8-Max', operation: 'chat.completions' },
      },
    },
  }));

  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({});
    assert.deepEqual(result.providers, ['gmicloud']);
    assert.deepEqual(result.models, ['QWEN3.8']);
    assert.deepEqual(result.actions, ['chat', 'assistant']);
    assert.equal(result.modelProviders['QWEN3.8'], 'gmicloud');
    assert.deepEqual(result.modelProviderPriority['QWEN3.8'], [
      'alibabaCloud',
      'gmicloud',
      'samsar',
      'openrouter',
    ]);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('stale GenBlaze Gemini routes do not advertise Carbon', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-genblaze-argon-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(tempDirectory, 'catalog.json');
  const writeCatalog = (modelKey, modelId) => fs.writeFileSync(
    process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH,
    JSON.stringify({
      provider: 'gmicloud',
      models: {
        [modelKey]: {
          text: { modelId, operation: 'chat.completions' },
          vision: { modelId, operation: 'chat.completions' },
        },
      },
    }),
  );

  try {
    for (const [modelKey, modelId] of [
      ['gemini-3.1-pro', 'google/gemini-3.1-pro-preview'],
      ['gemini-4-carbon', 'google/gemini-3.1-pro-preview'],
    ]) {
      writeCatalog(modelKey, modelId);
      const result = mergeRuntimeInferenceDeploymentAvailability({});
      assert.equal(result.models.includes('gemini-4-carbon'), false);
      assert.equal(result.providers.includes('gmicloud'), false);
      assert.equal(hasRuntimeGenBlazeCatalogRoute('gemini-4-carbon', 'text'), false);
      const saved = mergeRuntimeInferenceDeploymentAvailability({
        providers: ['gmicloud'],
        models: ['gemini-3.1-pro'],
        modelProviders: { 'gemini-3.1-pro': 'gmicloud' },
      });
      assert.equal(saved.models.includes('gemini-4-carbon'), false);
      assert.equal(saved.modelProviders['gemini-4-carbon'], undefined);
    }

    writeCatalog('gemini-4-carbon', 'google/gemini-4-carbon');
    const current = mergeRuntimeInferenceDeploymentAvailability({});
    assert.equal(current.modelProviders['gemini-4-carbon'], 'gmicloud');
    assert.equal(hasRuntimeGenBlazeCatalogRoute('gemini-4-carbon', 'text'), true);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('GenBlaze advertises GPT 6.2 Astra only with exact text and vision routes', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-genblaze-sol-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );

  try {
    fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
      provider: 'gmicloud',
      models: {
        'gpt-6.2-astra': {
          text: { modelId: 'gpt-6.2-astra', operation: 'chat.completions' },
        },
      },
    }));
    const textOnly = mergeRuntimeInferenceDeploymentAvailability({});
    assert.equal(textOnly.models.includes('gpt-6.2-astra'), false);
    assert.equal(textOnly.providers.includes('gmicloud'), false);

    const saved = {
      providers: ['gmicloud'], models: ['gpt-6.2-astra'],
      modelProviders: { 'gpt-6.2-astra': 'gmicloud' },
      modelProviderPriority: { 'gpt-6.2-astra': ['gmicloud'] },
    };
    assert.equal(mergeRuntimeInferenceDeploymentAvailability(saved).models.includes('gpt-6.2-astra'), false);

    for (const invalidRoutes of [
      { text: { modelId: 'gpt-6.2-astra' }, vision: { modelId: 'gpt-6.2-astra' } },
      { text: { modelId: 'gpt-6.2-astra', operation: 'video.generate' }, vision: { modelId: 'gpt-6.2-astra', operation: 'chat.completions' } },
      { text: { modelId: 'gpt-6.2-astra', operation: 'chat.completions' }, vision: { modelId: 'gpt-6.2-astra', operation: 'video.generate' } },
      { text: { modelId: 'openai/gpt-6-astra', operation: 'chat.completions' }, vision: { modelId: 'openai/gpt-6-astra', operation: 'chat.completions' } },
    ]) {
      fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
        provider: 'gmicloud', models: { 'gpt-6.2-astra': invalidRoutes },
      }));
      assert.equal(mergeRuntimeInferenceDeploymentAvailability(saved).models.includes('gpt-6.2-astra'), false);
    }

    fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
      provider: 'gmicloud',
      models: {
        'gpt-6.2-astra': {
          text: { modelId: 'gpt-6.2-astra', operation: 'chat.completions' },
          vision: { modelId: 'gpt-6.2-astra', operation: 'chat.completions' },
        },
      },
    }));
    const exact = mergeRuntimeInferenceDeploymentAvailability({});
    assert.deepEqual(exact.providers, ['gmicloud']);
    assert.deepEqual(exact.models, ['gpt-6.2-astra']);
    assert.equal(exact.modelProviders['gpt-6.2-astra'], 'gmicloud');
    assert.deepEqual(exact.modelProviderPriority['gpt-6.2-astra'], [
      'openai',
      'gmicloud',
      'samsar',
      'openrouter',
    ]);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('GenBlaze runtime flag never advertises inference without exact catalog routes', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';

  const result = mergeRuntimeInferenceDeploymentAvailability({});
  assert.deepEqual(result.providers, []);
  assert.deepEqual(result.models, []);
  assert.deepEqual(result.actions, []);
});

test('stale saved GMICloud inference is removed when its runtime catalog route is absent', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';

  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['gmicloud'],
    models: ['QWEN3.8'],
    actions: ['chat', 'assistant'],
    modelProviders: { 'QWEN3.8': 'gmicloud' },
    modelProviderPriority: {
      'QWEN3.8': ['alibabaCloud', 'samsar', 'gmicloud', 'openrouter'],
    },
  });

  assert.deepEqual(result.models, []);
  assert.deepEqual(result.actions, []);
  assert.equal(result.modelProviders['QWEN3.8'], undefined);
});

test('Docker retains Qwen with validated GMICloud provenance', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-genblaze-saved-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'QWEN3.8': {
        text: { modelId: 'Qwen/Qwen3.8-Max' },
        vision: { modelId: 'Qwen/Qwen3.8-Max' },
      },
    },
  }));
  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      providers: ['gmicloud'],
      models: ['QWEN3.8'],
      modelProviders: { 'QWEN3.8': 'gmicloud' },
      modelProviderPriority: {
        'QWEN3.8': ['alibabaCloud', 'samsar', 'gmicloud', 'openrouter'],
      },
    });
    assert.deepEqual(result.models, ['QWEN3.8']);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('GMICloud and FAL availability is a union with shared-model adapter preferences', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'container';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.FAL_API_KEY = 'test-fal-key';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-gmi-fal-union-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = path.join(
    tempDirectory,
    'model-adapter-preferences.json',
  );
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'GPTIMAGE2.5': {
        image: { modelId: 'gpt-image-2-generate', operation: 'image.generate' },
      },
      SEEDREAM: {
        image: { modelId: 'seedream-5.0-pro', operation: 'image.generate' },
      },
      SEEDANCEI2V: {
        video: { modelId: 'seedance-1-5-pro-251215', operation: 'video.generate' },
      },
    },
  }));
  fs.writeFileSync(process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH, JSON.stringify({
    modelProviderPriority: {
      'GPTIMAGE2.5': ['fal', 'gmicloud'],
      SEEDANCEI2V: ['gmicloud', 'fal'],
    },
  }));

  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      providers: ['gmicloud', 'fal'],
      models: [
        'GPTIMAGE2.5',
        'SEEDREAM',
        'WAN2.7PRO',
        'SEEDANCEI2V',
        'COSMOS3SUPERI2V',
      ],
      actions: ['image', 'video'],
      modelProviders: {
        'GPTIMAGE2.5': 'gmicloud',
        SEEDREAM: 'gmicloud',
        'WAN2.7PRO': 'fal',
        SEEDANCEI2V: 'gmicloud',
        COSMOS3SUPERI2V: 'fal',
      },
      modelProviderPriority: {
        'GPTIMAGE2.5': ['gmicloud', 'fal'],
        SEEDREAM: ['gmicloud', 'fal'],
        'WAN2.7PRO': ['fal'],
        SEEDANCEI2V: ['gmicloud', 'fal'],
        COSMOS3SUPERI2V: ['fal'],
      },
    });

    assert.deepEqual(result.models, [
      'GPTIMAGE2.5',
      'SEEDREAM',
      'WAN2.7PRO',
      'SEEDANCEI2V',
      'COSMOS3SUPERI2V',
      'HAPPYWANI2V',
      'HAPPYHORSEI2V',
      'SEEDANCE2.0I2V',
      'SEEDANCE2.5I2V',
      'SEEDANCE2.5FLASHI2V',
      'KLINGIMAGE4',
      'NANOBANANAPRO',
      'KLINGIMGTOVID4',
      'KLINGTXTTOVID4',
    ]);
    assert.equal(result.modelProviders["GPTIMAGE2.5"], 'fal');
    assert.equal(result.modelProviders.SEEDREAM, 'fal');
    assert.equal(result.modelProviders.SEEDANCEI2V, 'gmicloud');
    assert.equal(result.modelProviders['WAN2.7PRO'], 'fal');
    assert.equal(result.modelProviders.COSMOS3SUPERI2V, 'fal');
    assert.deepEqual(result.modelProviderPriority["GPTIMAGE2.5"], ['fal']);
    assert.deepEqual(result.modelProviderPriority.SEEDANCEI2V, ['gmicloud', 'fal']);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('saved GPT Image 2 GMI routes cannot advertise Sunburst or override supported fallbacks', (t) => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'docker';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-sunburst-availability-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(directory, 'catalog.json');
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = path.join(directory, 'preferences.json');
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'GPTIMAGE2.5': { image: { modelId: 'gpt-image-2-generate', operation: 'image.generate' } },
      'GPTIMAGE2.5EDIT': { image: { modelId: 'gpt-image-2-edit', operation: 'image.edit' } },
    },
  }));
  fs.writeFileSync(process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH, JSON.stringify({
    modelProviderPriority: { 'GPTIMAGE2.5': ['gmicloud', 'fal'], 'GPTIMAGE2.5EDIT': ['gmicloud', 'openai'] },
  }));
  const saved = {
    providers: ['gmicloud'],
    models: ['GPTIMAGE2.5', 'GPTIMAGE2.5EDIT'],
    actions: ['image', 'image_edit'],
    modelProviders: { 'GPTIMAGE2.5': 'gmicloud', 'GPTIMAGE2.5EDIT': 'gmicloud' },
    modelProviderPriority: { 'GPTIMAGE2.5': ['gmicloud', 'fal'], 'GPTIMAGE2.5EDIT': ['gmicloud', 'openai'] },
  };
  const legacyOnly = mergeRuntimeInferenceDeploymentAvailability(saved);
  assert.deepEqual(legacyOnly.models, []);
  assert.equal(legacyOnly.modelProviders["GPTIMAGE2.5"], undefined);
  assert.equal(legacyOnly.modelProviders["GPTIMAGE2.5EDIT"], undefined);

  const fallback = mergeRuntimeInferenceDeploymentAvailability({ ...saved, providers: ['gmicloud', 'openai', 'fal'] });
  assert.deepEqual(fallback.models, ['GPTIMAGE2.5', 'GPTIMAGE2.5EDIT']);
  assert.equal(fallback.modelProviders["GPTIMAGE2.5"], 'fal');
  assert.equal(fallback.modelProviders["GPTIMAGE2.5EDIT"], 'openai');
  assert.deepEqual(fallback.modelProviderPriority["GPTIMAGE2.5"], ['fal']);
  assert.deepEqual(fallback.modelProviderPriority["GPTIMAGE2.5EDIT"], ['openai']);
  assert.deepEqual(saved.modelProviderPriority["GPTIMAGE2.5"], ['gmicloud', 'fal']);

  const historicalSaved = JSON.parse(JSON.stringify(saved).replaceAll('GPTIMAGE2.5', 'GPTIMAGE2'));
  const historicalFallback = mergeRuntimeInferenceDeploymentAvailability({
    ...historicalSaved, providers: ['gmicloud', 'openai', 'fal'],
  });
  assert.deepEqual(historicalFallback.models, fallback.models);
  assert.deepEqual(historicalFallback.modelProviders, fallback.modelProviders);
  assert.deepEqual(historicalFallback.modelProviderPriority, fallback.modelProviderPriority);
});

test('Seedance 2.0 and 2.5 settings expose exact GMICloud routes and saved adapter order', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'container';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.FAL_API_KEY = 'test-fal-key';
  process.env.SAMSAR_API_KEY = 'test-samsar-key';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-seedance-25-settings-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = path.join(
    tempDirectory,
    'model-adapter-preferences.json',
  );
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'SEEDANCE2.0I2V': {
        video: { modelId: 'seedance-2-0-260128', operation: 'video.generate' },
      },
      'SEEDANCE2.5I2V': {
        video: { modelId: 'seedance-2-5-260628', operation: 'video.generate' },
      },
    },
  }));
  fs.writeFileSync(process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH, JSON.stringify({
    modelProviderPriority: {
      'SEEDANCE2.5I2V': ['fal', 'gmicloud', 'samsar'],
    },
  }));

  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({});
    assert.equal(result.models.includes('SEEDANCE2.0I2V'), true);
    assert.equal(result.models.includes('SEEDANCE2.5I2V'), true);
    assert.deepEqual(result.providers, ['fal', 'samsar', 'gmicloud']);
    assert.equal(result.modelProviders['SEEDANCE2.0I2V'], 'samsar');
    assert.deepEqual(result.modelProviderPriority['SEEDANCE2.0I2V'], ['samsar', 'gmicloud', 'fal']);
    assert.deepEqual(result.defaultModelProviderPriority['SEEDANCE2.0I2V'], ['samsar', 'gmicloud', 'fal']);
    assert.equal(result.modelProviders['SEEDANCE2.5I2V'], 'fal');
    assert.deepEqual(result.modelProviderPriority['SEEDANCE2.5I2V'], [
      'fal',
      'gmicloud',
      'samsar',
    ]);
    assert.deepEqual(result.defaultModelProviderPriority['SEEDANCE2.5I2V'], [
      'samsar',
      'gmicloud',
      'fal',
    ]);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('production availability defaults both Seedance versions to GMICloud', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.FAL_API_KEY = 'test-fal-key';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-hosted-seedance-settings-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(tempDirectory, 'genblaze-model-catalog.json');
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {
      'SEEDANCE2.0I2V': {
        video: { modelId: 'seedance-2-0-260128', operation: 'video.generate' },
      },
      'SEEDANCE2.5I2V': {
        video: { modelId: 'seedance-2-5-260628', operation: 'video.generate' },
      },
    },
  }));
  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({});
    for (const model of ['SEEDANCE2.0I2V', 'SEEDANCE2.5I2V']) {
      assert.equal(result.models.includes(model), true);
      assert.equal(result.modelProviders[model], 'gmicloud');
      assert.equal(result.modelProviderPriority[model][0], 'gmicloud');
    }
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('an unavailable preferred GMICloud route falls back without removing the FAL model', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'container';
  process.env.SAMSAR_GENBLAZE_ENABLED = 'true';
  process.env.FAL_API_KEY = 'test-fal-key';
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-gmi-fal-fallback-'));
  process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH = path.join(
    tempDirectory,
    'genblaze-model-catalog.json',
  );
  fs.writeFileSync(process.env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH, JSON.stringify({
    provider: 'gmicloud',
    models: {},
  }));

  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      providers: ['gmicloud', 'fal'],
      models: ['GPTIMAGE2.5'],
      actions: ['image'],
      modelProviders: { 'GPTIMAGE2.5': 'gmicloud' },
      modelProviderPriority: { 'GPTIMAGE2.5': ['gmicloud', 'fal'] },
    });

    assert.equal(result.models.includes('GPTIMAGE2.5'), true);
    assert.equal(result.modelProviders["GPTIMAGE2.5"], 'fal');
    assert.deepEqual(result.modelProviderPriority["GPTIMAGE2.5"], ['fal']);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('Docker retains Qwen with validated OpenRouter provenance', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['openrouter'],
    models: ['QWEN3.8'],
    modelProviders: { 'QWEN3.8': 'openrouter' },
    modelProviderPriority: { 'QWEN3.8': ['alibabaCloud', 'openrouter', 'samsar'] },
  });
  assert.deepEqual(result.models, ['QWEN3.8']);
});

test('FAL runtime enrichment exposes Wan2.7 Pro, Happy Horse, and Seedance media actions', () => {
  clearEnv();
  process.env.FAL_API_KEY = 'test-key';

  const result = mergeRuntimeInferenceDeploymentAvailability({});

  assert.deepEqual(result.providers, ['fal']);
  assert.deepEqual(result.models, ['WAN2.7PRO', 'HAPPYWANI2V', 'HAPPYHORSEI2V', 'SEEDANCE2.0I2V', 'SEEDANCE2.5I2V', 'SEEDANCE2.5FLASHI2V', 'SEEDREAM', 'KLINGIMAGE4', 'KLINGIMGTOVID4', 'KLINGTXTTOVID4']);
  assert.deepEqual(result.actions, ['image', 'video']);
});

test('runtime Alibaba availability supplements a stale saved model filter', () => {
  clearEnv();
  process.env.ALIBABA_API_KEY = 'test-key';

  const models = filterModelsForDeploymentAvailability(
    [
      { value: 'VEO3.1I2V' },
      { value: 'HAPPYHORSEI2V' },
      { value: 'WAN2.7PRO' },
    ],
    {
      providers: ['openai'],
      models: ['gpt-6.2-astra'],
      actions: ['chat'],
    },
  );

  assert.deepEqual(models, [
    { value: 'HAPPYHORSEI2V' },
    { value: 'WAN2.7PRO' },
  ]);
});

test('runtime FAL availability supplements a stale saved image model filter', () => {
  clearEnv();
  process.env.FAL_API_KEY = 'test-key';

  const models = filterModelsForDeploymentAvailability(
    [
      { value: 'GPTIMAGE2.5' },
      { value: 'WAN2.7PRO' },
      { value: 'HAPPYHORSEI2V' },
    ],
    {
      providers: ['openai'],
      models: ['GPTIMAGE2.5'],
      actions: ['image'],
    },
  );

  assert.deepEqual(models, [
    { value: 'GPTIMAGE2.5' },
    { value: 'WAN2.7PRO' },
    { value: 'HAPPYHORSEI2V' },
  ]);
});

test('branched GPT reasoning variants share the physical deployment availability key', () => {
  clearEnv();
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  const models = [
    {
      value: 'gpt-6.2-astra',
      availabilityModel: 'gpt-6.2-astra',
    },
    {
      value: 'gpt-6.2-astra-xhigh',
      availabilityModel: 'gpt-6.2-astra',
    },
    {
      value: 'gemini-4-carbon',
      availabilityModel: 'gemini-4-carbon',
    },
  ];

  assert.deepEqual(filterModelsForDeploymentAvailability(models, {
    models: ['gpt-6.2-astra'],
  }), models.slice(0, 2));
});

test('missing availability fails closed only for standalone deployments', () => {
  clearEnv();
  const models = [{ value: 'GPTIMAGE2.5' }];
  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), models);

  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), []);
  assert.deepEqual(filterModelsForDeploymentAvailability(models, { models: [] }), []);
});

test('reads provider-selection metadata from the saved availability artifact', () => {
  clearEnv();
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-available-models-'));
  const filePath = path.join(tempDirectory, 'available-models.json');
  process.env.SAMSAR_AVAILABLE_MODELS_PATH = filePath;

  fs.writeFileSync(filePath, JSON.stringify({
    providers: ['alibabaCloud', 'fal'],
    models: ['QWEN3.8', 'WAN2.7PRO'],
    actions: ['chat', 'image'],
    modelProviders: {
      'QWEN3.8': 'alibabaCloud',
      'WAN2.7PRO': 'fal',
    },
    modelProviderPriority: {
      'QWEN3.8': ['alibabaCloud', 'samsar'],
      'WAN2.7PRO': ['alibabaCloud', 'fal', 'samsar'],
    },
  }));

  try {
    const result = readDeploymentAvailableModels();
    assert.deepEqual(result.modelProviders, {
      'QWEN3.8': 'alibabaCloud',
      'WAN2.7PRO': 'fal',
    });
    assert.deepEqual(result.modelProviderPriority, {
      'QWEN3.8': ['alibabaCloud', 'samsar'],
      'WAN2.7PRO': ['alibabaCloud', 'fal', 'samsar'],
    });
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('runtime enrichment preserves the installation default order separately from saved preferences', () => {
  clearEnv();
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-adapter-defaults-'));
  const preferencePath = path.join(tempDirectory, 'model-adapter-preferences.json');
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'docker';
  process.env.ALIBABA_API_KEY = 'configured';
  process.env.SAMSAR_API_KEY = 'configured';
  process.env.SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH = preferencePath;
  fs.writeFileSync(preferencePath, JSON.stringify({
    modelProviderPriority: {
      'QWEN3.8': ['samsar', 'alibabaCloud'],
    },
  }));

  try {
    const result = mergeRuntimeInferenceDeploymentAvailability({
      providers: ['alibabaCloud', 'samsar'],
      models: ['QWEN3.8'],
      modelProviders: { 'QWEN3.8': 'samsar' },
      modelProviderPriority: {
        'QWEN3.8': ['samsar', 'alibabaCloud', 'openrouter'],
      },
      defaultModelProviderPriority: {
        'QWEN3.8': ['alibabaCloud', 'openrouter', 'samsar'],
      },
    });

    assert.deepEqual(result.modelProviderPriority['QWEN3.8'], [
      'samsar',
      'alibabaCloud',
      'gmicloud',
      'openrouter',
    ]);
    assert.deepEqual(result.defaultModelProviderPriority['QWEN3.8'], [
      'alibabaCloud',
      'gmicloud',
      'samsar',
      'openrouter',
    ]);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});

test('Docker hides Wan2.7 Pro without an Alibaba, FAL, or Samsar credential', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  const models = [
    { value: 'GPTIMAGE2.5' },
    { value: 'WAN2.7PRO' },
  ];

  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), []);
  assert.deepEqual(filterModelsForDeploymentAvailability(models, { models: [] }), []);
  assert.deepEqual(filterModelsForDeploymentAvailability(models, {
    models: ['GPTIMAGE2.5', 'WAN2.7PRO'],
  }), [
    { value: 'GPTIMAGE2.5' },
  ]);

  process.env.FAL_API_KEY = 'test-key';
  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), [
    { value: 'WAN2.7PRO' },
  ]);
});

test('supported-model filtering exposes Qwen Image 3.0 Pro only for Alibaba PAYG', () => {
  clearEnv();
  const models = [
    { value: 'GPTIMAGE2.5' },
    { value: 'QWENIMAGE3PRO' },
  ];
  const staleAvailability = {
    providers: ['alibabaCloud'],
    models: ['GPTIMAGE2.5', 'QWENIMAGE3PRO'],
    actions: ['image'],
    modelProviders: { QWENIMAGE3PRO: 'alibabaCloud' },
    modelProviderPriority: { QWENIMAGE3PRO: ['alibabaCloud'] },
  };

  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), [
    { value: 'GPTIMAGE2.5' },
  ]);
  assert.deepEqual(
    filterModelsForDeploymentAvailability(models, staleAvailability),
    [{ value: 'GPTIMAGE2.5' }],
  );

  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED = 'true';
  process.env.ALIBABA_API_KEY = 'test-key';
  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), [
    { value: 'GPTIMAGE2.5' },
    { value: 'QWENIMAGE3PRO' },
  ]);

  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  process.env.SAMSAR_RUNTIME = 'docker';
  process.env.ALIBABA_API_KEY = 'test-key';
  assert.deepEqual(filterModelsForDeploymentAvailability(models, null), [
    { value: 'QWENIMAGE3PRO' },
  ]);
  assert.deepEqual(
    filterModelsForDeploymentAvailability(models, staleAvailability),
    models,
  );

  const planAvailability = {
    ...staleAvailability,
    providerEndpointTypes: { alibabaCloud: 'token_plan' },
  };
  assert.deepEqual(
    filterModelsForDeploymentAvailability(models, planAvailability),
    [{ value: 'GPTIMAGE2.5' }],
  );
  assert.deepEqual(
    filterModelsForDeploymentAvailability(
      [{ value: 'QWENIMAGE3PRO' }],
      {
        providers: ['alibabaCloud'],
        models: ['QWENIMAGE3PRO'],
        actions: ['image'],
        providerKeyTypes: { alibabaCloud: 'coding_plan' },
      },
    ),
    [],
  );
});


test('Kling 4 is discovered from fal credentials without reusing a GMI v3 route', () => {
  clearEnv();
  process.env.CURRENT_ENV = 'docker';
  process.env.FAL_API_KEY = 'test-key';
  const result = mergeRuntimeInferenceDeploymentAvailability({
    providers: ['fal', 'gmicloud'], models: ['KLINGIMGTOVID3PRO'],
    modelProviders: { KLINGIMGTOVID3PRO: 'gmicloud' },
  });
  assert.ok(result.models.includes('KLINGIMGTOVID4'));
  assert.equal(result.modelProviders.KLINGIMGTOVID4, 'fal');
  assert.deepEqual(result.modelProviderPriority.KLINGIMGTOVID4, ['fal']);
  delete process.env.FAL_API_KEY;
  assert.ok(!mergeRuntimeInferenceDeploymentAvailability({
    providers: ['gmicloud'], models: ['KLINGIMGTOVID3PRO'],
  }).models.includes('KLINGIMGTOVID4'));
});

test('standalone excludes disabled Samsar inference from defaults and saved routes while keeping media', (t) => {
  const originalEnv = process.env;
  t.after(() => { process.env = originalEnv; });
  process.env = {
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'false',
    SAMSAR_API_KEY: 'fixture',
    SAMSAR_AVAILABLE_MODELS_PATH: path.join(os.tmpdir(), 'missing-samsar-availability-' + process.pid),
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: path.join(os.tmpdir(), 'missing-samsar-priorities-' + process.pid),
  };

  const saved = {
    providers: ['samsar'],
    models: ['claude-fable-5.2', 'gpt-6.2-astra', 'HAPPYHORSEI2V'],
    modelProviders: { 'claude-fable-5.2': 'samsar', 'gpt-6.2-astra': 'samsar' },
    modelProviderPriority: { 'claude-fable-5.2': ['samsar', 'anthropic'], 'gpt-6.2-astra': ['samsar', 'openai'] },
    actions: ['chat', 'assistant', 'video'],
  };
  const unavailable = mergeRuntimeInferenceDeploymentAvailability(saved);
  assert.equal(getDefaultUserInferenceModel(), '');
  assert.ok(!unavailable.models.includes('claude-fable-5.2'));
  assert.ok(!unavailable.actions.includes('chat'));
  assert.ok(unavailable.models.includes('HAPPYHORSEI2V'));

  process.env.OPENAI_API_KEY = 'fixture';
  const openAIOnly = mergeRuntimeInferenceDeploymentAvailability(saved);
  assert.equal(getDefaultUserInferenceModel(), 'gpt-6.2-astra');
  assert.equal(openAIOnly.modelProviders['gpt-6.2-astra'], 'openai');
  assert.ok(!openAIOnly.modelProviderPriority['gpt-6.2-astra'].includes('samsar'));
  assert.ok(!openAIOnly.models.includes('claude-fable-5.2'));

  process.env.SAMSAR_EXTERNAL_INFERENCE_ENABLED = 'true';
  assert.equal(getDefaultUserInferenceModel(), 'claude-fable-5.2');
});
