import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const publicationWithTagsSchema = new Schema({

    publicationId: String,
    sessionId: String,
    tags: [String],

  }, { timestamps: true });
  return publicationWithTagsSchema;
}
