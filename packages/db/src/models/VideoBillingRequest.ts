import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';
import { createMediaBillingSchema } from './ImageBillingRequest.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  return createMediaBillingSchema(connection, 'video_billing_requests');
}
