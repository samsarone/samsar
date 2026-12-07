import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const templateSchema = new Schema({
    fileName: String,
    keywords: Array,
  });
  return templateSchema;
}
