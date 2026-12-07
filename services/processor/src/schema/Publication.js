import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export const Comment = getModel(mongoose.connection, 'Comment', { service: 'processor' });
export const Publication = getModel(mongoose.connection, 'Publication', { service: 'processor' });
