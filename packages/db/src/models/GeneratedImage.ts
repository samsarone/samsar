import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    url: String,
    description: String,
    prompt: String,
    sessionId: String,
    userId: String,
    generationType: String,
    model: String,
    aspectRatio: String,
    sourceRequestId: String,
    sourceProviderRequestId: String,
  }, { timestamps: true });

  if (context.service !== 'generator') schema.index({ sessionId: 1 });
  return schema;
}
