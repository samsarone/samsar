import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { getAvailableDefaultInferenceModel } from '../SamsarExternalInferenceAdapter.js';

export default getModel(mongoose.connection, 'AssistantQueryGeneration', {
  service: 'assistant-query-processor',
  getDefaultUserInferenceModel: getAvailableDefaultInferenceModel,
});
