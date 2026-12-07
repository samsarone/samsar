import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    url: String,
    remoteUrl: String,
    description: String,
    prompt: String,
    sessionId: String,
    layerId: String,
    userId: String,
    model: String,
    audioPrompt: String,
    duration: Number,
    generationType: { type: String, default: 'ai_video' },
    thumbnailPath: String,
    endThumbnailPath: String,
    thumbnailVideoPath: String,
    thumbnailVideoRemoteUrl: String,
  }, { timestamps: true });

  if (context.service !== 'ai-video-layer-generator') schema.index({ sessionId: 1 });
  return schema;
}
