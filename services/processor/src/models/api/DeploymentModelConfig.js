import { normalizeStoredGPTImageModelKey } from '../../consts/GPTImageModelKeys.js';
import fs from 'fs';
import { resolveGoogleGeminiTransport } from '../../inference/GoogleGeminiTransport.js';
import path from 'path';
import {
  isContainerRuntime,
  isStandaloneEdition,
} from '../../utils/EnvironmentUtils.js';
import {
  applyModelAdapterPreferencesToPriorityMap,
  normalizeModelAdapterModelKey,
  normalizeModelAdapterProviderKey,
  readModelAdapterPreferences,
} from './ModelAdapterPreferences.js';
import {
  QWEN_IMAGE_3_PRO_MODEL_KEY,
  isAlibabaQwenImage3ProAvailable,
  isAlibabaQwenImage3ProCredentialEligible,
} from '../../consts/DockerProviderPriority.js';

function getDefaultAvailableModelsPath() {
  const configuredPath = process.env.SAMSAR_AVAILABLE_MODELS_FILE ||
    process.env.SAMSAR_AVAILABLE_MODELS_PATH;
  if (configuredPath) return configuredPath;
  if (isContainerRuntime()) {
    return '/persistent/config/available-models.json';
  }
  return path.join(process.cwd(), 'runtime', 'config', 'available-models.json');
}

function normalizeStringList(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
    : [];
}

function normalizeStringMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) => (
        typeof key === 'string' && key.trim() && typeof item === 'string' && item.trim()
      ))
      .map(([key, item]) => [key.trim(), item.trim()]),
  );
}

function normalizeStringListMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => typeof key === 'string' && key.trim())
      .map(([key, item]) => [key.trim(), normalizeStringList(item).filter((provider) => (
        !['GPTIMAGE2.5', 'GPTIMAGE2.5EDIT', 'SEEDREAM', 'SEEDANCE2.5FLASHI2V'].includes(normalizeDeploymentModel(key)) ||
        normalizeDeploymentProvider(provider) !== 'gmicloud'
      ))]),
  );
}

function hasEnvCredential(...keys) {
  return keys.some((key) => typeof process.env[key] === 'string' && process.env[key].trim());
}

