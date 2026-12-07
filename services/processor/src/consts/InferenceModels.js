import { normalizeReasoningModel, getReasoningModelBase, isGPTModel, isClaudeModel, resolveInferenceEffort } from '../inference/ReasoningModels.js';
import { isStandaloneEdition } from '../utils/EnvironmentUtils.js';
import { filterModelsForDeploymentAvailability } from '../models/api/DeploymentModelConfig.js';

export const INFERENCE_MODELS = Object.freeze({
  Inference: 'gpt-6.2-astra',
  BranchedInferenceExtraHigh: 'gpt-6.2-astra-xhigh',
  PublicationMetadata: 'gpt-6.2-astra',
});

export const INFERENCE_REASONING_EFFORTS = Object.freeze({
  Inference: 'high',
  BranchedInferenceExtraHigh: 'xhigh',
  PublicationMetadata: 'xhigh',
});

export const INFERENCE_REASONING_EFFORT_VALUES = Object.freeze([
  INFERENCE_REASONING_EFFORTS.Inference,
  INFERENCE_REASONING_EFFORTS.BranchedInferenceExtraHigh,
]);

export const INFERENCE_MODEL_KEYS = Object.freeze({
  GPT_56_SOL: INFERENCE_MODELS.Inference,
  GPT_56_SOL_XHIGH: INFERENCE_MODELS.BranchedInferenceExtraHigh,
  GEMINI_4_CARBON: 'gemini-4-carbon',
  GEMINI_4_NEON: 'gemini-4-neon',
  QWEN_38: 'QWEN3.8',
  KIMI_K3: 'kimi-k3',
  CLAUDE_OPUS_55: 'claude-opus-5.5',
  CLAUDE_FABLE_52: 'claude-fable-5.2',
  GPT_61_SOL: 'gpt-6.1-sol',
});

export const INFERENCE_PROVIDER_MODEL_KEYS = Object.freeze({
  [INFERENCE_MODEL_KEYS.GPT_56_SOL]: INFERENCE_MODELS.Inference,
  [INFERENCE_MODEL_KEYS.GPT_56_SOL_XHIGH]: INFERENCE_MODELS.Inference,
  [INFERENCE_MODEL_KEYS.GEMINI_4_CARBON]: 'gemini-4-carbon',
  [INFERENCE_MODEL_KEYS.GEMINI_4_NEON]: 'gemini-4-neon',
  [INFERENCE_MODEL_KEYS.QWEN_38]: 'qwen3.8-max',
  [INFERENCE_MODEL_KEYS.KIMI_K3]: 'kimi-k3',
  [INFERENCE_MODEL_KEYS.CLAUDE_OPUS_55]: 'claude-opus-5-5',
  [INFERENCE_MODEL_KEYS.CLAUDE_FABLE_52]: 'claude-fable-5-2',
  [INFERENCE_MODEL_KEYS.GPT_61_SOL]: 'gpt-6.1-sol',
});

export const DEFAULT_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.CLAUDE_FABLE_52;
export const DEFAULT_USER_INFERENCE_MODEL = DEFAULT_INFERENCE_MODEL;
export const GPT_56_SOL_XHIGH_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.GPT_56_SOL_XHIGH;
export const GPT_56_SOL_REASONING_EFFORT = INFERENCE_REASONING_EFFORTS.Inference;
export const PUBLICATION_METADATA_INFERENCE_SETTINGS = Object.freeze({
  model: INFERENCE_MODELS.PublicationMetadata,
  reasoning: Object.freeze({
    effort: INFERENCE_REASONING_EFFORTS.PublicationMetadata,
  }),
});

export function getPublicationMetadataInferenceSettings(value) {
  const inferenceModel = normalizeInferenceModel(value);

  if (!isOpenAIInferenceModel(inferenceModel)) {
    return { model: inferenceModel };
  }

  return getReasoningModelBase(inferenceModel) === 'gpt-6.1-sol'
    ? { model: 'gpt-6.1-sol', reasoning: { effort: INFERENCE_REASONING_EFFORTS.PublicationMetadata } }
    : PUBLICATION_METADATA_INFERENCE_SETTINGS;
}

export const GEMINI_4_CARBON_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.GEMINI_4_CARBON;
export const GEMINI_4_NEON_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.GEMINI_4_NEON;
export const DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL =
  INFERENCE_PROVIDER_MODEL_KEYS[GEMINI_4_CARBON_INFERENCE_MODEL];
