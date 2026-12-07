import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getAvailableDefaultInferenceModel } from '../utils/SamsarExternalInferenceAdapter.js';

export default getModel(mongoose.connection, 'User', {
  service: 'ai-video-layer-generator',
  getDefaultUserInferenceModel: getAvailableDefaultInferenceModel,
});
