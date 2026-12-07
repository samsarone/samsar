import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'task-processor';
  const expressVideoListener = service === 'express-video-listener';
  const taskProcessor = service !== 'audio-generator' && service !== 'express-video-listener';

  const schema = new Schema({
    sessionId: String,
    prompt: String,
    rowLocked: { type: Boolean, default: false },
    generationType: String,
    isInstrumental: { type: Boolean, default: taskProcessor ? false : undefined },
    musicGenerationIds: { type: [String], default: expressVideoListener ? undefined : [] },
    userId: String,
  }, { timestamps: true, strict: !expressVideoListener });
  return schema;
}
