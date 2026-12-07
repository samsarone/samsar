import { normalizeReasoningModel, getReasoningModelBase, isGPTModel, isClaudeModel, resolveInferenceEffort } from './ReasoningModels.js';
export const GPT_56_SOL_INFERENCE_MODEL = 'gpt-6.2-astra';
export const DEFAULT_INFERENCE_MODEL = 'claude-fable-5.2';
export const GPT_56_SOL_REASONING_EFFORT = 'high';
export const GPT_56_SOL_XHIGH_REASONING_EFFORT = 'xhigh';
export const GEMINI_4_CARBON_INFERENCE_MODEL = 'gemini-4-carbon';
export const GEMINI_4_NEON_INFERENCE_MODEL = 'gemini-4-neon';
export const DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL = 'gemini-4-carbon';
export const QWEN_38_INFERENCE_MODEL = 'QWEN3.8';
export const QWEN_38_MAX_MODEL = 'qwen3.8-max';
export const ALIBABA_QWEN_MODEL_ENV = 'ALIBABA_QWEN_MODEL';
export const ALIBABA_QWEN_TEXT_MODEL_ENV = 'ALIBABA_QWEN_TEXT_MODEL';
export const KIMI_K3_INFERENCE_MODEL = 'kimi-k3';
export const KIMI_K3_PROVIDER_MODEL = KIMI_K3_INFERENCE_MODEL;
export const CLAUDE_OPUS_55_INFERENCE_MODEL = 'claude-opus-5.5';
export const ANTHROPIC_OPUS_55_PROVIDER_MODEL = 'claude-opus-5-5';

const GEMINI_ALIASES = new Set([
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
const QWEN_ALIASES = new Set([
  QWEN_38_INFERENCE_MODEL.toLowerCase(),
  QWEN_38_MAX_MODEL,
  'qwen-3.8',
  'qwen-3.8-max',
  'qwen/qwen3.8-max',
]);
const QWEN_ALIAS_TOKENS = new Set([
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
  'kimi k3',
  'moonshot k3',
  'moonshot kimi k3',
]);
const KIMI_K3_ALIAS_TOKENS = new Set([
  'KIMIK3',
  'KIMI3',
  'MOONSHOTK3',
  'MOONSHOTKIMIK3',
]);

function normalizeString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeAliasToken(value) {
  return normalizeString(value).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function normalizeGPT56SolReasoningEffort(value, fallback = null) {
  const normalized = normalizeString(value).toLowerCase();
  return normalized === GPT_56_SOL_REASONING_EFFORT ||
    normalized === GPT_56_SOL_XHIGH_REASONING_EFFORT
    ? normalized
    : fallback;
}

export function getGPT56SolReasoningEffort(model, requestedEffort = null) {
  if (normalizeReasoningModel(model)) return resolveInferenceEffort(model, requestedEffort);
  return normalizeGPT56SolReasoningEffort(requestedEffort) ||
    (normalizeAliasToken(model).includes('XHIGH') ||
      normalizeAliasToken(model).includes('EXTRAHIGH')
      ? GPT_56_SOL_XHIGH_REASONING_EFFORT
      : GPT_56_SOL_REASONING_EFFORT);
}

export function isQwenInferenceModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  return QWEN_ALIASES.has(normalized) || QWEN_ALIAS_TOKENS.has(normalizeAliasToken(value));
}

export function isKimiK3InferenceModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  return KIMI_K3_ALIASES.has(normalized) ||
    KIMI_K3_ALIAS_TOKENS.has(normalizeAliasToken(value));
}

export function normalizeInferenceModel(value) {
  const neonToken = normalizeAliasToken(value).replace(/HIGH$/, '');
  if (['GEMINI4NEON', 'GOOGLEGEMINI4NEON'].includes(neonToken)) return GEMINI_4_NEON_INFERENCE_MODEL;
  const geminiToken = normalizeAliasToken(value).replace(/HIGH$/, '');
  if (['GEMINI4', 'GEMINI4CARBON', 'GEMINI4ARGON', 'GOOGLEGEMINI4', 'GOOGLEGEMINI4CARBON', 'GOOGLEGEMINI4ARGON'].includes(geminiToken)) return GEMINI_4_CARBON_INFERENCE_MODEL;
  const reasoningModel = normalizeReasoningModel(value);
  if (reasoningModel) return reasoningModel;
  const gptToken = typeof value === 'string' ? value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : '';
  // Legacy GPT selections retain Astra compatibility.
  if (/^GPT(?:6ASTRA|56SOL|56|6)(?:HIGH|XHIGH|EXTRAHIGH)?$/.test(gptToken)) {
    return /(?:XHIGH|EXTRAHIGH)$/.test(gptToken) ? `${GPT_56_SOL_INFERENCE_MODEL}-xhigh` : GPT_56_SOL_INFERENCE_MODEL;
  }

  const normalized = normalizeString(value).toLowerCase();

  if (!normalized) {
    return DEFAULT_INFERENCE_MODEL;
  }
  if (['claude-opus-5.5', 'claude-opus-5-5', 'anthropic/claude-opus-5.5',
    'claude opus 5.5', 'claude 5.5 opus'].includes(normalized)) {
    return CLAUDE_OPUS_55_INFERENCE_MODEL;
  }

  if (normalized === GPT_56_SOL_INFERENCE_MODEL || normalized.startsWith(`${GPT_56_SOL_INFERENCE_MODEL}-`)) {
    return GPT_56_SOL_INFERENCE_MODEL;
  }

  if (GEMINI_ALIASES.has(normalized)) {
    return GEMINI_4_CARBON_INFERENCE_MODEL;
  }

  if (isQwenInferenceModel(value)) {
    return QWEN_38_INFERENCE_MODEL;
  }

  if (isKimiK3InferenceModel(value)) {
    return KIMI_K3_INFERENCE_MODEL;
  }

  return DEFAULT_INFERENCE_MODEL;
}
export function isGeminiInferenceModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  return normalizeInferenceModel(value) === GEMINI_4_NEON_INFERENCE_MODEL || normalized.startsWith('gemini-') || normalizeInferenceModel(normalized) === GEMINI_4_CARBON_INFERENCE_MODEL;
}