export const QWEN_38_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.QWEN_38;
export const QWEN_38_MAX_MODEL = INFERENCE_PROVIDER_MODEL_KEYS[QWEN_38_INFERENCE_MODEL];
export const ALIBABA_QWEN_MODEL_ENV = 'ALIBABA_QWEN_MODEL';
export const ALIBABA_QWEN_TEXT_MODEL_ENV = 'ALIBABA_QWEN_TEXT_MODEL';
export const KIMI_K3_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.KIMI_K3;
export const CLAUDE_OPUS_55_INFERENCE_MODEL = INFERENCE_MODEL_KEYS.CLAUDE_OPUS_55;
export const KIMI_K3_PROVIDER_MODEL =
  INFERENCE_PROVIDER_MODEL_KEYS[KIMI_K3_INFERENCE_MODEL];

export const SUPPORTED_INFERENCE_MODEL_VALUES = Object.freeze([
  INFERENCE_MODEL_KEYS.GPT_56_SOL,
  GPT_56_SOL_XHIGH_INFERENCE_MODEL,
  GEMINI_4_CARBON_INFERENCE_MODEL,
  GEMINI_4_NEON_INFERENCE_MODEL,
  QWEN_38_INFERENCE_MODEL,
  KIMI_K3_INFERENCE_MODEL,
  CLAUDE_OPUS_55_INFERENCE_MODEL,
  'claude-opus-5.5-xhigh',
  'claude-fable-5.2',
  'claude-fable-5.2-xhigh',
  'gpt-6.1-sol',
  'gpt-6.1-sol-xhigh',
]);

export const INFERENCE_MODEL_OPTIONS = Object.freeze([
  Object.freeze({
    label: 'GPT 6.2 Astra High',
    value: INFERENCE_MODEL_KEYS.GPT_56_SOL,
    providerModel: INFERENCE_MODELS.Inference,
    availabilityModel: INFERENCE_MODELS.Inference,
    reasoningEffort: INFERENCE_REASONING_EFFORTS.Inference,
    isBranchedInferenceModel: true,
  }),
  Object.freeze({
    label: 'GPT 6.2 Astra Extra High',
    value: GPT_56_SOL_XHIGH_INFERENCE_MODEL,
    providerModel: INFERENCE_MODELS.Inference,
    availabilityModel: INFERENCE_MODELS.Inference,
    reasoningEffort: INFERENCE_REASONING_EFFORTS.BranchedInferenceExtraHigh,
    isBranchedInferenceModel: true,
    exposeInCatalog: false,
  }),
  Object.freeze({
    label: 'Gemini 4 Carbon High',
    value: GEMINI_4_CARBON_INFERENCE_MODEL,
    providerModel: DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL,
    availabilityModel: GEMINI_4_CARBON_INFERENCE_MODEL,
    isBranchedInferenceModel: false,
  }),
  Object.freeze({
    label: 'Gemini 4 Neon High',
    value: GEMINI_4_NEON_INFERENCE_MODEL,
    providerModel: INFERENCE_PROVIDER_MODEL_KEYS[GEMINI_4_NEON_INFERENCE_MODEL],
    availabilityModel: GEMINI_4_NEON_INFERENCE_MODEL,
    isBranchedInferenceModel: false,
  }),
  Object.freeze({
    label: 'Qwen 3.8 Max',
    value: QWEN_38_INFERENCE_MODEL,
    providerModel: QWEN_38_MAX_MODEL,
    availabilityModel: QWEN_38_INFERENCE_MODEL,
    isBranchedInferenceModel: false,
  }),
  Object.freeze({
    label: 'Kimi K3',
    value: KIMI_K3_INFERENCE_MODEL,
    providerModel: KIMI_K3_PROVIDER_MODEL,
    availabilityModel: KIMI_K3_INFERENCE_MODEL,
    isBranchedInferenceModel: false,
  }),
  Object.freeze({
    label: 'Claude Opus 5.5',
    value: CLAUDE_OPUS_55_INFERENCE_MODEL,
    providerModel: INFERENCE_PROVIDER_MODEL_KEYS[CLAUDE_OPUS_55_INFERENCE_MODEL],
    availabilityModel: CLAUDE_OPUS_55_INFERENCE_MODEL,
    isBranchedInferenceModel: true,
  }),
  Object.freeze({ label: 'GPT 6.1 Sol High', value: 'gpt-6.1-sol',
    providerModel: 'gpt-6.1-sol', availabilityModel: 'gpt-6.1-sol', reasoningEffort: 'high',
    isBranchedInferenceModel: true, }),
  Object.freeze({ label: 'GPT 6.1 Sol XHigh', value: 'gpt-6.1-sol-xhigh',
    providerModel: 'gpt-6.1-sol', availabilityModel: 'gpt-6.1-sol', reasoningEffort: 'xhigh',
    isBranchedInferenceModel: true, exposeInCatalog: false, }),
  Object.freeze({ label: 'Claude Fable 5.2 High', value: 'claude-fable-5.2',
    providerModel: 'claude-fable-5-2', availabilityModel: 'claude-fable-5.2', reasoningEffort: 'high',
    isBranchedInferenceModel: true, }),
  Object.freeze({ label: 'Claude Fable 5.2 XHigh', value: 'claude-fable-5.2-xhigh',
    providerModel: 'claude-fable-5-2', availabilityModel: 'claude-fable-5.2', reasoningEffort: 'xhigh',
    isBranchedInferenceModel: true, exposeInCatalog: false, }),
  Object.freeze({ label: 'Claude Opus 5.5 XHigh', value: 'claude-opus-5.5-xhigh',
    providerModel: 'claude-opus-5-5', availabilityModel: 'claude-opus-5.5', reasoningEffort: 'xhigh',
    isBranchedInferenceModel: true, exposeInCatalog: false, }),
]);

