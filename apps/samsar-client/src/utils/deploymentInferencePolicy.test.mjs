import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractDeploymentProviderEndpointTypes,
  extractDeploymentInferenceModelValues,
  filterOptionsForDeploymentInferenceModels,
  filterHostedInferenceModelOptions,
  formatDeploymentProviderLabel,
  getDeploymentInferenceAvailabilityModelValue,
  hasValidatedAlibabaQwenInference,
  inferGPT56SolEffortFromModelValue,
  labelOptionsForDeploymentInferenceProviders,
  normalizeDeploymentInferenceModelValue,
  normalizeDeploymentProviderKey,
  resolveAllowedInferenceModelOption,
} from './deploymentInferencePolicy.mjs';

const MODEL_OPTIONS = [
  { label: 'gpt-6.2-astra', value: 'gpt-6.2-astra' },
  { label: 'Claude Opus 5.5', value: 'claude-opus-5.5' },
  { label: 'Gemini 4 Carbon', value: 'gemini-4-carbon' },
  { label: 'Qwen 3.8 Max', value: 'QWEN3.8' },
  { label: 'Kimi K3', value: 'kimi-k3' },
];

test('hosted inference labels Qwen 3.8 Max for text and vision', () => {
  const hostedOptions = filterHostedInferenceModelOptions(MODEL_OPTIONS);
  assert.deepEqual(
    hostedOptions.map((option) => option.value),
    ['gpt-6.2-astra', 'claude-opus-5.5', 'gemini-4-carbon', 'QWEN3.8', 'kimi-k3'],
  );
  assert.equal(
    hostedOptions[3].label,
    'Qwen 3.8 Max',
  );
});

test('standalone exposes Qwen only with an explicit model and validated Alibaba provenance', () => {
  const validatedPayload = {
    deployment: {
      providers: ['alibabaCloud'],
      models: ['QWEN3.8'],
      modelProviders: { 'QWEN3.8': 'alibabaCloud' },
    },
  };

  assert.equal(hasValidatedAlibabaQwenInference(validatedPayload), true);
  assert.deepEqual(extractDeploymentInferenceModelValues(validatedPayload), ['QWEN3.8']);
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(MODEL_OPTIONS, {
      'QWEN3.8': 'alibabaCloud',
    }).find((option) => option.value === 'QWEN3.8').label,
    'Qwen 3.8 Max',
  );
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(MODEL_OPTIONS, {
      'QWEN3.8': 'alibabaCloud',
    }).find((option) => option.value === 'QWEN3.8').value,
    'QWEN3.8',
  );
  assert.deepEqual(
    extractDeploymentProviderEndpointTypes({
      deployment: { providerEndpointTypes: { alibabaCloud: 'token_plan' } },
    }),
    { alibabaCloud: 'token_plan' },
  );
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(
      MODEL_OPTIONS,
      { 'QWEN3.8': 'alibabaCloud' },
      { alibabaCloud: 'token_plan' },
    ).find((option) => option.value === 'QWEN3.8').label,
    'Qwen 3.8 Max',
  );

  const incompletePayloads = [
    { deployment: { providers: ['alibabaCloud'], modelProviders: { 'QWEN3.8': 'alibabaCloud' } } },
    { deployment: { models: ['QWEN3.8'], modelProviders: { 'QWEN3.8': 'alibabaCloud' } } },
    { deployment: { providers: ['alibabaCloud'], models: ['QWEN3.8'] } },
  ];

  incompletePayloads.forEach((payload) => {
    assert.equal(hasValidatedAlibabaQwenInference(payload), false);
    assert.equal(extractDeploymentInferenceModelValues(payload).includes('QWEN3.8'), false);
  });
});

test('provider fallbacks expose their configured inference models', () => {
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['samsar'] } }),
    ['gpt-6.2-astra', 'claude-opus-5.5', 'claude-fable-5.2', 'gpt-6.1-sol', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8', 'kimi-k3'],
  );
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(MODEL_OPTIONS, {
      'QWEN3.8': 'samsar',
    }).find((option) => option.value === 'QWEN3.8').label,
    'Qwen 3.8 Max',
  );
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['openai', 'googleCloud'] } }),
    ['gpt-6.2-astra', 'gpt-6.1-sol', 'gemini-4-carbon', 'gemini-4-neon'],
  );
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['alibabaCloud'] } }),
    [],
  );
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['gmicloud'] } }),
    ['QWEN3.8'],
  );
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(MODEL_OPTIONS, {
      'QWEN3.8': 'gmicloud',
    }).find((option) => option.value === 'QWEN3.8').label,
    'Qwen 3.8 Max',
  );
});

