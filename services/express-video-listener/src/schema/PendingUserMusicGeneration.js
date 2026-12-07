import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'PendingUserMusicGeneration', { service: 'express-video-listener' });
