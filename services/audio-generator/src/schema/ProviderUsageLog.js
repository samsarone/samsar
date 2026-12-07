import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'ProviderUsageLog', { service: 'audio-generator' });
