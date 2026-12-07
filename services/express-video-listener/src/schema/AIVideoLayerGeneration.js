import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'AIVideoLayerGeneration', { service: 'express-video-listener' });
