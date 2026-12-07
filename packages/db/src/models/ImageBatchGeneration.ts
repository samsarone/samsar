import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const expressVideoListener = service === 'express-video-listener';
  const processor = service !== 'express-video-listener' && service !== 'generator';

  const schema = new Schema({
    layers: { type: [
      {
        prompt: String,
        status: String, // INIT , PENDING, COMPLETED, CANCELLED, FAILED
        image: String,
        layerId: String,
      }
    ], default: expressVideoListener ? undefined : [] },
    sessionId: String,
    animationType: String,
    userId: String,
    themeKeywords: String,
    expireAt: {
      type: Date,
      default: expressVideoListener ? undefined : Date.now,
      ...(expressVideoListener ? {} : { expires: 3600 }),
    },
    aspectRatio: { type: String, default: processor ? '1:1' : undefined },
  }, { timestamps: true, strict: !expressVideoListener });
  return schema;
}
