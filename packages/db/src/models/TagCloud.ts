import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const tagCloudSchema = new Schema({
    tagName: String,
    numPublications: Number,
    numUsers: Number,

    publications: [String],

  }, { timestamps: true });
  return tagCloudSchema;
}
