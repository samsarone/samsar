import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

// Financial receipts outlive their queue jobs. Keep expiration off both collections.
export function createMediaBillingSchema(connection: Connection, collection: 'image_billing_requests' | 'video_billing_requests') {
  const { Schema } = connection.base;
  return new Schema({
    _id: String,
    userId: { type: String, required: true, index: true },
    result: Schema.Types.Mixed,
    adapterReceipt: Schema.Types.Mixed,
    context: Schema.Types.Mixed,
    billing: { type: Schema.Types.Mixed, default: null },
    status: { type: String, default: 'PENDING', index: true },
    remainingCredits: Number,
  }, { timestamps: true, collection });
}

export function createSchema(connection: Connection, _context: SchemaContext) {
  return createMediaBillingSchema(connection, 'image_billing_requests');
}
