import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getAvailableDefaultInferenceModel } from '../ai_utils/SamsarExternalInferenceAdapter.js';
import { DEFAULT_LATIN_SUBTITLE_FONT, getSubtitleFontsForLanguage } from '../consts/SubtitleFonts.js';

export default getModel(mongoose.connection, 'User', {
  service: 'express-video-listener',
  getDefaultUserInferenceModel: getAvailableDefaultInferenceModel,
  getSubtitleFontsForLanguage,
  defaultLatinSubtitleFont: DEFAULT_LATIN_SUBTITLE_FONT,
});