const CONFIGURED_OPENAI_INFERENCE_MODELS = new Set(Object.values(INFERENCE_MODELS));

const GPT_56_SOL_ALIAS_TOKENS = new Set([
  'GPT56',
  'GPT6',
  'GPT56SOL',
  'GPT6ASTRA',
  'GPT56HIGH',
  'GPT6HIGH',
  'GPT56SOLHIGH',
  'GPT6ASTRAHIGH',
]);

const GPT_56_SOL_XHIGH_ALIAS_TOKENS = new Set([
  'GPT56XHIGH',
  'GPT6XHIGH',
  'GPT56SOLXHIGH',
  'GPT6ASTRAXHIGH',
  'GPT56EXTRAHIGH',
  'GPT6EXTRAHIGH',
  'GPT56SOLEXTRAHIGH',
  'GPT6ASTRAEXTRAHIGH',
]);

const GEMINI_4_CARBON_ALIASES = new Set([
  GEMINI_4_CARBON_INFERENCE_MODEL,
  'gemini-4',
  'gemini4',
  'gemini 4',
  'gemini 4 carbon',
  'gemini 4 argon',
  'gemini-4-argon',
  'google/gemini-4-argon',
  'gemini4carbon',
  'gemini4argon',
  'google gemini 4 carbon',
  'google gemini 4 argon',
  'google/gemini-4-carbon',
]);

const GEMINI_4_CARBON_ALIAS_TOKENS = new Set([
  'GEMINI4',
  'GEMINI4CARBON', 'GEMINI4ARGON',
  'GOOGLEGEMINI4',
  'GOOGLEGEMINI4CARBON', 'GOOGLEGEMINI4ARGON',
]);

const QWEN_38_ALIASES = new Set([
  QWEN_38_INFERENCE_MODEL.toLowerCase(),
  QWEN_38_MAX_MODEL,
  `qwen/${QWEN_38_MAX_MODEL}`,
]);

const QWEN_38_ALIAS_TOKENS = new Set([
  'QWEN38',
  'QWEN38MAX',
  'ALIBABAQWEN38',
  'ALIBABAQWEN38MAX',
  'ALIBABACLOUDQWEN38',
  'ALIBABACLOUDQWEN38MAX',
  'DASHSCOPEQWEN38',
  'DASHSCOPEQWEN38MAX',
]);

const KIMI_K3_ALIASES = new Set([
  KIMI_K3_INFERENCE_MODEL,
  'kimi-k3-latest',
]);

const KIMI_K3_ALIAS_TOKENS = new Set([
  'KIMIK3',
  'KIMI3',
  'MOONSHOTKIMIK3',
  'MOONSHOTK3',
]);

