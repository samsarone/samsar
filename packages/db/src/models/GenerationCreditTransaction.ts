import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const ownsIdempotencyIndex = context.service !== 'express-video-listener';
  const schema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    apiKeyId: { type: Schema.Types.ObjectId, default: null, index: ownsIdempotencyIndex },
    amount: { type: Number, required: true, validate: (v: number) => v > 0 && v <= Number.MAX_SAFE_INTEGER },
    direction: { type: String, enum: ['debit', 'credit'], required: true },
    source: { type: String, index: true },
    idempotencyKey: { type: String, default: ownsIdempotencyIndex ? null : undefined },
    metadata: Schema.Types.Mixed,
    balanceAfter: Number,
  }, { timestamps: true, collection: 'generationcredittransactions' });

  schema.index({ userId: 1, createdAt: -1 });
  if (ownsIdempotencyIndex) schema.index({ userId: 1, apiKeyId: 1, createdAt: -1 });
  schema.index({ source: 1, createdAt: -1 });
  if (ownsIdempotencyIndex) {
    schema.index({ idempotencyKey: 1 }, {
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: 'string' } },
    });
  }
  return schema;
}
