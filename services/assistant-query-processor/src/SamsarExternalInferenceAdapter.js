import { createStreamingChatCompletion, requestSamsarStream } from './ProviderStreaming.js';
import { supportsInferenceEffort, isGPTModel, getReasoningModelBase, resolveInferenceEffort, getClaudeOpenRouterModel } from './ReasoningModels.js';
import { randomUUID } from 'node:crypto';
import { isClaudeModel } from './AnthropicChatAdapter.js';
import fs from 'node:fs';

import SamsarClient from 'samsar-js';
import OpenAI from 'openai';

import {
  GPT_56_SOL_INFERENCE_MODEL,
  GPT_56_SOL_REASONING_EFFORT,
  getGPT56SolReasoningEffort,
  isGeminiInferenceModel,
  isKimiK3InferenceModel,
  isQwenInferenceModel,
  normalizeInferenceModel,
} from './InferenceModels.js';
import { hasAlibabaQwenNativeCredential, hasQwenVisionInput } from './Qwen.js';
import { hasKimiK3NativeCredential } from './KimiK3.js';
import { runExternalInferenceWithRetry } from './ExternalInferenceRetry.js';
import { resolveProviderMediaPayload } from './ProviderMediaPayload.js';
import { isStandaloneEdition } from './DeploymentEnvironment.js';
import { resolveGoogleGeminiTransport } from './GoogleGeminiTransport.js';
import {
  applyModelAdapterPreferenceOrder,
  normalizeModelAdapterModelKey,
  readModelAdapterPreferences,
} from './ModelAdapterPreferences.js';

const DEFAULT_SAMSAR_API_BASE_URL = 'https://api.samsar.one/v1';
const DEFAULT_EXTERNAL_INFERENCE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_OPENROUTER_QWEN_INFERENCE_TIMEOUT_MS = 20 * 60 * 1000;
// OpenRouter counts hidden reasoning inside the completion budget. These full
// advertised output windows are the safe defaults and hard caps. A caller may
// still choose a smaller, operation-specific budget for bounded output.
const OPENROUTER_QWEN_MAX_COMPLETION_TOKENS = 131072;
const OPENROUTER_GEMINI_MAX_COMPLETION_TOKENS = 65536;
const OPENROUTER_GPT_MAX_COMPLETION_TOKENS = 128000;
const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_GENBLAZE_BASE_URL = 'http://genblaze:8080/v1';
const GENBLAZE_INFERENCE_MODELS = new Set([
  'QWEN3.8',
  'gpt-6.2-astra',
  'gemini-4-carbon',
  'gemini-4-neon',
]);
const GENBLAZE_HIGH_REASONING_MODELS = new Set([
  'gpt-6.2-astra',
  'gemini-4-carbon',
  'gemini-4-neon',
]);
const GOOGLE_NATIVE_CREDENTIAL_KEYS = Object.freeze([
  'GOOGLE_APPLICATION_CREDENTIALS_JSON_B64',
  'GOOGLE_APPLICATION_CREDENTIALS_JSON',
  'GOOGLE_APPLICATION_CREDENTIALS',
]);
const GOOGLE_ATTACHED_SERVICE_ACCOUNT_KEYS = Object.freeze([
  'K_SERVICE',
  'GAE_SERVICE',
  'FUNCTION_TARGET',
  'GCE_METADATA_HOST',
]);
export const DOCKER_INFERENCE_PROVIDER = Object.freeze({
  ALIBABA_CLOUD: 'alibabaCloud',
  GOOGLE_CLOUD: 'googleCloud',
  KIMI: 'kimi',
  OPENAI: 'openai',
  ANTHROPIC: 'anthropic',
  OPENROUTER: 'openrouter',
  SAMSAR: 'samsar',
  GMICLOUD: 'gmicloud',
});
export const DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL = Object.freeze({
  'claude-opus-5.5': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.ANTHROPIC,
    DOCKER_INFERENCE_PROVIDER.OPENROUTER,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
  ]),
  'QWEN3.8': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.ALIBABA_CLOUD,
    DOCKER_INFERENCE_PROVIDER.GMICLOUD,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
    DOCKER_INFERENCE_PROVIDER.OPENROUTER,
  ]),
  'gemini-4-carbon': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.GOOGLE_CLOUD,
    DOCKER_INFERENCE_PROVIDER.GMICLOUD,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
    DOCKER_INFERENCE_PROVIDER.OPENROUTER,
  ]),
  'gemini-4-neon': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.GOOGLE_CLOUD,
    DOCKER_INFERENCE_PROVIDER.GMICLOUD,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
    DOCKER_INFERENCE_PROVIDER.OPENROUTER,
  ]),
  'kimi-k3': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.KIMI,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
  ]),
  'gpt-6.2-astra': Object.freeze([
    DOCKER_INFERENCE_PROVIDER.OPENAI,
    DOCKER_INFERENCE_PROVIDER.GMICLOUD,
    DOCKER_INFERENCE_PROVIDER.SAMSAR,
    DOCKER_INFERENCE_PROVIDER.OPENROUTER,
  ]),
});

