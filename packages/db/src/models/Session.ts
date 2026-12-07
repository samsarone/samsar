import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    userId: String,
    generations: Array,
    activeSelectedImage: String,
    activeGeneratedImage: String,
    activeOutpaintedImage: String,
    generationStatus: String,
    outpaintStatus: String,
    witnesses: Array,
    intermediates: Array,
    lastWitnessSavedAt: Date,
    generationError: String,
    outpaintError: String,
    activeItemList: Array,
  }, { timestamps: true });
  return schema;
}
