import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'ProviderUsageLog', { service: 'ai-video-layer-generator' });
