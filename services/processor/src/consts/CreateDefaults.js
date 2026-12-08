import { normalizeSupportedLanguage } from './SupportedLanguages.js';
import { IMAGE_MODEL_PRICES, VIDEO_MODEL_PRICES } from './ModelPrices.js';
import { currentExpressVideoPreference, TEXT_TO_VIDEO_IMAGE_MODEL_KEYS, TEXT_TO_VIDEO_VIDEO_MODEL_KEYS } from './ExpressVideoModelOptions.js';
import { getExpressVideoPricingDistributionPerSecond } from './pricing/ExpressVideoPricingDistribution.js';
import { filterModelsForDeploymentAvailability } from '../models/api/DeploymentModelConfig.js';
import { isStandaloneEdition } from '../utils/EnvironmentUtils.js';
import { DEFAULT_USER_INFERENCE_MODEL, INFERENCE_MODEL_OPTIONS, getDefaultUserInferenceModel, normalizeSupportedInferenceModel } from './InferenceModels.js';
import { normalizeStoredGPTImageModelKey } from './GPTImageModelKeys.js';
import { normalizeKlingModelKey } from '../utils/KlingModel.js';
import { getReasoningModelBase, resolveInferenceEffort } from '../inference/ReasoningModels.js';

export const CREATE_DURATIONS = Object.freeze([10, 30, 60, 90, 120, 180]);
export const CREATE_ASPECT_RATIOS = Object.freeze(['16:9', '9:16', '1:1']);
export const SYSTEM_CREATE_DEFAULTS = Object.freeze({
  inferenceModel: DEFAULT_USER_INFERENCE_MODEL,
  imageModel: 'GPTIMAGE2.5',
  videoModel: 'HAPPYWANI2V',
  inferenceEffort: 'high',
  duration: 60,
  aspectRatio: '16:9',
  enableSubtitles: false,
  subtitleLanguage: '',
});

function expressOptions(prices, keys) {
  return keys.filter((key) => prices.some((model) => model.key === key && model.isExpressModel === true)
    || getExpressVideoPricingDistributionPerSecond(key)?.total != null)
    .map((value) => ({ value }));
}

const createModelOptions = {
  inferenceModel: INFERENCE_MODEL_OPTIONS.filter((option) => option.exposeInCatalog !== false),
  imageModel: expressOptions(IMAGE_MODEL_PRICES, TEXT_TO_VIDEO_IMAGE_MODEL_KEYS),
  videoModel: expressOptions(VIDEO_MODEL_PRICES, TEXT_TO_VIDEO_VIDEO_MODEL_KEYS),
};

// Use the same exposed text-to-video models and deployment policy as /video/supported_models.
function availableModelValues(field) {
  return filterModelsForDeploymentAvailability(createModelOptions[field]).map((option) => option.value);
}

export function getCreateDefaultModelValues() {
  return Object.fromEntries(Object.keys(createModelOptions).map((field) => [field, availableModelValues(field)]));
}

export function getDefaultCreateMediaModel(field) {
  const preferred = SYSTEM_CREATE_DEFAULTS[field];
  if (!isStandaloneEdition()) return preferred;
  const available = availableModelValues(field);
  return available.includes(preferred) ? preferred : available[0] || '';
}

const text = (value) => typeof value === 'string' ? value.trim() : '';

// Check deployment availability only for the implicit default. A removed model
// remains visible as an unavailable preference instead of being silently reset.
export function resolveCreateDefaults(user = {}) {
  const saved = user?.createDefaults || {};
  const rawModel = text(saved.inferenceModel) || text(user?.selectedInferenceModel) || getDefaultUserInferenceModel();
  const inferenceModel = normalizeSupportedInferenceModel(rawModel) || rawModel;
  const legacyEffort = typeof user?.$isDefault === 'function' && user.$isDefault('selectedInferenceEffort')
    ? undefined : user?.selectedInferenceEffort;
  return {
    inferenceModel: getReasoningModelBase(inferenceModel),
    imageModel: normalizeStoredGPTImageModelKey(text(saved.imageModel) || text(user?.agentImageModel)) || getDefaultCreateMediaModel('imageModel'),
    videoModel: currentExpressVideoPreference(normalizeKlingModelKey(text(saved.videoModel) || text(user?.agentVideoModel))) || getDefaultCreateMediaModel('videoModel'),
    inferenceEffort: resolveInferenceEffort(inferenceModel, saved.inferenceEffort || legacyEffort),
    duration: CREATE_DURATIONS.includes(saved.duration) ? saved.duration : SYSTEM_CREATE_DEFAULTS.duration,
    aspectRatio: CREATE_ASPECT_RATIOS.includes(saved.aspectRatio) ? saved.aspectRatio : SYSTEM_CREATE_DEFAULTS.aspectRatio,
    subtitleLanguage: normalizeSupportedLanguage(saved.subtitleLanguage) || '',
    enableSubtitles: typeof saved.enableSubtitles === 'boolean' ? saved.enableSubtitles : SYSTEM_CREATE_DEFAULTS.enableSubtitles,
  };
}
