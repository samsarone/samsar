import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const assistantQueryProcessor = service === 'assistant-query-processor';

  const schema = new Schema({
    query: String,
    assistantContext: { type: Object, default: null },
    sessionStore: { type: String, enum: ['video', 'workspace'], default: 'video' },
    stream: { type: Boolean, default: false },
    sessionId: String,
    queryId: String,
    assistantSessionVersion: { type: Number, default: 0 },
    status: {
      type: String,
      default: 'pending'
    },
    rowLocked: { type: Boolean, default: false },
    workerLeaseExpiresAt: { type: Date, default: assistantQueryProcessor ? null : undefined },
    modelSettings: { type: Object, default: null },
    expireAt: {
      type: Date,
      default: Date.now,
      expires: 3600,
    },
    inferenceModel: { type: String, default: context.getDefaultUserInferenceModel },
  }, { timestamps: true });
  return schema;
}
