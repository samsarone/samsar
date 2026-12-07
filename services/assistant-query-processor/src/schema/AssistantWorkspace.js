import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'AssistantWorkspace', { service: 'assistant-query-processor' });
