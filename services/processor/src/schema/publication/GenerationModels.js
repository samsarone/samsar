import mongoose from 'mongoose';
import { getSchema } from '@samsar/db';

export const generationModelsSchema = getSchema(mongoose.connection, 'generationModelsSchema', { service: 'processor' });