let cachedClient = null;
let cachedClientKey = '';
let cachedBaseUrl = '';
let cachedOpenRouterClient = null;
let cachedOpenRouterClientKey = '';
let cachedOpenRouterBaseUrl = '';
let cachedGenblazeClient = null;
let cachedGenblazeBaseUrl = '';

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizePositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function isOpenRouterStructuredOutputRequest(request = {}) {
  const responseFormatType = normalizeString(request?.response_format?.type).toLowerCase();
  return responseFormatType === 'json_schema' || responseFormatType === 'json_object';
}

function addOpenRouterResponseHealingPlugin(plugins) {
  const normalizedPlugins = Array.isArray(plugins) ? [...plugins] : [];
  if (!normalizedPlugins.some((plugin) => normalizeString(plugin?.id).toLowerCase() === 'response-healing')) {
    normalizedPlugins.push({ id: 'response-healing' });
  }
  return normalizedPlugins;
}

function getOpenRouterCompletionLimit(requestedModel, request = {}) {
  const providerLimit = isClaudeModel(requestedModel)
    ? 128000
    : isQwenInferenceModel(requestedModel)
    ? OPENROUTER_QWEN_MAX_COMPLETION_TOKENS
    : isGeminiInferenceModel(requestedModel)
      ? OPENROUTER_GEMINI_MAX_COMPLETION_TOKENS
      : OPENROUTER_GPT_MAX_COMPLETION_TOKENS;
  const requestedLimit = normalizePositiveInteger(
    request.max_completion_tokens ?? request.max_output_tokens ?? request.max_tokens,
    providerLimit,
  );
  return Math.min(requestedLimit, providerLimit);
}

function getOpenRouterReasoningEffort(requestedModel, effort, request = {}) {
  if ((isQwenInferenceModel(requestedModel) || isGeminiInferenceModel(requestedModel)) &&
      isOpenRouterStructuredOutputRequest(request)) return 'high';
  const normalizedEffort = normalizeString(effort).toLowerCase();
  if (
    isGPTModel(requestedModel) &&
    ['low', 'medium', 'high', 'xhigh', 'max'].includes(normalizedEffort)
  ) {
    return normalizedEffort;
  }
  const configuredEffort = normalizeString(
    isQwenInferenceModel(requestedModel)
      ? process.env.OPENROUTER_QWEN_REASONING_EFFORT
      : isGeminiInferenceModel(requestedModel)
        ? process.env.OPENROUTER_GEMINI_REASONING_EFFORT
        : process.env.OPENROUTER_GPT_REASONING_EFFORT,
  ).toLowerCase();
  if (['low', 'medium', 'high'].includes(configuredEffort)) return configuredEffort;
  if (!isQwenInferenceModel(requestedModel) && !isGeminiInferenceModel(requestedModel) &&
      ['xhigh', 'max'].includes(configuredEffort)) return configuredEffort;
  if ((isQwenInferenceModel(requestedModel) || isGeminiInferenceModel(requestedModel)) &&
      ['xhigh', 'max'].includes(normalizedEffort)) return 'high';
  return ['low', 'medium', 'high', 'xhigh', 'max'].includes(normalizedEffort)
    ? normalizedEffort
    : 'high';
}

function buildOpenRouterRequestPayload(request, requestedModel, openRouterModel, effort) {
  const payload = { ...request, model: openRouterModel };
  if (isGPTModel(requestedModel) || isClaudeModel(requestedModel) || isGeminiInferenceModel(requestedModel)) {
    for (const key of ['temperature', 'top_p', 'top_logprobs', 'logprobs']) delete payload[key];
  }
  const effectiveEffort = isClaudeModel(requestedModel)
    ? resolveInferenceEffort(requestedModel, effort)
    : getOpenRouterReasoningEffort(requestedModel, effort, request);
  const completionLimit = getOpenRouterCompletionLimit(requestedModel, request);
  delete payload.max_output_tokens;
  if (isQwenInferenceModel(requestedModel) || isGeminiInferenceModel(requestedModel) || isClaudeModel(requestedModel)) {
    delete payload.max_completion_tokens;
    payload.max_tokens = completionLimit;
  } else {
    delete payload.max_tokens;
    payload.max_completion_tokens = completionLimit;
  }
  if (isOpenRouterStructuredOutputRequest(request)) {
    const provider = payload.provider && typeof payload.provider === 'object' && !Array.isArray(payload.provider)
      ? payload.provider
      : {};
    payload.provider = { ...provider, require_parameters: true };
    payload.plugins = addOpenRouterResponseHealingPlugin(payload.plugins);
  }
  if (effectiveEffort) payload.reasoning = { effort: effectiveEffort };
  return payload;
}

