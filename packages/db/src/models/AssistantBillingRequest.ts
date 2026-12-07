import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  const { Schema } = connection.base;
  return new Schema({
    _id: String,
    userId: { type: String, index: true },
    scope: String,
    context: Schema.Types.Mixed,
    fingerprint: String,
    status: { type: String, default: 'PENDING', index: true },
    leaseUntil: Date,
    leaseToken: String,
    streamState: Schema.Types.Mixed,
    dispatchStarted: Boolean,
    pricingTimestampMs: Number,
    providerResponse: Schema.Types.Mixed,
    billing: Schema.Types.Mixed,
    result: Schema.Types.Mixed,
    errorMessage: String,
    errorCode: String,
    errorStatus: Number,
  }, { timestamps: true, collection: 'assistant_billing_requests' });
}