test('GMICloud and GenBlaze aliases normalize to the deployment provider', () => {
  assert.equal(normalizeDeploymentProviderKey('GMI Cloud'), 'gmicloud');
  assert.equal(normalizeDeploymentProviderKey('GenBlaze'), 'gmicloud');
  assert.equal(formatDeploymentProviderLabel('gmicloud'), 'GMICloud via GenBlaze');
  assert.equal(hasValidatedAlibabaQwenInference({
    deployment: {
      providers: ['gmicloud'],
      models: ['QWEN3.8'],
      modelProviders: { 'QWEN3.8': 'gmicloud' },
    },
  }), true);
});

test('modern GMICloud model catalogs stay authoritative while legacy envelopes retain Qwen', () => {
  assert.deepEqual(
    extractDeploymentInferenceModelValues({
      deployment: {
        providers: ['gmicloud'],
        models: ['gpt-6.2-astra'],
        modelProviders: { 'gpt-6.2-astra': 'gmicloud' },
      },
    }),
    ['gpt-6.2-astra'],
  );
  assert.deepEqual(
    extractDeploymentInferenceModelValues({
      deployment: { providers: ['gmicloud'], models: [] },
    }),
    [],
  );
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['gmicloud'] } }),
    ['QWEN3.8'],
  );
});

test('Kimi provider and model aliases resolve to the canonical top-level model', () => {
  assert.equal(normalizeDeploymentProviderKey('Moonshot AI'), 'kimi');
  assert.equal(normalizeDeploymentProviderKey('Kimi API'), 'kimi');
  assert.equal(normalizeDeploymentInferenceModelValue('KIMIK3'), 'kimi-k3');
  assert.equal(normalizeDeploymentInferenceModelValue('Moonshot K3'), 'kimi-k3');
  assert.deepEqual(
    extractDeploymentInferenceModelValues({ deployment: { providers: ['kimi'] } }),
    ['kimi-k3'],
  );
  assert.equal(
    resolveAllowedInferenceModelOption('KIMIK3', MODEL_OPTIONS)?.value,
    'kimi-k3',
  );
});

test('OpenRouter alone exposes every inference model with validated Qwen provenance', () => {
  const payload = {
    deployment: {
      providers: ['openrouter'],
      models: ['gpt-6.2-astra', 'gemini-4-carbon', 'QWEN3.8'],
      modelProviders: {
        'gpt-6.2-astra': 'openrouter',
        'gemini-4-carbon': 'openrouter',
        'QWEN3.8': 'openrouter',
      },
    },
  };
  assert.equal(hasValidatedAlibabaQwenInference(payload), true);
  assert.equal(
    labelOptionsForDeploymentInferenceProviders(MODEL_OPTIONS, {
      'QWEN3.8': 'openrouter',
    }).find((option) => option.value === 'QWEN3.8').label,
    'Qwen 3.8 Max',
  );
  assert.deepEqual(extractDeploymentInferenceModelValues(payload), [
    'gpt-6.2-astra',
    'gemini-4-carbon',
    'QWEN3.8',
    'gemini-4-neon',
    'claude-opus-5.5',
    'claude-fable-5.2',
    'gpt-6.1-sol',
  ]);
});

test('model preferences resolve against the allowed options without mutating canonical options', () => {
  const hostedOptions = filterHostedInferenceModelOptions(MODEL_OPTIONS);
  assert.equal(
    resolveAllowedInferenceModelOption('Qwen 3.8 Max', hostedOptions)?.value,
    'QWEN3.8',
  );
  assert.equal(
    resolveAllowedInferenceModelOption('QWEN3.8', hostedOptions)?.value,
    'QWEN3.8',
  );
  assert.equal(
    resolveAllowedInferenceModelOption('QWEN3.8', [{ label: 'Gemini', value: 'gemini-4-carbon' }])?.value,
    'gemini-4-carbon',
  );
  assert.equal(
    resolveAllowedInferenceModelOption('qwen-3.8', MODEL_OPTIONS)?.value,
    'QWEN3.8',
  );
  assert.equal(
    resolveAllowedInferenceModelOption('qwen/qwen3.8-max', MODEL_OPTIONS)?.value,
    'QWEN3.8',
  );
  assert.deepEqual(MODEL_OPTIONS.map((option) => option.value), [
    'gpt-6.2-astra',
    'claude-opus-5.5',
    'gemini-4-carbon',
    'QWEN3.8',
    'kimi-k3',
  ]);
});

