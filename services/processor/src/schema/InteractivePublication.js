import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

export { INTERACTIVE_PUBLICATION_SCHEMA, INTERACTIVE_VIDEO_MANIFEST_SCHEMA } from '@samsar/db';

export default getModel(mongoose.connection, 'InteractivePublication', { service: 'processor' });
