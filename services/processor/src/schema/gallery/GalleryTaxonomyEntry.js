import mongoose from 'mongoose';
import { getSchema } from '@samsar/db';

export default getSchema(mongoose.connection, 'GalleryTaxonomyEntry', { service: 'processor' });