function normalizeString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeAliasToken(value) {
  return normalizeString(value).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function isGeminiCarbonAlias(value) {
  const normalized = normalizeString(value).toLowerCase();
  return GEMINI_4_CARBON_ALIASES.has(normalized) ||
    GEMINI_4_CARBON_ALIAS_TOKENS.has(normalizeAliasToken(value).replace(/HIGH$/, ''));
}

function isGeminiNeonAlias(value) {
  return ['GEMINI4NEON', 'GOOGLEGEMINI4NEON'].includes(
    normalizeAliasToken(value).replace(/HIGH$/, ''),
  );
}

function isQwen38Alias(value) {
  const normalized = normalizeString(value).toLowerCase();
  return QWEN_38_ALIASES.has(normalized) ||
    QWEN_38_ALIAS_TOKENS.has(normalizeAliasToken(value));
}

function isKimiK3Alias(value) {
  const normalized = normalizeString(value).toLowerCase();
  return KIMI_K3_ALIASES.has(normalized) ||
    KIMI_K3_ALIAS_TOKENS.has(normalizeAliasToken(value));
}

export function normalizeSupportedInferenceModel(value) {
  const reasoningModel = normalizeReasoningModel(value);
  if (reasoningModel) return reasoningModel;
  const normalized = normalizeString(value).toLowerCase();

  if (!normalized) {
    return null;
  }
  if (['claude-opus-5.5', 'claude-opus-5-5', 'anthropic/claude-opus-5.5',
    'claude opus 5.5', 'claude 5.5 opus'].includes(normalized)) {
    return CLAUDE_OPUS_55_INFERENCE_MODEL;
  }

  if (
    normalized === GPT_56_SOL_XHIGH_INFERENCE_MODEL ||
    GPT_56_SOL_XHIGH_ALIAS_TOKENS.has(normalizeAliasToken(value))
  ) {
    return GPT_56_SOL_XHIGH_INFERENCE_MODEL;
  }

  if (
    normalized === INFERENCE_MODEL_KEYS.GPT_56_SOL ||
    GPT_56_SOL_ALIAS_TOKENS.has(normalizeAliasToken(value))
  ) {
    return INFERENCE_MODEL_KEYS.GPT_56_SOL;
  }

  if (isGeminiCarbonAlias(value)) {
    return GEMINI_4_CARBON_INFERENCE_MODEL;
  }

  if (isGeminiNeonAlias(value)) {
    return GEMINI_4_NEON_INFERENCE_MODEL;
  }

  if (isQwen38Alias(value)) {
    return QWEN_38_INFERENCE_MODEL;
  }

  if (isKimiK3Alias(value)) {
    return KIMI_K3_INFERENCE_MODEL;
  }

  return null;
}

export function normalizeInferenceModel(value) {
  const supportedModel = normalizeSupportedInferenceModel(value);
  if (supportedModel) {
    return supportedModel;
  }

  const normalized = normalizeString(value).toLowerCase();
  if (normalized.startsWith(`${INFERENCE_MODEL_KEYS.GPT_56_SOL}-`)) {
    return INFERENCE_MODEL_KEYS.GPT_56_SOL;
  }

  return getDefaultUserInferenceModel();
}

export function isOpenAIInferenceModel(value) {
  if (isGPTModel(value)) return true;
  return CONFIGURED_OPENAI_INFERENCE_MODELS.has(normalizeString(value).toLowerCase());
}

export function normalizeOpenAIInferenceModel(value) {
  const reasoningModel = normalizeReasoningModel(value);
  if (reasoningModel) return reasoningModel;
  const normalized = normalizeString(value).toLowerCase();
  return isOpenAIInferenceModel(normalized)
    ? normalized
    : normalizeInferenceModel(value);
}

export function normalizeInferenceReasoningEffort(value, fallback = null) {
  const normalized = normalizeString(value).toLowerCase();
  return INFERENCE_REASONING_EFFORT_VALUES.includes(normalized)
    ? normalized
    : fallback;
}

export function getReasoningEffortForInferenceModel(value, requestedEffort = null) {
  if (normalizeReasoningModel(value)) return resolveInferenceEffort(value, requestedEffort);
  const model = normalizeOpenAIInferenceModel(value);
  const normalizedRequestedEffort = normalizeInferenceReasoningEffort(requestedEffort);
  if (normalizedRequestedEffort) {
    return normalizedRequestedEffort;
  }

  return model === GPT_56_SOL_XHIGH_INFERENCE_MODEL
    ? INFERENCE_REASONING_EFFORTS.PublicationMetadata
    : INFERENCE_REASONING_EFFORTS.Inference;
}

export function getDefaultUserInferenceModel() {
  const configured = normalizeSupportedInferenceModel(
    process.env.USER_INFERENCE_MODEL || process.env.DEFAULT_USER_INFERENCE_MODEL,
  );
  if (!isStandaloneEdition()) return configured || DEFAULT_USER_INFERENCE_MODEL;

  const available = filterModelsForDeploymentAvailability(
    INFERENCE_MODEL_OPTIONS.filter((option) => option.exposeInCatalog !== false),
  ).map((option) => option.value);
  if (configured && available.includes(getReasoningModelBase(configured))) return configured;
  if (available.includes(DEFAULT_USER_INFERENCE_MODEL)) return DEFAULT_USER_INFERENCE_MODEL;
  return available[0] || '';
}

export function isGeminiInferenceModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  return normalized.startsWith('gemini-') || isGeminiCarbonAlias(value) || isGeminiNeonAlias(value);
}