function normalizeBaseUrl(value) {
  const normalized = normalizeString(value || DEFAULT_SAMSAR_API_BASE_URL).replace(/\/+$/, '');
  return normalized || DEFAULT_SAMSAR_API_BASE_URL;
}

function normalizeAuthorization(value) {
  return normalizeString(value).toLowerCase().replace(/[_\s]+/g, '-');
}

function isDeployedAuthorization(value) {
  return ['deployed', 'samsar', 'samsar-api-key', 'samsar-key'].includes(normalizeAuthorization(value));
}

function isOpenRouterAuthorization(value) {
  return normalizeAuthorization(value) === 'openrouter';
}

function isGenblazeAuthorization(value) {
  return ['gmi', 'gmicloud', 'genblaze'].includes(normalizeAuthorization(value));
}

function isTruthyEnv(value) {
  const normalized = normalizeString(value).toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function isFalseyEnv(value) {
  const normalized = normalizeString(value).toLowerCase();
  return normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off';
}

function hasEnvCredential(...keys) {
  return keys.some((key) => Boolean(normalizeString(process.env[key])));
}

function hasAnthropicNativeCredential() {
  return hasEnvCredential('ANTHROPIC_API_KEY');
}

function hasOpenAINativeCredential() {
  return hasEnvCredential('OPENAI_API_KEY');
}

export function hasOpenRouterCredential(env = process.env) {
  return Boolean(normalizeString(env?.OPENROUTER_API_KEY));
}

function hasGoogleNativeCredential() {
  if (hasEnvCredential(...GOOGLE_NATIVE_CREDENTIAL_KEYS)) {
    return true;
  }

  const hasProject = hasEnvCredential(
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_PROJECT_ID',
    'GCP_PROJECT',
    'GCLOUD_PROJECT',
    'PROJECT_ID',
  );

  return hasProject && hasEnvCredential(...GOOGLE_ATTACHED_SERVICE_ACCOUNT_KEYS);
}

function shouldEnableExternalInference() {
  if (isFalseyEnv(process.env.SAMSAR_EXTERNAL_INFERENCE_ENABLED)) {
    return false;
  }
  if (isTruthyEnv(process.env.SAMSAR_EXTERNAL_INFERENCE_ENABLED)) {
    return true;
  }
  if (isTruthyEnv(process.env.SAMSAR_FORCE_EXTERNAL_INFERENCE)) {
    return true;
  }
  return isStandaloneEdition();
}

function getExternalClient() {
  const apiKey = normalizeString(process.env.SAMSAR_API_KEY);
  if (!apiKey) {
    return null;
  }

  const baseUrl = normalizeBaseUrl(process.env.SAMSAR_JS_API_URL || process.env.SAMSAR_API_URL);
  if (!cachedClient || cachedClientKey !== apiKey || cachedBaseUrl !== baseUrl) {
    cachedClient = new SamsarClient({
      apiKey,
      baseUrl,
      timeoutMs: Number(process.env.SAMSAR_EXTERNAL_INFERENCE_TIMEOUT_MS) || DEFAULT_EXTERNAL_INFERENCE_TIMEOUT_MS,
    });
    cachedClientKey = apiKey;
    cachedBaseUrl = baseUrl;
  }

  return cachedClient;
}

function getOpenRouterClient() {
  const apiKey = normalizeString(process.env.OPENROUTER_API_KEY);
  if (!apiKey) return null;
  const baseURL = normalizeBaseUrl(
    process.env.OPENROUTER_BASE_URL || process.env.OPENROUTER_API_BASE_URL || DEFAULT_OPENROUTER_BASE_URL,
  );
  if (!cachedOpenRouterClient || cachedOpenRouterClientKey !== apiKey || cachedOpenRouterBaseUrl !== baseURL) {
    const defaultHeaders = {};
    const appUrl = normalizeString(process.env.OPENROUTER_APP_URL || process.env.SAMSAR_APP_URL);
    const appName = normalizeString(process.env.OPENROUTER_APP_NAME) || 'Samsar';
    if (appUrl) defaultHeaders['HTTP-Referer'] = appUrl;
    if (appName) defaultHeaders['X-Title'] = appName;
    cachedOpenRouterClient = new OpenAI({ apiKey, baseURL, defaultHeaders });
    cachedOpenRouterClientKey = apiKey;
    cachedOpenRouterBaseUrl = baseURL;
  }
  return cachedOpenRouterClient;
}

function getGenblazeClient() {
  if (!isStandaloneEdition() || !isTruthyEnv(process.env.SAMSAR_GENBLAZE_ENABLED)) return null;
  const baseURL = normalizeBaseUrl(
    process.env.SAMSAR_GENBLAZE_BASE_URL || DEFAULT_GENBLAZE_BASE_URL,
  );
  if (!cachedGenblazeClient || cachedGenblazeBaseUrl !== baseURL) {
    cachedGenblazeClient = new OpenAI({ apiKey: 'samsar-internal', baseURL });
    cachedGenblazeBaseUrl = baseURL;
  }
  return cachedGenblazeClient;
}

function getGenblazeInferenceModality(chatRequest = {}) {
  return hasQwenVisionInput(chatRequest.messages) || hasQwenVisionInput(chatRequest.input)
    ? 'vision'
    : 'text';
}

function getCanonicalGenblazeInferenceModel(model) {
  if (isQwenInferenceModel(model)) return 'QWEN3.8';
  if (isGeminiInferenceModel(model) && ['gemini-4-carbon', 'gemini-4-neon'].includes(normalizeInferenceModel(model))) {
    return normalizeInferenceModel(model);
  }
  return getReasoningModelBase(model) === 'gpt-6.2-astra' ? 'gpt-6.2-astra' : '';
}

function hasGenblazeModelMapping(model, chatRequest = {}, env = process.env) {
  const canonicalModel = getCanonicalGenblazeInferenceModel(model);
  if (!GENBLAZE_INFERENCE_MODELS.has(canonicalModel)) return false;
  const catalogPath = normalizeString(env.SAMSAR_GENBLAZE_MODEL_CATALOG_PATH);
  if (!catalogPath) return false;
  try {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    const route = catalog?.models?.[canonicalModel]?.[getGenblazeInferenceModality(chatRequest)];
    if (canonicalModel === 'gemini-4-neon' &&
        normalizeString(route?.modelId).split('/').filter(Boolean).at(-1)?.toLowerCase() !== canonicalModel) return false;
    const providerModel = normalizeString(route?.modelId);
    return Boolean(providerModel) && (canonicalModel !== 'gpt-6.2-astra' || (
      providerModel.split('/').filter(Boolean).at(-1).toLowerCase() === canonicalModel &&
      route.operation === 'chat.completions'
    ));
  } catch {
    return false;
  }
}

function hasConfiguredInferenceProvider(provider, model, chatRequest = {}) {
  if (provider === DOCKER_INFERENCE_PROVIDER.ALIBABA_CLOUD) {
    return hasAlibabaQwenNativeCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.GOOGLE_CLOUD) {
    return resolveGoogleGeminiTransport(model).kind === 'developer' || hasGoogleNativeCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.KIMI) {
    return hasKimiK3NativeCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.ANTHROPIC) {
    return hasAnthropicNativeCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.OPENAI) {
    return hasOpenAINativeCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.OPENROUTER) {
    return hasOpenRouterCredential();
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.GMICLOUD) {
    return Boolean(getGenblazeClient()) && hasGenblazeModelMapping(model, chatRequest);
  }
  if (provider === DOCKER_INFERENCE_PROVIDER.SAMSAR) {
    return !isFalseyEnv(process.env.SAMSAR_EXTERNAL_INFERENCE_ENABLED) && Boolean(getExternalClient());
  }
  return false;
}

function getInferenceProviderPriority(model, chatRequest = {}) {
  let defaultPriority;
  let preferenceModelKey;
  if (isClaudeModel(model)) {
    defaultPriority = DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL['claude-opus-5.5'];
    preferenceModelKey = 'claude-opus-5.5';
  } else if (isQwenInferenceModel(model)) {
    defaultPriority = DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL['QWEN3.8'];
    preferenceModelKey = 'QWEN3.8';
  } else if (isGeminiInferenceModel(model)) {
    defaultPriority = Boolean(getGenblazeClient()) && hasGenblazeModelMapping(model, chatRequest)
      ? DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL[normalizeInferenceModel(model)]
      : [
        DOCKER_INFERENCE_PROVIDER.GOOGLE_CLOUD,
        DOCKER_INFERENCE_PROVIDER.OPENROUTER,
        DOCKER_INFERENCE_PROVIDER.SAMSAR,
      ];
    preferenceModelKey = normalizeInferenceModel(model) === 'gemini-4-neon' ? 'gemini-4-neon' : 'gemini-4-carbon';
  } else if (isKimiK3InferenceModel(model)) {
    defaultPriority = DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL['kimi-k3'];
    preferenceModelKey = 'kimi-k3';
  } else {
    preferenceModelKey = normalizeInferenceModel(model);
    const genblazePriority = DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL[preferenceModelKey] ||
      DOCKER_INFERENCE_PROVIDER_PRIORITY_BY_MODEL['gpt-6.2-astra'];
    defaultPriority = Boolean(getGenblazeClient()) && hasGenblazeModelMapping(model, chatRequest)
      ? genblazePriority
      : [
        DOCKER_INFERENCE_PROVIDER.OPENAI,
        DOCKER_INFERENCE_PROVIDER.OPENROUTER,
        DOCKER_INFERENCE_PROVIDER.SAMSAR,
      ];
  }

  const savedPriority = readModelAdapterPreferences().modelProviderPriority[
    normalizeModelAdapterModelKey(preferenceModelKey)
  ];
  return applyModelAdapterPreferenceOrder(defaultPriority, savedPriority);
}

export function isQwenInferenceAdapterRoutingEnabled() {
  return isStandaloneEdition() || (
    isTruthyEnv(process.env.SAMSAR_DOCKER_ADAPTER_ROUTING_ENABLED) &&
    hasAlibabaQwenNativeCredential()
  );
}

function isQwenOpenRouterOnly(model) {
  return isQwenInferenceModel(model) && (
    isTruthyEnv(process.env.SAMSAR_QWEN_OPENROUTER_ONLY) ||
    !isQwenInferenceAdapterRoutingEnabled()
  );
}

function getRuntimeInferenceProviderPriority(model, chatRequest = {}) {
  return isQwenOpenRouterOnly(model)
    ? [DOCKER_INFERENCE_PROVIDER.OPENROUTER]
    : getInferenceProviderPriority(model, chatRequest);
}

export function resolveConfiguredInferenceProvider(model, chatRequest = {}) {
  for (const provider of getRuntimeInferenceProviderPriority(model, chatRequest)) {
    if (hasConfiguredInferenceProvider(provider, model, chatRequest)) {
      return provider;
    }
  }
  return '';
}

export function getConfiguredInferenceProviders(model, chatRequest = {}) {
  return getRuntimeInferenceProviderPriority(model, chatRequest)
    .filter((provider) => hasConfiguredInferenceProvider(provider, model, chatRequest));
}

function getRequestedInferenceModel(chatRequest = {}) {
  return normalizeRequestedInferenceModel(
    chatRequest.model ||
    chatRequest.provider_options?.model ||
    chatRequest.providerOptions?.model ||
    chatRequest.inference_model ||
    chatRequest.inferenceModel,
  );
}

export function getOpenRouterModelForInferenceRequest(chatRequest = {}, env = process.env) {
  const model = getRequestedInferenceModel(chatRequest);
  if (getReasoningModelBase(model) === 'gpt-6.1-sol') {
    return normalizeString(env?.OPENROUTER_GPT_61_SOL_MODEL) || 'openai/gpt-6.1-sol';
  }
  if (isClaudeModel(model)) {
    return getClaudeOpenRouterModel(model, env);
  }
  if (isQwenInferenceModel(model)) {
    return normalizeString(env?.OPENROUTER_QWEN_38_MAX_MODEL) || 'qwen/qwen3.8-max';
  }
  if (isGeminiInferenceModel(model)) {
    if (normalizeInferenceModel(model) === 'gemini-4-neon') {
      return normalizeString(env?.OPENROUTER_GEMINI_4_NEON_MODEL) || 'google/gemini-4-neon';
    }
    const configuredGeminiModel = normalizeString(env?.OPENROUTER_GEMINI_4_CARBON_MODEL) ||
      normalizeString(env?.OPENROUTER_GEMINI_4_ARGON_MODEL);
    return /^(?:google\/)?gemini-4-argon(?:-[0-9]{8})?$/i.test(configuredGeminiModel)
      ? 'google/gemini-4-carbon'
      : configuredGeminiModel || 'google/gemini-4-carbon';
  }
  const configuredModel = normalizeString(env?.OPENROUTER_GPT_62_ASTRA_MODEL) ||
    normalizeString(env?.OPENROUTER_GPT_6_ASTRA_MODEL) ||
    normalizeString(env?.OPENROUTER_GPT_56_SOL_MODEL);
  return /^(?:openai\/)?gpt-(?:6-astra|6\.1-sol|5\.6-sol)(?:-(?:high|xhigh))?$/i.test(configuredModel)
    ? 'openai/gpt-6.2-astra'
    : configuredModel || 'openai/gpt-6.2-astra';
}

export function shouldUseOpenRouterInference(chatRequest = {}) {
  if (!chatRequest || typeof chatRequest !== 'object') return false;
  const model = getRequestedInferenceModel(chatRequest);
  if (isKimiK3InferenceModel(model)) return false;
  if (isQwenOpenRouterOnly(model)) return true;
  if (isOpenRouterAuthorization(chatRequest.authorization)) return true;
  if (isDeployedAuthorization(chatRequest.authorization)) return false;
  return resolveConfiguredInferenceProvider(model, chatRequest) ===
    DOCKER_INFERENCE_PROVIDER.OPENROUTER;
}

export function shouldUseGenblazeInference(chatRequest = {}) {
  if (!chatRequest || typeof chatRequest !== 'object') return false;
  if (isGenblazeAuthorization(chatRequest.authorization)) return true;
  if (isDeployedAuthorization(chatRequest.authorization) || isOpenRouterAuthorization(chatRequest.authorization)) {
    return false;
  }
  return resolveConfiguredInferenceProvider(getRequestedInferenceModel(chatRequest), chatRequest) ===
    DOCKER_INFERENCE_PROVIDER.GMICLOUD;
}

export async function createGenblazeChatCompletion(chatRequest = {}, dependencyOverrides = {}) {
  const requestedModel = getRequestedInferenceModel(chatRequest);
  const model = getCanonicalGenblazeInferenceModel(requestedModel);
  if (!hasGenblazeModelMapping(model, chatRequest)) {
    const error = new Error(
      'GMICloud via GenBlaze does not expose an exact compatible model for this inference request.',
    );
    error.code = 'GENBLAZE_MODEL_UNSUPPORTED';
    throw error;
  }
  const client = dependencyOverrides.genblazeClient || getGenblazeClient();
  if (!client) throw new Error('SAMSAR_GENBLAZE_ENABLED is required for GMICloud inference.');
  const {
    assistantBillingRequestId,
    authorization, bypassSamsarExternalInference, samsarExternalInference,
    timeout, timeoutMs, maxRetries, externalMaxRetries,
    reasoning, reasoning_effort, reasoningEffort, effort: requestEffort, ...request
  } = chatRequest || {};
  if (isGPTModel(requestedModel)) {
    for (const key of ['temperature', 'top_p', 'top_logprobs', 'logprobs']) delete request[key];
    if (request.max_tokens !== undefined) {
      request.max_completion_tokens ??= request.max_tokens;
      delete request.max_tokens;
    }
  }
  const legacyReasoningEffort = normalizeString(
    reasoning_effort || reasoning?.effort,
  ).toLowerCase();
  const requestedGPTReasoningEffort = normalizeString(
    requestEffort || reasoningEffort || legacyReasoningEffort,
  ).toLowerCase();
  const requestTimeout = Number(timeout ?? timeoutMs ?? process.env.SAMSAR_GENBLAZE_INFERENCE_TIMEOUT_MS) ||
    DEFAULT_EXTERNAL_INFERENCE_TIMEOUT_MS;
  const completion = await runExternalInferenceWithRetry(
    async ({ signal }) => createStreamingChatCompletion(client,
      await resolveProviderMediaPayload({
        ...request,
        model,
        ...(supportsInferenceEffort(model)
          ? {
            reasoning_effort: getGPT56SolReasoningEffort(
              chatRequest.model,
              requestedGPTReasoningEffort,
            ),
          }
          : GENBLAZE_HIGH_REASONING_MODELS.has(model)
          ? {
            reasoning_effort: GPT_56_SOL_REASONING_EFFORT,
          }
          : legacyReasoningEffort
            ? { reasoning_effort: legacyReasoningEffort }
            : {}),
      }, {
        resolveMediaUrl: dependencyOverrides.resolveMediaUrl,
        serviceName: 'samsar_assistant_query_processor_genblaze_inference',
      }),
      { timeout: requestTimeout, maxRetries: 0, signal },
    ),
    {
      provider: 'gmicloud',
      model,
      timeoutMs: requestTimeout,
      maxRetries: externalMaxRetries ?? maxRetries,
      ...(dependencyOverrides.retryOptions || {}),
    },
  );
  return { ...completion, samsarBilling: { adapter: 'gmicloud', costUsd: completion?.usage?.cost } };
}

export async function createOpenRouterChatCompletion(chatRequest = {}, dependencyOverrides = {}) {
  if (isKimiK3InferenceModel(getRequestedInferenceModel(chatRequest))) {
    throw new Error(
      'Kimi K3 inference supports only the native Kimi API or Samsar API fallback.',
    );
  }
  const client = dependencyOverrides.client || getOpenRouterClient();
  if (!client) throw new Error('OPENROUTER_API_KEY is required for OpenRouter inference.');
  const {
    assistantBillingRequestId,
    authorization, bypassSamsarExternalInference, samsarExternalInference,
    timeout, timeoutMs, maxRetries, externalMaxRetries, reasoning_effort,
    reasoningEffort, effort: requestedEffort, reasoning, ...request
  } = chatRequest || {};
  const requestedModel = getRequestedInferenceModel(chatRequest);
  const legacyReasoningEffort = reasoning?.effort || reasoning_effort;
  const explicitEffort = supportsInferenceEffort(requestedModel)
    ? requestedEffort || reasoningEffort || legacyReasoningEffort
    : legacyReasoningEffort;
  const effort = supportsInferenceEffort(requestedModel)
    ? getGPT56SolReasoningEffort(chatRequest.model, explicitEffort)
    : explicitEffort;
  const qwenRequest = isQwenInferenceModel(requestedModel);
  const configuredTimeout = Number(
    qwenRequest
      ? process.env.OPENROUTER_QWEN_INFERENCE_TIMEOUT_MS
      : process.env.OPENROUTER_INFERENCE_TIMEOUT_MS,
  );
  const defaultTimeout = qwenRequest
    ? DEFAULT_OPENROUTER_QWEN_INFERENCE_TIMEOUT_MS
    : DEFAULT_EXTERNAL_INFERENCE_TIMEOUT_MS;
  const configuredMinimumTimeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? Math.floor(configuredTimeout)
    : defaultTimeout;
  const minimumTimeout = qwenRequest
    ? Math.max(configuredMinimumTimeout, DEFAULT_OPENROUTER_QWEN_INFERENCE_TIMEOUT_MS)
    : configuredMinimumTimeout;
  const requestedTimeout = Number(timeout ?? timeoutMs);
  const requestTimeout = Math.max(
    Number.isFinite(requestedTimeout) && requestedTimeout > 0 ? Math.floor(requestedTimeout) : minimumTimeout,
    minimumTimeout,
  );
  const openRouterModel = getOpenRouterModelForInferenceRequest(chatRequest);
  const payload = buildOpenRouterRequestPayload(request, requestedModel, openRouterModel, effort);
  return runExternalInferenceWithRetry(
    async ({ signal }) => {
      const providerPayload = await resolveProviderMediaPayload(payload, {
        resolveMediaUrl: dependencyOverrides.resolveMediaUrl,
        serviceName: 'samsar_assistant_query_processor_openrouter',
      });
      const completion = await createStreamingChatCompletion(client, providerPayload, {
        timeout: requestTimeout,
        // The adapter owns retries so every attempt gets fresh media URLs.
        maxRetries: 0,
        signal,
      });
      return { ...completion, samsarBilling: { adapter: 'openrouter', costUsd: completion?.usage?.cost } };
    },
    {
      provider: 'openrouter',
      model: openRouterModel,
      timeoutMs: requestTimeout,
      maxRetries: externalMaxRetries ?? maxRetries ?? (
        qwenRequest ? process.env.OPENROUTER_QWEN_MAX_RETRIES : undefined
      ),
      ...(dependencyOverrides.retryOptions || {}),
    },
  );
}

export function getAvailableDefaultInferenceModel() {
  const preferred = normalizeInferenceModel(process.env.USER_INFERENCE_MODEL || process.env.DEFAULT_USER_INFERENCE_MODEL);
  if (!isStandaloneEdition() || resolveConfiguredInferenceProvider(preferred)) return preferred;
  const alternatives = [
    'claude-fable-5.2', 'gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5',
    'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8', 'kimi-k3',
  ];
  return alternatives.find(model => model !== preferred && resolveConfiguredInferenceProvider(model)) || '';
}

export function getRequiredDefaultInferenceModel() {
  const model = getAvailableDefaultInferenceModel();
  if (!model) {
    throw Object.assign(new Error('No inference model is configured for this standalone installation.'), {
      code: 'NO_INFERENCE_MODEL_CONFIGURED',
    });
  }
  return model;
}

function normalizeRequestedInferenceModel(value) {
  const requestedModel = normalizeString(value).toLowerCase();
  if (!requestedModel) {
    return getAvailableDefaultInferenceModel();
  }

  if (isGeminiInferenceModel(requestedModel)) {
    const normalizedGeminiModel = normalizeInferenceModel(requestedModel);
    return isGeminiInferenceModel(normalizedGeminiModel)
      ? normalizedGeminiModel
      : requestedModel;
  }

  const normalizedModel = normalizeInferenceModel(requestedModel);
  const defaultModel = normalizeInferenceModel();
  const gptAlias = requestedModel.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return supportsInferenceEffort(requestedModel) || normalizedModel !== defaultModel ||
    /^GPT(?:61SOL|6ASTRA|56SOL|56|6)(?:HIGH|XHIGH|EXTRAHIGH)?$/.test(gptAlias) ||
    requestedModel === defaultModel ||
    requestedModel.startsWith(`${defaultModel}-`)
    ? normalizedModel
    : requestedModel;
}

function isOpenAICompatibleChatCompletion(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray(value.choices)
  );
}