test('an unset inference preference defaults to Claude and preserves explicit GPT choices', () => {
  const options = [...MODEL_OPTIONS, { value: 'claude-fable-5.2' }];
  assert.equal(resolveAllowedInferenceModelOption(undefined, options)?.value, 'claude-fable-5.2');
  assert.equal(resolveAllowedInferenceModelOption(undefined, MODEL_OPTIONS)?.value, 'gpt-6.2-astra');
  assert.equal(resolveAllowedInferenceModelOption('gpt-6.2-astra', MODEL_OPTIONS)?.value, 'gpt-6.2-astra');
  assert.equal(normalizeDeploymentInferenceModelValue('GPT5.6XHIGH'), 'gpt-6.2-astra');
});

test('legacy GPT 5.6 XHigh model values resolve to canonical Sol with separate effort', () => {
  for (const value of [
    'gpt-6.2-astra-xhigh',
    'GPT 6.2 Astra XHigh',
    'GPT 6.2 Astra Extra High',
    'GPT5.6XHIGH',
  ]) {
    assert.equal(
      normalizeDeploymentInferenceModelValue(value),
      'gpt-6.2-astra',
    );
    assert.equal(
      getDeploymentInferenceAvailabilityModelValue(value),
      'gpt-6.2-astra',
    );
  }

  assert.equal(
    normalizeDeploymentInferenceModelValue('GPT 6.2 Astra High'),
    'gpt-6.2-astra',
  );
  assert.equal(normalizeDeploymentInferenceModelValue('gpt-6.2-astra-unknown'), '');
  assert.equal(
    resolveAllowedInferenceModelOption('gpt-6.2-astra-xhigh', MODEL_OPTIONS)?.value,
    'gpt-6.2-astra',
  );
  assert.equal(
    resolveAllowedInferenceModelOption('gpt-6.2-astra', MODEL_OPTIONS)?.value,
    'gpt-6.2-astra',
  );

  assert.deepEqual(
    filterOptionsForDeploymentInferenceModels(MODEL_OPTIONS, ['gpt-6.2-astra'])
      .map((option) => option.value),
    ['gpt-6.2-astra'],
  );
});

test('GPT 6.2 Astra effort inference is exact and preserves legacy suffix intent', () => {
  assert.equal(inferGPT56SolEffortFromModelValue('gpt-6.2-astra'), 'high');
  assert.equal(inferGPT56SolEffortFromModelValue('gpt-6.2-astra-high'), 'high');
  assert.equal(inferGPT56SolEffortFromModelValue('GPT 6.2 Astra Extra High'), 'xhigh');
  assert.equal(inferGPT56SolEffortFromModelValue('gpt-6.2-astra-xhigh'), 'xhigh');

  for (const value of ['gpt-5.6-pro', 'gpt-5.6-preview', 'gpt-6.2-astrastice', 'gemini-xhigh']) {
    assert.equal(inferGPT56SolEffortFromModelValue(value), '');
  }
});


test('saved Argon choices resolve to Carbon without falling back to GPT', () => {
  for (const model of ['gemini-4-argon', 'Gemini 4 Argon', 'google/gemini-4-argon', 'gemini4argon']) {
    assert.equal(normalizeDeploymentInferenceModelValue(model), 'gemini-4-carbon');
  }
});

test('Gemini deployment filtering preserves separate Carbon and Neon choices and providers', () => {
  const options = [
    { value: 'gemini-4-carbon', label: 'Carbon' },
    { value: 'gemini-4-neon', label: 'Neon' },
  ];
  assert.deepEqual(filterOptionsForDeploymentInferenceModels(options, ['gemini-4-neon']), [options[1]]);
  assert.deepEqual(filterOptionsForDeploymentInferenceModels(options, ['gemini-4-carbon']), [options[0]]);
  assert.equal(resolveAllowedInferenceModelOption('google/gemini-4-neon', options).value, 'gemini-4-neon');
  assert.deepEqual(extractDeploymentInferenceModelValues({ deployment: { providers: ['googleCloud'] } }),
    ['gemini-4-carbon', 'gemini-4-neon']);
});
