import { getAvailableDefaultInferenceModel } from './SamsarExternalInferenceAdapter.js';
import { supportsInferenceEffort, withInferenceEffort } from './ReasoningModels.js';
import {
  GPT_56_SOL_INFERENCE_MODEL,
  GPT_56_SOL_XHIGH_INFERENCE_MODEL,
  getGPT56SolReasoningEffort,
  normalizeInferenceModel,
} from './InferenceModels.js';

function firstNonEmptyString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim()) || '';
}

function getRequestModel(request = {}) {
  return firstNonEmptyString(
    request.userInferenceModel,
    request.selectedInferenceModel,
    request.inferenceModel,
    request.inference_model,
    request.expressGenerationInferenceModel,
  );
}

function getRequestEffort(request = {}) {
  return firstNonEmptyString(
    request.effort,
    request.inferenceEffort,
    request.selectedInferenceEffort,
    request.reasoningEffort,
    request.reasoning_effort,
    request.reasoning?.effort,
    request.expressGenerationInferenceEffort,
  );
}

function getLegacyModelEffort(model) {
  const normalized = typeof model === 'string'
    ? model.trim().toLowerCase().replace(/[_\s]+/g, '-')
    : '';
  if (!supportsInferenceEffort(model) && !normalized.startsWith(GPT_56_SOL_INFERENCE_MODEL) && !normalized.startsWith('gpt-5.6-sol') && !normalized.startsWith('gpt-6.2-astra')) return '';
  if (normalized.includes('xhigh') || normalized.includes('extra-high')) return 'xhigh';
  return normalized.endsWith('-high') ? 'high' : '';
}

function normalizeAuthorization(value) {
  const normalized = typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[_\s]+/g, '-')
    : '';
  if (normalized === 'native') {
    return 'native';
  }
  if (['deployed', 'samsar', 'samsar-api-key', 'samsar-key'].includes(normalized)) {
    return 'deployed';
  }
  return '';
}

function getRequestAuthorization(request = {}) {
  return firstNormalizedAuthorization(
    request.userInferenceModelAuthorization,
    request.selectedInferenceModelAuthorization,
    request.inferenceModelAuthorization,
    request.inference_model_authorization,
    request.user_inference_model_authorization,
    request.expressGenerationInferenceModelAuthorization,
  );
}

function firstNormalizedAuthorization(...values) {
  for (const value of values) {
    const normalized = normalizeAuthorization(value);
    if (normalized) {
      return normalized;
    }
  }
  return '';
}

export function hasRequestInferenceModel(request = {}) {
  return Boolean(getRequestModel(request));
}

export function hasRequestInferenceAuthorization(request = {}) {
  return Boolean(getRequestAuthorization(request));
}

export function resolveRequestInferenceModel({
  request = {},
  fallbackRequest = {},
  session = {},
  user = {},
  fallback = getAvailableDefaultInferenceModel(),
} = {}) {
  const requestedModel = getRequestModel(request) || getRequestModel(fallbackRequest);
  const sessionModel = firstNonEmptyString(
    session.expressGenerationInferenceModel,
    session.inferenceModel,
    session.inference_model,
  );
  const userModel = firstNonEmptyString(
    user.selectedInferenceModel,
    user.inferenceModel,
  );

  const sourceModel = requestedModel || sessionModel || userModel || fallback;
  return sourceModel ? normalizeInferenceModel(sourceModel) : '';
}

export function resolveRequestInferenceAuthorization({
  request = {},
  fallbackRequest = {},
  session = {},
  user = {},
} = {}) {
  return getRequestAuthorization(request) ||
    getRequestAuthorization(fallbackRequest) ||
    firstNormalizedAuthorization(
      session.expressGenerationInferenceModelAuthorization,
      session.selectedInferenceModelAuthorization,
      session.inferenceModelAuthorization,
      session.inference_model_authorization,
    ) ||
    firstNormalizedAuthorization(
      user.selectedInferenceModelAuthorization,
      user.inferenceModelAuthorization,
      user.inference_model_authorization,
    ) ||
    undefined;
}

export function resolveRequestInferenceEffort({
  request = {},
  fallbackRequest = {},
  session = {},
  user = {},
  fallback = getAvailableDefaultInferenceModel(),
} = {}) {
  const requestedModel = getRequestModel(request) || getRequestModel(fallbackRequest);
  const sessionModel = firstNonEmptyString(
    session.expressGenerationInferenceModel,
    session.inferenceModel,
    session.inference_model,
  );
  const userModel = firstNonEmptyString(user.selectedInferenceModel, user.inferenceModel);
  const sourceModel = requestedModel || sessionModel || userModel || fallback;
  if (!sourceModel) return undefined;
  const normalizedModel = normalizeInferenceModel(sourceModel);
  if (
    !supportsInferenceEffort(normalizedModel)
  ) {
    return undefined;
  }
  return getGPT56SolReasoningEffort(
    sourceModel,
    getRequestEffort(request) ||
      getRequestEffort(fallbackRequest) ||
      getLegacyModelEffort(requestedModel) ||
      firstNonEmptyString(
        session.expressGenerationInferenceEffort,
        session.inferenceEffort,
        session.inference_effort,
        session.selectedInferenceEffort,
      ) ||
      getLegacyModelEffort(sessionModel) ||
      user.selectedInferenceEffort ||
      getLegacyModelEffort(userModel),
  );
}

export function resolveRequestInferenceSettings(context = {}) {
  const effort = resolveRequestInferenceEffort(context);
  const model = resolveRequestInferenceModel(context);
  return {
    model: withInferenceEffort(model, effort),
    ...(effort ? { effort } : {}),
    authorization: resolveRequestInferenceAuthorization(context),
  };
}

export function withInferenceAuthorization(payload, authorization) {
  const normalizedAuthorization = normalizeAuthorization(authorization);
  return normalizedAuthorization
    ? { ...payload, authorization: normalizedAuthorization }
    : payload;
}
