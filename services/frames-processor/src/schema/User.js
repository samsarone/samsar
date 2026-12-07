import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { DEFAULT_LATIN_SUBTITLE_FONT, getSubtitleFontsForLanguage } from '../consts/SubtitleFonts.js';

export default getModel(mongoose.connection, 'User', {
  service: 'frames-processor',
  getSubtitleFontsForLanguage,
  defaultLatinSubtitleFont: DEFAULT_LATIN_SUBTITLE_FONT,
});
