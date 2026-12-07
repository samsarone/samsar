import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const generator = service === 'generator';

  const schema = new Schema({
    videoSessionId: String,
    renderPathId: { type: String, default: generator ? undefined : null },
    renderPlanVersion: { type: Number, default: generator ? undefined : null },
    isPremium: { type: Boolean, default: false },
    rowLocked: { type: Boolean, default: false },
    expireAt: {
      type: Date,
      default: Date.now,
      expires: 3600,
    },
    numRetries: { type: Number, default: generator ? undefined : 0 },
  }, { timestamps: true });

  if (!generator && service !== 'video-generator') {
    schema.index({
      videoSessionId: 1,
      renderPathId: 1,
      renderPlanVersion: 1,
    });
  }
  return schema;
}