export function isGeminiCarbonProviderModel(value) {
  return /^gemini-4-carbon(?:[.-]|$)/i.test(normalizeString(value));
}

export function isGeminiNeonProviderModel(value) {
  return /^gemini-4-neon(?:[.-]|$)/i.test(normalizeString(value));
}

export function isGemini4ProviderModel(value) {
  return isGeminiCarbonProviderModel(value) || isGeminiNeonProviderModel(value);
}

export function isQwenInferenceModel(value) {
  return isQwen38Alias(value);
}

export function isKimiInferenceModel(value) {
  return isKimiK3Alias(value);
}

export function normalizeGeminiProviderModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  if (/^(?:google\/)?gemini-4-argon(?:-[0-9]{8})?$/.test(normalized)) return 'gemini-4-carbon';
  if (!normalized) {
    return '';
  }
  if (isGeminiNeonAlias(value)) return GEMINI_4_NEON_INFERENCE_MODEL;
  return isGeminiCarbonAlias(value) ? DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL : normalized;
}

export function getProviderModelForInferenceModel(
  value = getDefaultUserInferenceModel(),
  { env = process.env } = {},
) {
  if (isGPTModel(value)) return getReasoningModelBase(value);
  if (isClaudeModel(value)) return getReasoningModelBase(value).replace(/(\d)\.(\d)/, '$1-$2');
  if (normalizeInferenceModel(value) === CLAUDE_OPUS_55_INFERENCE_MODEL) {
    return INFERENCE_PROVIDER_MODEL_KEYS[CLAUDE_OPUS_55_INFERENCE_MODEL];
  }
  if (isGeminiInferenceModel(value)) {
    const normalized = normalizeGeminiProviderModel(value);
    if (isGeminiNeonAlias(value)) {
      return normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_4_NEON_MODEL) ||
        INFERENCE_PROVIDER_MODEL_KEYS[GEMINI_4_NEON_INFERENCE_MODEL];
    }
    if (normalized.startsWith('gemini-') && !GEMINI_4_CARBON_ALIASES.has(normalized)) {
      return normalized;
    }

    return normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_4_CARBON_MODEL) ||
      normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_4_ARGON_MODEL) ||
      normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_PRO_MODEL) ||
      INFERENCE_PROVIDER_MODEL_KEYS[GEMINI_4_CARBON_INFERENCE_MODEL];
  }
  const openAIModel = normalizeOpenAIInferenceModel(value);
  if (isOpenAIInferenceModel(openAIModel)) {
    return INFERENCE_PROVIDER_MODEL_KEYS[openAIModel] || openAIModel;
  }

  if (isKimiInferenceModel(value)) {
    return KIMI_K3_PROVIDER_MODEL;
  }

  if (isQwenInferenceModel(value)) {
    return normalizeString(env?.[ALIBABA_QWEN_MODEL_ENV]) ||
      normalizeString(env?.[ALIBABA_QWEN_TEXT_MODEL_ENV]) ||
      QWEN_38_MAX_MODEL;
  }

  return INFERENCE_PROVIDER_MODEL_KEYS[DEFAULT_INFERENCE_MODEL];
}
