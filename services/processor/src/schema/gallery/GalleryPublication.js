import mongoose from 'mongoose';
import { getSchema } from '@samsar/db';

export default getSchema(mongoose.connection, 'GalleryPublication', { service: 'processor' });
