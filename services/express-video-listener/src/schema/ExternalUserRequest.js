import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export default getModel(mongoose.connection, 'ExternalUserRequest', { service: 'express-video-listener' });
