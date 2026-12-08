import { isVideoModelTemporarilyDisabled } from './VideoModelAvailability.js';

export const EXPRESS_VIDEO_IMAGE_MODEL_KEYS = Object.freeze([
  'GPTIMAGE2.5',
  'NANOBANANAPRO',
  'SEEDREAM',
  'QWENIMAGE3PRO',
  'WAN2.7PRO',
  'KLINGIMAGE4',
]);

export const STANDALONE_PROVIDER_BILLED_EXPRESS_VIDEO_MODEL_KEYS = Object.freeze([
  'SEEDANCE2.0I2V',
  'SEEDANCE2.5I2V',
  'SEEDANCE2.5FLASHI2V',
]);

export const EXPRESS_VIDEO_VIDEO_MODEL_KEYS = Object.freeze([
  'VEO3.1I2V',
  'VEO3.1I2VFAST',
  ...STANDALONE_PROVIDER_BILLED_EXPRESS_VIDEO_MODEL_KEYS,
  'KLINGIMGTOVID4',
  'HAPPYWANI2V',
].filter((modelKey) => !isVideoModelTemporarilyDisabled(modelKey)));

export const TEXT_TO_VIDEO_IMAGE_MODEL_KEYS = EXPRESS_VIDEO_IMAGE_MODEL_KEYS;
export const TEXT_TO_VIDEO_VIDEO_MODEL_KEYS = EXPRESS_VIDEO_VIDEO_MODEL_KEYS;
export const IMAGE_LIST_TO_VIDEO_IMAGE_MODEL_KEYS = EXPRESS_VIDEO_IMAGE_MODEL_KEYS;
export const IMAGE_LIST_TO_VIDEO_VIDEO_MODEL_KEYS = EXPRESS_VIDEO_VIDEO_MODEL_KEYS;

export function isRetiredExpressVideoModel(value) {
  return typeof value === 'string' &&
    ['RUNWAYML', 'SEEDANCEI2V', 'COSMOS3SUPERI2V', 'HAPPYHORSEI2V'].includes(value.trim().toUpperCase());
}

export function currentExpressVideoPreference(value) {
  return isRetiredExpressVideoModel(value) ? '' : value;
}
