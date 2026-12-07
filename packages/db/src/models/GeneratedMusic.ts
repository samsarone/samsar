import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    url: String,
    description: String,
    prompt: String,
    sessionId: String,
    userId: String,
    title: String,
    tags: [String],
    lyric: String,
    duration: Number,
    generationType: String,
    libraryType: String,
    speakerCharacterName: String,
    volume: Number,
    generationMeta: Object,
  }, { timestamps: true });
  return schema;
}