function isTruthyEnv(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function isSamsarInferenceDisabled() {
  return ['0', 'false', 'no', 'off'].includes(
    String(process.env.SAMSAR_EXTERNAL_INFERENCE_ENABLED || '').trim().toLowerCase(),
  );
}

function readRuntimeGenBlazeModelMappings(env = process.env) {
  if (!isTruthyEnv(env.SAMSAR_GENBLAZE_ENABLED)) {
    return {};
  }
  const catalogPath = String(env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH || '').trim();
  if (!catalogPath || !fs.existsSync(catalogPath)) {
    return {};
  }
  try {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    return catalog?.provider === 'gmicloud' &&
      catalog?.models &&
      typeof catalog.models === 'object' &&
      !Array.isArray(catalog.models)
      ? catalog.models
      : {};
  } catch {
    return {};
  }
}

function hasRuntimeGenBlazeRoute(modelMappings, model, modality, operation = 'chat.completions') {
  const normalizedModel = normalizeDeploymentModel(model);
  // Saved model selections may use old aliases, but a GenBlaze catalog
  // must use the exact current route accepted by the gateway.
  const requiredModelKey = {
    'GEMINI-4-CARBON': 'gemini-4-carbon',
    'GEMINI-4-NEON': 'gemini-4-neon',
    'GPT-6.2-ASTRA': 'gpt-6.2-astra',
  }[normalizedModel];
  const modelKey = requiredModelKey
    ? requiredModelKey
    : Object.keys(modelMappings || {}).find(
      (candidate) => normalizeDeploymentModel(candidate) === normalizedModel,
    );
  const route = modelKey ? modelMappings[modelKey]?.[modality] : null;
  return Boolean(
    route &&
    typeof route.modelId === 'string' &&
    route.modelId.trim() &&
    (!requiredModelKey ||
      route.modelId.trim().split('/').filter(Boolean).at(-1).toLowerCase() === requiredModelKey) &&
    (requiredModelKey === 'gpt-6.2-astra'
      ? route.operation === operation
      : !route.operation || route.operation === operation),
  );
}

function hasRuntimeGenBlazeInferenceModel(modelMappings, model) {
  return hasRuntimeGenBlazeRoute(modelMappings, model, 'text') &&
    hasRuntimeGenBlazeRoute(modelMappings, model, 'vision');
}

function hasRuntimeGenBlazeSeedanceVideoModel(modelMappings, model) {
  const normalizedModel = normalizeDeploymentModel(model);
  const expectedModelId = {
    'SEEDANCE2.0I2V': 'seedance-2-0-260128',
    'SEEDANCE2.5I2V': 'seedance-2-5-260628',
  }[normalizedModel];
  if (!expectedModelId) return false;
  const modelKey = Object.keys(modelMappings || {}).find(
    (candidate) => normalizeDeploymentModel(candidate) === normalizedModel,
  );
  const route = modelKey ? modelMappings[modelKey]?.video : null;
  return route?.modelId === expectedModelId &&
    route?.operation === 'video.generate';
}

function hasRuntimeGenBlazeModel(modelMappings, model, env = process.env) {
  const normalizedModel = normalizeDeploymentModel(model);
  // Legacy GMI image/video mappings cannot authorize a new Sunburst, Seedream
  // 5.5 or Seedance Flash request through an older upstream contract.
  if (['GPTIMAGE2.5', 'GPTIMAGE2.5EDIT', 'SEEDREAM', 'SEEDANCE2.5FLASHI2V'].includes(normalizedModel)) return false;
  if (['GPT-6.2-ASTRA', 'GEMINI-4-CARBON', 'QWEN3.8'].includes(normalizedModel)) {
    return hasRuntimeGenBlazeInferenceModel(modelMappings, normalizedModel);
  }

  const modelKey = Object.keys(modelMappings || {}).find(
    (candidate) => normalizeDeploymentModel(candidate) === normalizedModel,
  );
  const routes = modelKey ? modelMappings[modelKey] : null;
  return Boolean(
    routes &&
    typeof routes === 'object' &&
    Object.values(routes).some((route) => (
      route &&
      typeof route === 'object' &&
      typeof route.modelId === 'string' &&
      route.modelId.trim()
    )),
  );
}

export function hasRuntimeGenBlazeCatalogRoute(
  model,
  modality,
  operation,
  env = process.env,
) {
  return hasRuntimeGenBlazeRoute(
    readRuntimeGenBlazeModelMappings(env),
    model,
    modality,
    operation,
  );
}

function isDockerDeploymentRuntime() {
  return isStandaloneEdition();
}

function normalizeDeploymentProvider(value) {
  const normalized = typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    : '';

  if (['alibaba', 'alibabacloud', 'dashscope', 'qwen'].includes(normalized)) {
    return 'alibabaCloud';
  }

  if (['openrouter', 'openrouterai'].includes(normalized)) {
    return 'openrouter';
  }

  if (['gmi', 'gmicloud', 'genblaze'].includes(normalized)) {
    return 'gmicloud';
  }

  if (['kimi', 'kimik3', 'moonshot', 'moonshotai'].includes(normalized)) {
    return 'kimi';
  }

  return normalized;
}

function getProviderMetadataValue(metadata = {}, provider = '') {
  const entry = Object.entries(metadata).find(
    ([candidate]) => normalizeDeploymentProvider(candidate) === provider,
  );
  return typeof entry?.[1] === 'string' ? entry[1].trim().toLowerCase() : '';
}

function isAlibabaQwenImage3ProSavedCredentialEligible(availableModelConfig = {}) {
  return isAlibabaQwenImage3ProCredentialEligible({
    keyType: getProviderMetadataValue(
      normalizeStringMap(availableModelConfig?.providerKeyTypes),
      'alibabaCloud',
    ),
    endpointType: getProviderMetadataValue(
      normalizeStringMap(availableModelConfig?.providerEndpointTypes),
      'alibabaCloud',
    ),
  });
}

function normalizeDeploymentModel(value) {
  const normalized = String(normalizeStoredGPTImageModelKey(value) || '').trim().toUpperCase();
  if (['GEMINI4', 'GEMINI4CARBON', 'GEMINI4ARGON', 'GOOGLEGEMINI4', 'GOOGLEGEMINI4CARBON', 'GOOGLEGEMINI4ARGON'].includes(normalized.replace(/[^A-Z0-9]/g, ''))) return 'GEMINI-4-CARBON';
  if (['CLAUDEFABLE51', 'CLAUDEFABLE52'].includes(normalized.replace(/[^A-Z0-9]/g, '').replace(/(?:EXTRAHIGH|XHIGH|HIGH)$/, ''))) return 'CLAUDE-FABLE-5.2';
  if (['QWEN3.8', 'QWEN3.8-MAX'].includes(normalized)) {
    return 'QWEN3.8';
  }
  if (['KIMIK3', 'KIMI-K3', 'KIMI K3'].includes(normalized)) {
    return 'KIMIK3';
  }
  return normalized;
}

function findModelProvider(modelProviders = {}, modelKey = '') {
  const normalizedModelKey = normalizeDeploymentModel(modelKey);
  const entry = Object.entries(modelProviders).find(
    ([key]) => normalizeDeploymentModel(key) === normalizedModelKey,
  );
  return entry?.[1] || '';
}

function isSavedQwenSelectionAuthorized({ providers, models, modelProviders }) {
  if (!isDockerDeploymentRuntime()) {
    return false;
  }

  const hasQwenModel = models.some((model) => normalizeDeploymentModel(model) === 'QWEN3.8');
  const qwenProviders = new Set(['alibabaCloud', 'samsar', 'gmicloud', 'openrouter']);
  const availableProviders = new Set(providers.map(normalizeDeploymentProvider));
  const selectedProvider = normalizeDeploymentProvider(
    findModelProvider(modelProviders, 'QWEN3.8'),
  );

  return hasQwenModel && availableProviders.has(selectedProvider) && qwenProviders.has(selectedProvider);
}

function filterDeploymentScopedImageModels(models = [], availableModelConfig = null) {
  let filteredModels = models;
  if (isDockerDeploymentRuntime() && !hasEnvCredential(
    'ALIBABA_API_KEY',
    'DASHSCOPE_API_KEY',
    'ALIBABA_CLOUD_API_KEY',
    'QWEN_API_KEY',
    'FAL_API_KEY',
    'SAMSAR_API_KEY',
  )) {
    filteredModels = filteredModels.filter(
      (model) => String(model?.value || model?.key || '').toUpperCase() !== 'WAN2.7PRO',
    );
  }

  if (
    !isAlibabaQwenImage3ProAvailable() ||
    !isAlibabaQwenImage3ProSavedCredentialEligible(availableModelConfig)
  ) {
    filteredModels = filteredModels.filter(
      (model) => normalizeDeploymentModel(model?.value || model?.key) !== QWEN_IMAGE_3_PRO_MODEL_KEY,
    );
  }
  return filteredModels;
}

function appendUnique(target, values) {
  const seen = new Set(target);
  values.forEach((value) => {
    if (!seen.has(value)) {
      seen.add(value);
      target.push(value);
    }
  });
}

function hasGoogleInferenceCredential() {
  if (resolveGoogleGeminiTransport('gemini-4-carbon').kind === 'developer') return true;
  if (hasEnvCredential(
    'GOOGLE_APPLICATION_CREDENTIALS_JSON_B64',
    'GOOGLE_APPLICATION_CREDENTIALS_JSON',
    'GOOGLE_APPLICATION_CREDENTIALS',
  )) {
    return true;
  }
  return hasEnvCredential(
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_PROJECT_ID',
    'GCP_PROJECT',
    'GCLOUD_PROJECT',
    'PROJECT_ID',
  ) && hasEnvCredential('K_SERVICE', 'GAE_SERVICE', 'FUNCTION_TARGET', 'GCE_METADATA_HOST');
}

function mergeRuntimeInferenceProviderSelections(availability) {
  const hasOpenRouter = hasEnvCredential('OPENROUTER_API_KEY');
  const samsarDisabled = isSamsarInferenceDisabled();
  const gmiCloudModelMappings = readRuntimeGenBlazeModelMappings();
  const priorities = {
    'gpt-6.2-astra': ['openai', 'gmicloud', 'samsar', 'openrouter'],
    'claude-opus-5.5': ['anthropic', 'openrouter', 'samsar'],
    'claude-fable-5.2': ['anthropic', 'openrouter', 'samsar'],
    'gpt-6.1-sol': ['openai', 'openrouter', 'samsar'],
    'gemini-4-carbon': ['googleCloud', 'gmicloud', 'samsar', 'openrouter'],
    'gemini-4-neon': ['googleCloud', 'gmicloud', 'samsar', 'openrouter'],
    'QWEN3.8': ['alibabaCloud', 'gmicloud', 'samsar', 'openrouter'],
    KIMIK3: ['kimi', 'samsar'],
  };
  const configured = {
    openai: hasEnvCredential('OPENAI_API_KEY'),
    anthropic: hasEnvCredential('ANTHROPIC_API_KEY'),
    googleCloud: hasGoogleInferenceCredential(),
    alibabaCloud: hasEnvCredential(
      'ALIBABA_API_KEY',
      'DASHSCOPE_API_KEY',
      'ALIBABA_CLOUD_API_KEY',
      'QWEN_API_KEY',
    ),
    openrouter: hasOpenRouter,
    kimi: hasEnvCredential('KIMI_K3_API_KEY'),
    samsar: !samsarDisabled && hasEnvCredential('SAMSAR_API_KEY'),
  };
  const catalogProviders = new Set(availability.providers.map(normalizeDeploymentProvider));
  const isEnabled = (provider) => !samsarDisabled || normalizeDeploymentProvider(provider) !== 'samsar';

  for (const [model, canonicalPriority] of Object.entries(priorities)) {
    const providerPriority = canonicalPriority.filter(isEnabled);
    const configuredPriority = normalizeStringList(
      availability.modelProviderPriority?.[model],
    ).filter(isEnabled);
    const configuredDefaultPriority = normalizeStringList(
      availability.defaultModelProviderPriority?.[model],
    ).filter(isEnabled);
    // Persisted availability may contain the previous Samsar-before-GMICloud
    // default. Rebase GMICloud-capable inference models onto the current
    // hierarchy; the separate user preference file is applied afterwards and
    // can still override it intentionally.
    const useCanonicalPriority = providerPriority.includes('gmicloud');
    const effectivePriority = useCanonicalPriority
      ? [
        ...providerPriority,
        ...configuredPriority.filter((provider) => !providerPriority.includes(provider)),
      ]
      : [
        ...configuredPriority,
        ...providerPriority.filter((provider) => !configuredPriority.includes(provider)),
      ];
    const defaultPriority = useCanonicalPriority
      ? [
        ...providerPriority,
        ...configuredDefaultPriority.filter((provider) => !providerPriority.includes(provider)),
      ]
      : [
        ...configuredDefaultPriority,
        ...providerPriority.filter((provider) => !configuredDefaultPriority.includes(provider)),
      ];
    availability.defaultModelProviderPriority[model] = defaultPriority;
    let provider = effectivePriority.find((candidate) => (
      candidate === 'gmicloud'
        ? hasRuntimeGenBlazeInferenceModel(gmiCloudModelMappings, model)
        : configured[candidate]
    ));
    // A saved catalog can still name Samsar after external inference has been
    // disabled. Preserve any supported non-Samsar route reported by that catalog.
    if (!provider && samsarDisabled) {
      const savedProvider = normalizeDeploymentProvider(findModelProvider(availability.modelProviders, model));
      if (savedProvider === 'samsar' || (!savedProvider && catalogProviders.has('samsar'))) {
        provider = effectivePriority.find((candidate) => (
          providerPriority.includes(candidate) && candidate !== 'gmicloud' &&
          catalogProviders.has(normalizeDeploymentProvider(candidate))
        ));
        if (!provider) {
          const normalizedModel = normalizeDeploymentModel(model);
          availability.models = availability.models.filter((value) => normalizeDeploymentModel(value) !== normalizedModel);
          delete availability.modelProviders[model];
        }
      }
      if (availability.modelProviderPriority[model]) {
        availability.modelProviderPriority[model] = configuredPriority;
      }
    }
    if (!provider) continue;
    availability.modelProviders[model] = provider;
    availability.modelProviderPriority[model] = effectivePriority;
  }
}

function mergeRuntimeSeedanceProviderSelection(availability, modelMappings, model) {
  const configured = {
    gmicloud: hasRuntimeGenBlazeSeedanceVideoModel(modelMappings, model),
    samsar: isStandaloneEdition() && hasEnvCredential('SAMSAR_API_KEY'),
    fal: hasEnvCredential('FAL_API_KEY'),
  };
  const canonicalPriority = isStandaloneEdition()
    ? ['samsar', 'gmicloud', 'fal']
    : ['gmicloud'];
  const availablePriority = canonicalPriority.filter((provider) => configured[provider]);
  if (availablePriority.length === 0) return;

  appendUnique(availability.providers, availablePriority);
  appendUnique(availability.models, [model]);
  appendUnique(availability.actions, ['video']);
  availability.defaultModelProviderPriority[model] = [...canonicalPriority];
  availability.modelProviderPriority[model] = [...canonicalPriority];
  availability.modelProviders[model] = availablePriority[0];
}

function applyStandaloneModelAdapterPreferences(availability = {}) {
  if (!isStandaloneEdition()) {
    return availability;
  }

  const preferences = readModelAdapterPreferences();
  const defaultPriorityMap = availability.defaultModelProviderPriority ||
    availability.modelProviderPriority ||
    {};
  const reorderedDefaultPriorityMap = applyModelAdapterPreferencesToPriorityMap(
    defaultPriorityMap,
    preferences.modelProviderPriority,
  );
  const effectivePriorityMap = applyModelAdapterPreferencesToPriorityMap(
    availability.modelProviderPriority || {},
    {},
  );
  const configuredProviders = new Set(
    normalizeStringList(availability.providers)
      .map(normalizeModelAdapterProviderKey)
      .filter(Boolean),
  );
  const modelProviders = {
    ...(availability.modelProviders || {}),
  };
  const preferenceModelKeys = new Set(
    Object.keys(preferences.modelProviderPriority || {})
      .map(normalizeModelAdapterModelKey),
  );

  for (const rawPreferenceModelKey of preferenceModelKeys) {
    const matchingDefaultKey = Object.keys(reorderedDefaultPriorityMap).find(
      (candidate) => normalizeModelAdapterModelKey(candidate) === rawPreferenceModelKey,
    );
    if (!matchingDefaultKey) {
      continue;
    }
    const matchingEffectiveKey = Object.keys(effectivePriorityMap).find(
      (candidate) => normalizeModelAdapterModelKey(candidate) === rawPreferenceModelKey,
    ) || matchingDefaultKey;
    effectivePriorityMap[matchingEffectiveKey] =
      reorderedDefaultPriorityMap[matchingDefaultKey];
  }

  for (const [rawModelKey, priority] of Object.entries(effectivePriorityMap)) {
    const modelKey = normalizeModelAdapterModelKey(rawModelKey);
    if (!preferenceModelKeys.has(modelKey)) {
      continue;
    }
    const provider = priority.find((candidate) => configuredProviders.has(candidate));
    if (provider) {
      const matchingModelKey = Object.keys(modelProviders).find(
        (candidate) => normalizeModelAdapterModelKey(candidate) === modelKey,
      ) || rawModelKey;
      modelProviders[matchingModelKey] = provider;
    }
  }

  return {
    ...availability,
    modelProviders,
    modelProviderPriority: effectivePriorityMap,
    defaultModelProviderPriority: normalizeStringListMap(defaultPriorityMap),
    modelAdapterPreferencesUpdatedAt: preferences.updatedAt,
  };
}

function normalizeRuntimeInferenceModelKey(value) {
  const model = normalizeDeploymentModel(value);
  if (model === 'GEMINI-4-CARBON') return 'gemini-4-carbon';
  if (model === 'GEMINI-4-NEON') return 'gemini-4-neon';
  if (model === 'CLAUDE-FABLE-5.2') return 'claude-fable-5.2';
  return model === 'QWEN3.8' ? 'QWEN3.8' : normalizeStoredGPTImageModelKey(value);
}

export function mergeRuntimeInferenceDeploymentAvailability(value = {}) {
  const gmiCloudModelMappings = readRuntimeGenBlazeModelMappings();
  const exposeStandaloneProviderCapabilities = isStandaloneEdition();
  const configuredProviders = normalizeStringList(value?.providers);
  const configuredModels = [...new Set(
    normalizeStringList(value?.models).map((model) => (
      normalizeRuntimeInferenceModelKey(model)
    )),
  )];
  const modelProviders = Object.fromEntries(
    Object.entries(normalizeStringMap(value?.modelProviders)).map(([model, provider]) => [
      normalizeRuntimeInferenceModelKey(model),
      provider,
    ]),
  );
  const modelProviderPriority = Object.fromEntries(
    Object.entries(normalizeStringListMap(value?.modelProviderPriority)).map(([model, providers]) => [
      normalizeRuntimeInferenceModelKey(model),
      providers,
    ]),
  );
  const defaultModelProviderPriority = Object.fromEntries(
    Object.entries(normalizeStringListMap(
      value?.defaultModelProviderPriority || value?.modelProviderPriority,
    )).map(([model, providers]) => [
      normalizeRuntimeInferenceModelKey(model),
      providers,
    ]),
  );
  const providerKeyTypes = normalizeStringMap(value?.providerKeyTypes);
  const providerEndpointTypes = normalizeStringMap(value?.providerEndpointTypes);
  const qwenImage3ProAvailable = isAlibabaQwenImage3ProAvailable() &&
    isAlibabaQwenImage3ProCredentialEligible({
      keyType: getProviderMetadataValue(providerKeyTypes, 'alibabaCloud'),
      endpointType: getProviderMetadataValue(providerEndpointTypes, 'alibabaCloud'),
    });
  const qwenAuthorized = isSavedQwenSelectionAuthorized({
    providers: configuredProviders,
    models: configuredModels,
    modelProviders,
  });
  const configuredProviderSet = new Set(
    configuredProviders.map(normalizeDeploymentProvider).filter(Boolean),
  );
  const findSavedModelPriority = (model) => {
    const normalizedModel = normalizeDeploymentModel(model);
    const entry = Object.entries(modelProviderPriority).find(
      ([candidate]) => normalizeDeploymentModel(candidate) === normalizedModel,
    );
    return entry || null;
  };
  const hasAuthorizedSavedModel = (model) => {
    const normalizedModel = normalizeDeploymentModel(model);
    const selectedProvider = normalizeDeploymentProvider(
      findModelProvider(modelProviders, normalizedModel),
    );
    if (selectedProvider !== 'gmicloud') return true;
    if (hasRuntimeGenBlazeModel(gmiCloudModelMappings, normalizedModel)) {
      return true;
    }

    // A stale or credential-scoped GMICloud catalog must not remove a model
    // supplied by another enabled adapter. Continue through the configured
    // per-model priority and promote the first compatible fallback instead.
    const priorityEntry = findSavedModelPriority(normalizedModel);
    const fallbackProvider = normalizeStringList(priorityEntry?.[1])
      .map(normalizeDeploymentProvider)
      .find((provider) => provider !== 'gmicloud' && configuredProviderSet.has(provider));
    if (!fallbackProvider) {
      return false;
    }

    const modelProviderKey = Object.keys(modelProviders).find(
      (candidate) => normalizeDeploymentModel(candidate) === normalizedModel,
    ) || model;
    modelProviders[modelProviderKey] = fallbackProvider;
    if (priorityEntry) {
      modelProviderPriority[priorityEntry[0]] = priorityEntry[1].filter(
        (provider) => normalizeDeploymentProvider(provider) !== 'gmicloud',
      );
    }
    const defaultPriorityEntry = Object.entries(defaultModelProviderPriority).find(
      ([candidate]) => normalizeDeploymentModel(candidate) === normalizedModel,
    );
    if (defaultPriorityEntry) {
      defaultModelProviderPriority[defaultPriorityEntry[0]] =
        defaultPriorityEntry[1].filter(
          (provider) => normalizeDeploymentProvider(provider) !== 'gmicloud',
        );
    }
    return true;
  };
  const merged = {
    providers: configuredProviders,
    models: configuredModels.filter(
      (model) => (
        (normalizeDeploymentModel(model) !== 'QWEN3.8' || qwenAuthorized) &&
        (normalizeDeploymentModel(model) !== QWEN_IMAGE_3_PRO_MODEL_KEY || qwenImage3ProAvailable) &&
        hasAuthorizedSavedModel(model)
      ),
    ),
    actions: normalizeStringList(value?.actions),
    modelProviders,
    modelProviderPriority,
    defaultModelProviderPriority,
    providerKeyTypes,
    providerEndpointTypes,
    audio: value?.audio || null,
  };

  if (hasEnvCredential('ALIBABA_API_KEY', 'DASHSCOPE_API_KEY', 'ALIBABA_CLOUD_API_KEY', 'QWEN_API_KEY')) {
    appendUnique(merged.providers, ['alibabaCloud']);
    appendUnique(merged.models, ['QWEN3.8', 'HAPPYWANI2V', 'HAPPYHORSEI2V', 'WAN2.7PRO']);
    appendUnique(merged.actions, ['chat', 'assistant', 'image', 'video']);
    const keyType = String(process.env.ALIBABA_API_KEY_TYPE || '').trim();
    const endpointType = String(process.env.ALIBABA_API_ENDPOINT_TYPE || '').trim();
    if (keyType) merged.providerKeyTypes.alibabaCloud = keyType;
    if (endpointType) merged.providerEndpointTypes.alibabaCloud = endpointType;
  }

  if (qwenImage3ProAvailable) {
    appendUnique(merged.providers, ['alibabaCloud']);
    appendUnique(merged.models, [QWEN_IMAGE_3_PRO_MODEL_KEY]);
    appendUnique(merged.actions, ['image']);
    merged.modelProviders[QWEN_IMAGE_3_PRO_MODEL_KEY] = 'alibabaCloud';
    merged.modelProviderPriority[QWEN_IMAGE_3_PRO_MODEL_KEY] = ['alibabaCloud'];
    merged.defaultModelProviderPriority[QWEN_IMAGE_3_PRO_MODEL_KEY] = ['alibabaCloud'];
  } else {
    for (const modelMap of [
      merged.modelProviders,
      merged.modelProviderPriority,
      merged.defaultModelProviderPriority,
    ]) {
      for (const modelKey of Object.keys(modelMap)) {
        if (normalizeDeploymentModel(modelKey) === QWEN_IMAGE_3_PRO_MODEL_KEY) {
          delete modelMap[modelKey];
        }
      }
    }
  }

  if (hasEnvCredential('ANTHROPIC_API_KEY')) {
    appendUnique(merged.providers, ['anthropic']);
    appendUnique(merged.models, ['claude-opus-5.5', 'claude-fable-5.2']);
    appendUnique(merged.actions, ['chat', 'assistant']);
  }

  if (hasEnvCredential('OPENAI_API_KEY')) {
    appendUnique(merged.providers, ['openai']);
    appendUnique(merged.models, ['gpt-6.2-astra', 'gpt-6.1-sol']);
    appendUnique(merged.actions, ['chat', 'assistant']);
    if (exposeStandaloneProviderCapabilities) {
      appendUnique(merged.models, ['GPTIMAGE2.5']);
      appendUnique(merged.actions, ['image']);
    }
  }

  if (hasGoogleInferenceCredential()) {
    appendUnique(merged.providers, ['googleCloud']);
    appendUnique(merged.models, ['gemini-4-carbon', 'gemini-4-neon']);
    appendUnique(merged.actions, ['chat', 'assistant']);
    if (exposeStandaloneProviderCapabilities) {
      appendUnique(merged.models, ['VEO3.1I2V', 'VEO3.1I2VFAST']);
      appendUnique(merged.actions, ['video']);
    }
  }

  if (hasEnvCredential('KIMI_K3_API_KEY')) {
    appendUnique(merged.providers, ['kimi']);
    appendUnique(merged.models, ['KIMIK3']);
    appendUnique(merged.actions, ['chat', 'assistant']);
  }

  if (hasEnvCredential('FAL_API_KEY')) {
    appendUnique(merged.providers, ['fal']);
    appendUnique(merged.models, ['WAN2.7PRO', 'HAPPYWANI2V', 'HAPPYHORSEI2V', 'SEEDANCE2.0I2V', 'SEEDANCE2.5I2V', 'SEEDANCE2.5FLASHI2V', 'SEEDREAM', 'KLINGIMAGE4']);
    appendUnique(merged.actions, ['image', 'video']);
    if (exposeStandaloneProviderCapabilities) {
      appendUnique(merged.models, ['NANOBANANAPRO']);
    }
  }

  if (hasEnvCredential('SAMSAR_API_KEY')) {
    appendUnique(merged.providers, ['samsar']);
    if (!isSamsarInferenceDisabled()) {
      appendUnique(merged.models, ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8', 'KIMIK3']);
      appendUnique(merged.actions, ['chat', 'assistant']);
    }
    appendUnique(merged.models, ['HAPPYHORSEI2V', 'WAN2.7PRO', 'KLINGIMAGE4']);
    appendUnique(merged.actions, ['image', 'video']);
    if (exposeStandaloneProviderCapabilities) {
      appendUnique(merged.models, ['GPTIMAGE2.5', 'VEO3.1I2V']);
    }
  }

  const runtimeGenBlazeInferenceModels = [
    'gpt-6.2-astra',
    'gemini-4-carbon',
    'gemini-4-neon',
    'QWEN3.8',
  ].filter((model) => hasRuntimeGenBlazeInferenceModel(gmiCloudModelMappings, model));
  if (runtimeGenBlazeInferenceModels.length > 0) {
    appendUnique(merged.providers, ['gmicloud']);
    appendUnique(merged.models, runtimeGenBlazeInferenceModels);
    appendUnique(merged.actions, ['chat', 'assistant']);
  }

  if (hasEnvCredential('OPENROUTER_API_KEY')) {
    appendUnique(merged.providers, ['openrouter']);
    appendUnique(merged.models, ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8']);
    appendUnique(merged.actions, ['chat', 'assistant']);
  }

  for (const model of ['SEEDANCE2.0I2V', 'SEEDANCE2.5I2V']) {
    mergeRuntimeSeedanceProviderSelection(merged, gmiCloudModelMappings, model);
  }

  // Latest Seedream and Seedance Flash have different upstream contracts from
  // the saved GMI 5.0 / standard-2.5 mappings. Keep those historical mappings
  // out of new request availability without changing accepted worker jobs.
  for (const [model, action] of [['SEEDREAM', 'image'], ['SEEDANCE2.5FLASHI2V', 'video'], ['KLINGIMAGE4', 'image']]) {
    const canonicalPriority = isStandaloneEdition() ? ['samsar', 'fal'] : ['fal', 'samsar'];
    const savedProvider = normalizeDeploymentProvider(findModelProvider(merged.modelProviders, model));
    const savedPriority = Object.entries(merged.modelProviderPriority).find(
      ([candidate]) => normalizeDeploymentModel(candidate) === model,
    )?.[1] || [];
    const availablePriority = canonicalPriority.filter((provider) => (
      (provider === 'fal' ? hasEnvCredential('FAL_API_KEY') : hasEnvCredential('SAMSAR_API_KEY')) ||
      (configuredProviderSet.has(provider) && (savedProvider === provider || savedPriority.includes(provider)))
    ));
    if (availablePriority.length > 0) {
      appendUnique(merged.providers, availablePriority);
      appendUnique(merged.models, [model]);
      appendUnique(merged.actions, [action]);
      merged.modelProviders[model] = availablePriority[0];
      merged.modelProviderPriority[model] = [...availablePriority];
      merged.defaultModelProviderPriority[model] = [...availablePriority];
    } else {
      merged.models = merged.models.filter((candidate) => normalizeDeploymentModel(candidate) !== model);
      for (const modelMap of [merged.modelProviders, merged.modelProviderPriority, merged.defaultModelProviderPriority]) {
        for (const key of Object.keys(modelMap)) if (normalizeDeploymentModel(key) === model) delete modelMap[key];
      }
    }
  }

  for (const [model, provider] of Object.entries(merged.modelProviders)) {
    if (normalizeDeploymentProvider(provider) !== 'gmicloud') {
      continue;
    }
    const normalizedModel = normalizeDeploymentModel(model);
    const hasAuthorizedGmiCloudRoute = hasRuntimeGenBlazeModel(
      gmiCloudModelMappings,
      normalizedModel,
    );
    if (!hasAuthorizedGmiCloudRoute) {
      delete merged.modelProviders[model];
    }
  }
  mergeRuntimeInferenceProviderSelections(merged);
  const inferenceModels = new Set([
    normalizeDeploymentModel('gpt-6.2-astra'),
    normalizeDeploymentModel('claude-opus-5.5'),
    normalizeDeploymentModel('claude-fable-5.2'),
    normalizeDeploymentModel('gpt-6.1-sol'),
    normalizeDeploymentModel('gemini-4-carbon'),
    normalizeDeploymentModel('gemini-4-neon'),
    normalizeDeploymentModel('QWEN3.8'),
    normalizeDeploymentModel('KIMIK3'),
  ]);
  if (!merged.models.some((model) => inferenceModels.has(normalizeDeploymentModel(model)))) {
    merged.actions = merged.actions.filter(
      (action) => action !== 'chat' && action !== 'assistant',
    );
  }

  const happyWanPriority = isStandaloneEdition() ? ['alibabaCloud', 'fal'] : ['alibabaCloud'];
  const happyWanProviders = happyWanPriority.filter(provider => {
    const hasKey = provider === 'fal' ? hasEnvCredential('FAL_API_KEY')
      : hasEnvCredential('ALIBABA_API_KEY', 'DASHSCOPE_API_KEY', 'ALIBABA_CLOUD_API_KEY', 'QWEN_API_KEY');
    return hasKey || (merged.providers.includes(provider) && (
      merged.modelProviders.HAPPYWANI2V === provider || merged.modelProviderPriority.HAPPYWANI2V?.includes(provider)
    ));
  });
  if (happyWanProviders.length) {
    appendUnique(merged.models, ['HAPPYWANI2V']);
    appendUnique(merged.actions, ['video']);
    merged.modelProviders.HAPPYWANI2V = happyWanProviders[0];
    merged.modelProviderPriority.HAPPYWANI2V = [...happyWanProviders];
    merged.defaultModelProviderPriority.HAPPYWANI2V = [...happyWanProviders];
  } else if (isStandaloneEdition() && merged.providers.length) {
    merged.models = merged.models.filter(model => model !== 'HAPPYWANI2V');
  }

  // Kling 4 has a new fal contract. A saved GMI v3 mapping cannot authorize it.
  const klingProviders = [
    ...(hasEnvCredential('FAL_API_KEY') ? ['fal'] : []),
    ...(hasEnvCredential('SAMSAR_API_KEY') ? ['samsar'] : []),
  ];
  if (klingProviders.length > 0) {
    appendUnique(merged.models, ['KLINGIMGTOVID4', 'KLINGTXTTOVID4']);
    appendUnique(merged.actions, ['video']);
    for (const model of ['KLINGIMGTOVID4', 'KLINGTXTTOVID4']) {
      merged.modelProviders[model] = klingProviders[0];
      merged.modelProviderPriority[model] = [...klingProviders];
      merged.defaultModelProviderPriority[model] = [...klingProviders];
    }
  }

  return applyStandaloneModelAdapterPreferences(merged);
}

function normalizeDeploymentAudioAvailability(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      providers: [],
      ttsProviders: [],
      musicProviders: [],
      soundEffectProviders: [],
      allowAllTtsSpeakers: false,
      allowAllMusicProviders: false,
      source: null,
    };
  }

  return {
    providers: normalizeStringList(value.providers),
    ttsProviders: normalizeStringList(value.ttsProviders),
    musicProviders: normalizeStringList(value.musicProviders),
    soundEffectProviders: normalizeStringList(value.soundEffectProviders),
    allowAllTtsSpeakers: value.allowAllTtsSpeakers === true,
    allowAllMusicProviders: value.allowAllMusicProviders === true,
    source: typeof value.source === 'string' && value.source.trim() ? value.source.trim() : null,
  };
}

export function readDeploymentAvailableModels() {
  const filePath = process.env.SAMSAR_AVAILABLE_MODELS_PATH || getDefaultAvailableModelsPath();
  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const models = normalizeStringList(parsed?.models);
    const actions = normalizeStringList(parsed?.actions);
    const providers = normalizeStringList(parsed?.providers);
    const modelProviders = normalizeStringMap(parsed?.modelProviders);
    const modelProviderPriority = normalizeStringListMap(parsed?.modelProviderPriority);
    const providerKeyTypes = normalizeStringMap(parsed?.providerKeyTypes);
    const providerEndpointTypes = normalizeStringMap(parsed?.providerEndpointTypes);
    const audio = normalizeDeploymentAudioAvailability(parsed?.audio);

    return applyStandaloneModelAdapterPreferences({
      providers,
      models,
      actions,
      modelProviders,
      modelProviderPriority,
      defaultModelProviderPriority: modelProviderPriority,
      providerKeyTypes,
      providerEndpointTypes,
      audio,
      filePath,
    });
  } catch (error) {
    console.error('[deployment_model_config] failed to read available models file', {
      filePath,
      message: error?.message || error,
    });
    return null;
  }
}

export function filterModelsForDeploymentAvailability(models = [], availableModelConfig = readDeploymentAvailableModels()) {
  if (!availableModelConfig || !Array.isArray(availableModelConfig.models)) {
    if (!isStandaloneEdition()) {
      return filterDeploymentScopedImageModels(models, availableModelConfig);
    }

    // A standalone install may have valid runtime credentials even when its
    // persisted availability file has not been written yet. Discover those
    // adapters from an empty configuration, while still failing closed below
    // when neither saved nor runtime availability exists.
    availableModelConfig = {};
  }

  const runtimeAvailability = mergeRuntimeInferenceDeploymentAvailability(availableModelConfig);
  if (runtimeAvailability.models.length === 0) {
    if (isStandaloneEdition()) {
      return [];
    }
    return filterDeploymentScopedImageModels(models, availableModelConfig);
  }
  const available = new Set(runtimeAvailability.models.map(normalizeDeploymentModel));
  return filterDeploymentScopedImageModels(
    models.filter(
      (model) => available.has(normalizeDeploymentModel(
        model?.availabilityModel || model?.value || model?.key,
      )),
    ),
    availableModelConfig,
  );
}
