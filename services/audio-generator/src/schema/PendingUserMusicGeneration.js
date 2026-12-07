import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'PendingUserMusicGeneration', { service: 'audio-generator' });
