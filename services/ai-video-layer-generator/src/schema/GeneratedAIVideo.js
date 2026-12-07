import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'GeneratedAIVideo', { service: 'ai-video-layer-generator' });
