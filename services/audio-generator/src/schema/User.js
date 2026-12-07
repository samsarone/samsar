import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getAvailableDefaultInferenceModel } from '../inference/SamsarExternalInferenceAdapter.js';

export default getModel(mongoose.connection, 'User', {
  service: 'audio-generator',
  getDefaultUserInferenceModel: getAvailableDefaultInferenceModel,
});
