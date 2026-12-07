import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'FrameGeneration', { service: 'express-video-listener' });