export function normalizeGeminiProviderModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  if (normalizeInferenceModel(value) === GEMINI_4_NEON_INFERENCE_MODEL) return GEMINI_4_NEON_INFERENCE_MODEL;
  if (/^(?:google\/)?gemini-4-argon(?:-[0-9]{8})?$/.test(normalized)) return 'gemini-4-carbon';
  if (!normalized) {
    return '';
  }
  return GEMINI_ALIASES.has(normalized) ? DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL : normalized;
}

export function getProviderModelForInferenceModel(value, { env = process.env } = {}) {
  if (isGPTModel(value)) return getReasoningModelBase(value);
  if (isClaudeModel(value)) return getReasoningModelBase(value).replace(/(\d)\.(\d)/, '$1-$2');
  if (normalizeInferenceModel(value) === CLAUDE_OPUS_55_INFERENCE_MODEL) {
    return ANTHROPIC_OPUS_55_PROVIDER_MODEL;
  }
  if (isQwenInferenceModel(value)) {
    return normalizeString(env?.[ALIBABA_QWEN_MODEL_ENV]) ||
      normalizeString(env?.[ALIBABA_QWEN_TEXT_MODEL_ENV]) ||
      QWEN_38_MAX_MODEL;
  }
  if (isGeminiInferenceModel(value)) {
    const normalized = normalizeGeminiProviderModel(value);
    if (normalized.startsWith('gemini-') && !GEMINI_ALIASES.has(normalized)) {
      return normalized;
    }

    return normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_4_CARBON_MODEL) ||
      normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_4_ARGON_MODEL) ||
      normalizeGeminiProviderModel(env?.GOOGLE_GEMINI_PRO_MODEL) ||
      DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL;
  }
  if (isKimiK3InferenceModel(value)) {
    return KIMI_K3_PROVIDER_MODEL;
  }

  const resolved = getReasoningModelBase(normalizeInferenceModel(value));
  return isClaudeModel(resolved) ? resolved.replace(/(\d)\.(\d)/, '$1-$2') : resolved;
}
