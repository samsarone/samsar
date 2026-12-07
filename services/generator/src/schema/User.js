import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getAvailableDefaultInferenceModel } from '../inference/SamsarExternalInferenceAdapter.js';

export const User = getModel(mongoose.connection, 'User', {
  service: 'generator',
  getDefaultUserInferenceModel: getAvailableDefaultInferenceModel,
});
