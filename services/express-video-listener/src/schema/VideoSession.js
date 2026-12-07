import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { DEFAULT_LATIN_SUBTITLE_FONT } from '../consts/SubtitleFonts.js';

export default getModel(mongoose.connection, 'VideoSession', {
  service: 'express-video-listener',
  defaultLatinSubtitleFont: DEFAULT_LATIN_SUBTITLE_FONT,
});
