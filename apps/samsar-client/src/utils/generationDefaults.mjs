import { parseReasoningModelChoice } from './inferenceModelChoices.mjs';
import { normalizeStoredGPTImageModelKey } from './imageModelAvailability.mjs';
import { normalizeKlingModelKey } from './KlingModel.mjs';

export const DEFAULT_TEXT_MODEL = 'claude-fable-5.2';
// GPT Image 2.6 uses the existing routing and pricing key.
export const DEFAULT_IMAGE_MODEL = 'GPTIMAGE2.5';
export const DEFAULT_VIDEO_MODEL = 'HAPPYWANI2V';
export const DEFAULT_CREATE_DURATION = 60;
export const CREATE_PROMPT_MAX_LENGTH = 4000;
export const CREATE_DURATION_OPTIONS = Object.freeze([10, 30, 60, 90, 120, 180]);
export const CREATE_ASPECT_RATIOS = Object.freeze(['16:9', '9:16', '1:1']);

export function resolveDefaultTextModel(availableModels) {
  if (!availableModels?.length || availableModels.includes(DEFAULT_TEXT_MODEL)) return DEFAULT_TEXT_MODEL;
  return availableModels[0];
}

function textModel(value, fallback) {
  const saved = typeof value === 'string' ? value.trim() : '';
  const choice = parseReasoningModelChoice(saved);
  return choice
    ? `${choice.model}${choice.effort === 'xhigh' ? '-xhigh' : ''}`
    : saved || fallback;
}

function currentExpressVideoPreference(value) {
  const model = normalizeKlingModelKey(value);
  return ['RUNWAYML', 'SEEDANCEI2V', 'COSMOS3SUPERI2V', 'HAPPYHORSEI2V'].includes(model) ? DEFAULT_VIDEO_MODEL : model;
}

export function resolveGenerationModelDefaults(user = {}, defaultTextModel = DEFAULT_TEXT_MODEL) {
  return {
    inferenceModel: textModel(user?.selectedInferenceModel, defaultTextModel),
    assistantModel: textModel(user?.selectedAssistantModel, defaultTextModel),
    imageModel: normalizeStoredGPTImageModelKey(user?.agentImageModel) || DEFAULT_IMAGE_MODEL,
    videoModel: currentExpressVideoPreference(user?.agentVideoModel) || DEFAULT_VIDEO_MODEL,
  };
}

// Account defaults are separate from the other editors' model preferences.
// Older accounts inherit their existing choices until they save Create defaults.
export function resolveCreateDefaults(user = {}, defaultTextModel = DEFAULT_TEXT_MODEL) {
  const legacy = resolveGenerationModelDefaults(user, defaultTextModel);
  const saved = user?.createDefaults || {};
  const inferenceModel = textModel(saved.inferenceModel, legacy.inferenceModel);
  const reasoning = parseReasoningModelChoice(inferenceModel);
  const effort = saved.inferenceEffort || user?.selectedInferenceEffort || reasoning?.effort;
  return {
    inferenceModel: reasoning?.model || inferenceModel,
    imageModel: normalizeStoredGPTImageModelKey(saved.imageModel || legacy.imageModel),
    videoModel: currentExpressVideoPreference(saved.videoModel || legacy.videoModel),
    inferenceEffort: effort === 'xhigh' ? 'xhigh' : 'high',
    duration: CREATE_DURATION_OPTIONS.includes(saved.duration) ? saved.duration : DEFAULT_CREATE_DURATION,
    aspectRatio: CREATE_ASPECT_RATIOS.includes(saved.aspectRatio) ? saved.aspectRatio : '16:9',
    enableSubtitles: saved.enableSubtitles === true,
    subtitleLanguage: saved.subtitleLanguage || '',
  };
}

export function resolvePreferredGenerationModelOption(
  options = [],
  { savedValue, userValue, defaultValue, normalize = (value) => value } = {},
) {
  for (const value of [savedValue, userValue, defaultValue]) {
    if (!value) continue;
    const option = options.find((candidate) => (candidate.value || candidate.key) === normalize(value));
    if (option) return option;
  }
  return options[0] || null;
}