export function unwrapSamsarExternalChatCompletionResponse(response) {
  const completion = isOpenAICompatibleChatCompletion(response) ? response
    : isOpenAICompatibleChatCompletion(response?.data) ? response.data
    : isOpenAICompatibleChatCompletion(response?.data?.response) ? response.data.response
    : isOpenAICompatibleChatCompletion(response?.response) ? response.response
    : response?.data ?? response;
  const credits = response?.headers?.['x-credits-charged'] ?? response?.data?.creditsCharged ?? response?.creditsCharged;
  if (credits === undefined || credits === null) return completion;
  return Object.assign(completion, { samsarBilling: { adapter: 'samsar', costUsd: Number(credits) / 100 } });
}

export function shouldUseSamsarExternalInference(chatRequest = {}) {
  if (!chatRequest || typeof chatRequest !== 'object') {
    return false;
  }
  const inferenceModel = getRequestedInferenceModel(chatRequest);
  const kimiRequest = isKimiK3InferenceModel(inferenceModel);
  if (isQwenOpenRouterOnly(inferenceModel)) return true;
  if (chatRequest.bypassSamsarExternalInference || chatRequest.samsarExternalInference === false) {
    return false;
  }
  if (isOpenRouterAuthorization(chatRequest.authorization)) {
    return kimiRequest ? Boolean(getExternalClient()) : true;
  }
  if (isGenblazeAuthorization(chatRequest.authorization)) return true;
  if (chatRequest.samsarExternalInference === true || isDeployedAuthorization(chatRequest.authorization)) {
    return (kimiRequest || shouldEnableExternalInference()) && Boolean(getExternalClient());
  }
  const provider = resolveConfiguredInferenceProvider(inferenceModel, chatRequest);
  if (provider === DOCKER_INFERENCE_PROVIDER.OPENROUTER) return true;
  if (provider === DOCKER_INFERENCE_PROVIDER.GMICLOUD) return true;
  return (kimiRequest || shouldEnableExternalInference()) &&
    provider === DOCKER_INFERENCE_PROVIDER.SAMSAR;
}

