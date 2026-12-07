import { normalizeReasoningModel, getReasoningModelBase, isGPTModel, isClaudeModel, resolveInferenceEffort } from './ReasoningModels.js';
export const GPT_56_SOL_INFERENCE_MODEL = 'gpt-6.2-astra';
export const GPT_56_SOL_XHIGH_INFERENCE_MODEL = 'gpt-6.2-astra-xhigh';
export const DEFAULT_INFERENCE_MODEL = 'claude-fable-5.2';
export const GPT_56_SOL_REASONING_EFFORT = 'high';
export const GPT_56_SOL_XHIGH_REASONING_EFFORT = 'xhigh';
export const GEMINI_4_CARBON_INFERENCE_MODEL = 'gemini-4-carbon';
export const GEMINI_4_NEON_INFERENCE_MODEL = 'gemini-4-neon';
export const DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL = 'gemini-4-carbon';
export const QWEN_38_INFERENCE_MODEL = 'QWEN3.8';
export const DEFAULT_QWEN_38_MAX_MODEL = 'qwen3.8-max';
export const KIMI_K3_INFERENCE_MODEL = 'kimi-k3';
export const KIMIK3 = 'KIMIK3';
export const CLAUDE_OPUS_55_INFERENCE_MODEL = 'claude-opus-5.5';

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

const QWEN_38_ALIASES = new Set([
  QWEN_38_INFERENCE_MODEL.toLowerCase(),
  DEFAULT_QWEN_38_MAX_MODEL,
  'qwen-3.8',
  'qwen-3.8-max',
  'qwen/qwen3.8-max',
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
  KIMIK3,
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

function isQwen38Alias(value) {
  const normalized = normalizeString(value).toLowerCase();
  return QWEN_38_ALIASES.has(normalized) || QWEN_38_ALIAS_TOKENS.has(normalizeAliasToken(value));
}

export function isKimiInferenceModel(value) {
  return KIMI_K3_ALIASES.has(normalizeString(value).toLowerCase()) ||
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
  if (/^GPT(?:62ASTRA|6ASTRA|56SOL|56|6)(?:HIGH|XHIGH|EXTRAHIGH)?$/.test(gptToken)) {
    return /(?:XHIGH|EXTRAHIGH)$/.test(gptToken)
      ? GPT_56_SOL_XHIGH_INFERENCE_MODEL
      : GPT_56_SOL_INFERENCE_MODEL;
  }

  const normalized = normalizeString(value).toLowerCase();
  if (!normalized) {
    return DEFAULT_INFERENCE_MODEL;
  }
  if (['claude-opus-5.5', 'claude-opus-5-5', 'anthropic/claude-opus-5.5'].includes(normalized)) {
    return CLAUDE_OPUS_55_INFERENCE_MODEL;
  }
  if (normalized === GPT_56_SOL_INFERENCE_MODEL || normalized.startsWith(`${GPT_56_SOL_INFERENCE_MODEL}-`) ||
    normalized === 'gpt-5.6-sol' || normalized.startsWith('gpt-5.6-sol-')) {
    const token = normalizeAliasToken(value);
    return token.includes('XHIGH') || token.includes('EXTRAHIGH')
      ? GPT_56_SOL_XHIGH_INFERENCE_MODEL
      : GPT_56_SOL_INFERENCE_MODEL;
  }
  if (GEMINI_ALIASES.has(normalized)) {
    return GEMINI_4_CARBON_INFERENCE_MODEL;
  }
  if (isQwen38Alias(value)) {
    return QWEN_38_INFERENCE_MODEL;
  }
  if (isKimiInferenceModel(value)) {
    return KIMI_K3_INFERENCE_MODEL;
  }
  return DEFAULT_INFERENCE_MODEL;
}

export function getGPT56SolReasoningEffort(model, requestedEffort = null) {
  if (normalizeReasoningModel(model)) return resolveInferenceEffort(model, requestedEffort);
  const normalizedEffort = normalizeString(requestedEffort).toLowerCase();
  if (normalizedEffort === 'high' || normalizedEffort === 'xhigh') {
    return normalizedEffort;
  }
  return normalizeInferenceModel(model) === GPT_56_SOL_XHIGH_INFERENCE_MODEL
    ? GPT_56_SOL_XHIGH_REASONING_EFFORT
    : GPT_56_SOL_REASONING_EFFORT;
}

export function isGeminiInferenceModel(value) {
  const normalized = normalizeString(value).toLowerCase();
  return normalizeInferenceModel(value) === GEMINI_4_NEON_INFERENCE_MODEL || normalized.startsWith('gemini-') || normalizeInferenceModel(normalized) === GEMINI_4_CARBON_INFERENCE_MODEL;
}

export function isQwenInferenceModel(value) {
  return isQwen38Alias(value);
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

export function getProviderModelForInferenceModel(value) {
  if (isGPTModel(value)) return getReasoningModelBase(value);
  if (isClaudeModel(value)) return getReasoningModelBase(value).replace(/(\d)\.(\d)/, '$1-$2');
  if (normalizeInferenceModel(value) === CLAUDE_OPUS_55_INFERENCE_MODEL) return 'claude-opus-5-5';
  if (isGeminiInferenceModel(value)) {
    if (normalizeInferenceModel(value) === GEMINI_4_NEON_INFERENCE_MODEL) return GEMINI_4_NEON_INFERENCE_MODEL;
    return (
      normalizeGeminiProviderModel(process.env.GOOGLE_GEMINI_4_CARBON_MODEL) ||
      normalizeGeminiProviderModel(process.env.GOOGLE_GEMINI_4_ARGON_MODEL) ||
      normalizeGeminiProviderModel(process.env.GOOGLE_GEMINI_PRO_MODEL) ||
      DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL
    );
  }
  if (isQwenInferenceModel(value)) {
    return DEFAULT_QWEN_38_MAX_MODEL;
  }
  if (isKimiInferenceModel(value)) {
    return KIMI_K3_INFERENCE_MODEL;
  }
  if (normalizeInferenceModel(value) === GPT_56_SOL_XHIGH_INFERENCE_MODEL) {
    return GPT_56_SOL_INFERENCE_MODEL;
  }
  const resolved = getReasoningModelBase(normalizeInferenceModel(value));
  return isClaudeModel(resolved) ? resolved.replace(/(\d)\.(\d)/, '$1-$2') : resolved;
}

export function getDefaultUserInferenceModel() {
  return normalizeInferenceModel(
    process.env.USER_INFERENCE_MODEL ||
    process.env.DEFAULT_USER_INFERENCE_MODEL ||
    DEFAULT_INFERENCE_MODEL
  );
}

export function isGPT56SolInferenceModel(value) {
  if (isGPTModel(value)) return true;
  const normalized = normalizeString(value).toLowerCase();
  return normalized === GPT_56_SOL_INFERENCE_MODEL ||
    normalized === 'gpt-5.6' ||
    normalized.startsWith(`${GPT_56_SOL_INFERENCE_MODEL}-`);
}
