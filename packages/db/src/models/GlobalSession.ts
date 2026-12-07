import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const generator = service === 'generator';

  const schema = new Schema({
    sessionId: { type: String, required: true, unique: true },
    sessionType: { type: String, enum: ['image', 'video', 'audio'], required: true },
    requestId: { type: String },
    provider: { type: String },
    userId: { type: String },
    metadata: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, default: 'PENDING' },
    errorMessage: { type: String },
    resultUrl: { type: String },
    resultUrls: { type: [String], default: [] },
    thumbnailUrl: { type: String },
    inputUrl: { type: String },
    inputUrls: { type: [String], default: [] },
    requestType: { type: String, enum: ['API', 'APP'], default: generator ? undefined : null },
    sessionSubType: { type: String },
    apiSessionId: { type: String },
  }, { timestamps: true });
  return schema;
}