export async function createSamsarExternalChatCompletion(chatRequest = {}, dependencyOverrides = {}) {
  if (shouldUseGenblazeInference(chatRequest)) {
    return createGenblazeChatCompletion(chatRequest, dependencyOverrides);
  }
  if (shouldUseOpenRouterInference(chatRequest)) {
    return createOpenRouterChatCompletion(chatRequest, dependencyOverrides);
  }
  const client = dependencyOverrides.client || getExternalClient();
  if (!client) {
    throw new Error('SAMSAR_API_KEY is required for Samsar external inference.');
  }

  const {
    assistantBillingRequestId,
    authorization,
    bypassSamsarExternalInference,
    samsarExternalInference,
    timeout,
    timeoutMs,
    maxRetries,
    externalMaxRetries,
    reasoningEffort,
    effort: requestEffort,
    ...payload
  } = chatRequest || {};

  const model = getRequestedInferenceModel(payload);
  const requestedReasoningEffort = requestEffort || payload.reasoning?.effort ||
    payload.reasoning_effort || reasoningEffort;
  const requestTimeout = Number(
    timeout ?? timeoutMs ?? process.env.SAMSAR_EXTERNAL_INFERENCE_TIMEOUT_MS
  ) || DEFAULT_EXTERNAL_INFERENCE_TIMEOUT_MS;
  const requestPayload = {
    ...payload,
    model: getReasoningModelBase(model),
    ...(supportsInferenceEffort(model)
      ? {
        reasoning_effort: getGPT56SolReasoningEffort(
          payload.model,
          requestedReasoningEffort,
        ),
      }
      : isKimiK3InferenceModel(model)
        ? { reasoning_effort: GPT_56_SOL_REASONING_EFFORT }
      : {}),
    timeout: requestTimeout,
  };
  const idempotencyKey = assistantBillingRequestId || randomUUID();
  const response = await runExternalInferenceWithRetry(
    async ({ signal }) => chatRequest.onText ? requestSamsarStream({
      url: `${(normalizeString(process.env.SAMSAR_JS_API_URL || process.env.SAMSAR_API_URL) || DEFAULT_SAMSAR_API_BASE_URL).replace(/\/v[12]\/?$/, '').replace(/\/$/, '')}/v2/external/chat/completions`,
      headers: { Authorization: `Bearer ${normalizeString(process.env.SAMSAR_API_KEY)}`, 'Idempotency-Key': idempotencyKey },
      payload: await resolveProviderMediaPayload(requestPayload, {
        resolveMediaUrl: dependencyOverrides.resolveMediaUrl,
        serviceName: 'samsar_streaming_external_inference',
      }), signal, onText: chatRequest.onText, fetchImpl: dependencyOverrides.fetchImpl || fetch,
    }) : client.createV2ExternalChatCompletion(
      await resolveProviderMediaPayload(requestPayload, {
        resolveMediaUrl: dependencyOverrides.resolveMediaUrl,
        serviceName: 'samsar_assistant_query_processor_external_inference',
      }),
      { signal, idempotencyKey },
    ),
    {
      provider: 'samsar',
      model,
      timeoutMs: requestTimeout,
      maxRetries: externalMaxRetries ?? maxRetries,
      ...(dependencyOverrides.retryOptions || {}),
    },
  );

  const completion = unwrapSamsarExternalChatCompletionResponse(response);
  if (completion && typeof completion === 'object') completion.samsarBilling ||= { adapter: 'samsar' };
  return completion;
}
