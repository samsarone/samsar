import { normalizeSupportedLanguage } from '../consts/SupportedLanguages.js';
import User from '../schema/User.js';
import { getDBConnectionString } from './DBString.js';
import { CREATE_ASPECT_RATIOS, CREATE_DURATIONS, getCreateDefaultModelValues, resolveCreateDefaults } from '../consts/CreateDefaults.js';
import { normalizeSupportedInferenceModel } from '../consts/InferenceModels.js';
import { IMAGE_GENERAITON_MODEL_TYPES, VIDEO_GENERATION_MODEL_TYPES } from '../consts/ModelTypes.js';
import { normalizeStoredGPTImageModelKey } from '../consts/GPTImageModelKeys.js';
import { normalizeKlingModelKey } from '../utils/KlingModel.js';
import { getReasoningModelBase, resolveInferenceEffort } from '../inference/ReasoningModels.js';

export { getCreateDefaultModelValues };

const FIELDS = Object.freeze(['inferenceModel', 'imageModel', 'videoModel', 'inferenceEffort', 'duration', 'aspectRatio', 'enableSubtitles', 'subtitleLanguage']);
const invalid = (message) => Object.assign(new Error(message), { status: 400 });

export function validateCreateDefaults(payload, user = {}, available = getCreateDefaultModelValues()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw invalid('createDefaults must be an object.');
  for (const key of Object.keys(payload)) {
    if (!FIELDS.includes(key)) throw invalid(`Unknown Create default: ${key}.`);
  }
  const next = { ...resolveCreateDefaults(user), ...payload };
  for (const key of ['inferenceModel', 'imageModel', 'videoModel']) {
    if (typeof next[key] !== 'string' || !next[key].trim()) throw invalid(`${key} must be a supported model.`);
    next[key] = next[key].trim();
  }
  const normalizedInference = normalizeSupportedInferenceModel(next.inferenceModel);
  if (!normalizedInference) throw invalid('inferenceModel must be a supported text-to-video model.');
  if (Object.hasOwn(payload, 'inferenceModel') && !Object.hasOwn(payload, 'inferenceEffort') && /-xhigh$/.test(normalizedInference)) {
    next.inferenceEffort = resolveInferenceEffort(normalizedInference);
  }
  next.inferenceModel = getReasoningModelBase(normalizedInference);
  next.imageModel = normalizeStoredGPTImageModelKey(next.imageModel);
  next.videoModel = normalizeKlingModelKey(next.videoModel);
  for (const key of ['inferenceModel', 'imageModel', 'videoModel']) {
    if (!available[key]?.includes(next[key])) throw invalid(`${key} is unavailable for text-to-video generation. Choose a supported model.`);
  }
  if (!['high', 'xhigh'].includes(next.inferenceEffort)) throw invalid('inferenceEffort must be high or xhigh.');
  if (!CREATE_DURATIONS.includes(next.duration)) throw invalid(`duration must be one of ${CREATE_DURATIONS.join(', ')} seconds.`);
  if (!CREATE_ASPECT_RATIOS.includes(next.aspectRatio)) throw invalid('aspectRatio must be 16:9, 9:16, or 1:1.');
  for (const [key, catalog] of [['imageModel', IMAGE_GENERAITON_MODEL_TYPES], ['videoModel', VIDEO_GENERATION_MODEL_TYPES]]) {
    const ratios = catalog.find((model) => model.key === next[key])?.supportedAspectRatios;
    if (Array.isArray(ratios) && !ratios.includes(next.aspectRatio)) {
      throw invalid(`${key} does not support ${next.aspectRatio}. Choose a compatible aspect ratio or model.`);
    }
  }
  if (typeof next.enableSubtitles !== 'boolean') throw invalid('enableSubtitles must be a boolean.');
  if (next.subtitleLanguage !== '') {
    const language = normalizeSupportedLanguage(next.subtitleLanguage);
    if (!language) throw invalid('subtitleLanguage must be a supported language or empty to follow the audio.');
    next.subtitleLanguage = language;
  }
  return next;
}

async function findUser(userId) {
  await getDBConnectionString();
  const user = await User.findById(userId);
  if (!user) throw Object.assign(new Error('User not found.'), { status: 404 });
  return user;
}

export async function getUserCreateDefaults(userId) {
  return resolveCreateDefaults(await findUser(userId));
}

export async function updateUserCreateDefaults(userId, payload) {
  // Two controls may save concurrently. Revalidate the merged settings against
  // the newest preferences if another request changed them after our read.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const user = await findUser(userId);
    const createDefaults = validateCreateDefaults(payload, user);
    const previous = Object.fromEntries(FIELDS.map((field) => [
      `createDefaults.${field}`, user.createDefaults?.[field] ?? null,
    ]));
    const updated = await User.findOneAndUpdate(
      { _id: userId, ...previous }, { $set: { createDefaults } }, { new: true, runValidators: true },
    );
    if (updated) return resolveCreateDefaults(updated);
  }
  throw Object.assign(new Error('Create defaults changed during the update. Please retry.'), { status: 409 });
}
