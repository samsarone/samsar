import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { DEFAULT_LATIN_SUBTITLE_FONT, getSubtitleFontsForLanguage } from '../consts/SubtitleFonts.js';
import { SUPPORTED_LANGUAGES } from '../consts/SupportedLanguages.js';
import { getDefaultUserInferenceModel } from '../consts/InferenceModels.js';
import { CREATE_ASPECT_RATIOS, CREATE_DURATIONS, getDefaultCreateMediaModel } from '../consts/CreateDefaults.js';

export default getModel(mongoose.connection, 'User', {
  service: 'processor',
  getDefaultUserInferenceModel,
  getDefaultCreateMediaModel,
  createDurations: CREATE_DURATIONS,
  createAspectRatios: CREATE_ASPECT_RATIOS,
  supportedLanguages: SUPPORTED_LANGUAGES,
  getSubtitleFontsForLanguage,
  defaultLatinSubtitleFont: DEFAULT_LATIN_SUBTITLE_FONT,
});
