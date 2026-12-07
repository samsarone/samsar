import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getDefaultUserInferenceModel } from '../consts/InferenceModels.js';

export default getModel(mongoose.connection, 'AssistantQueryGeneration', {
  service: 'processor',
  getDefaultUserInferenceModel,
});
