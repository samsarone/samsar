import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const snowFlakesSchema = new Schema({

    url: String,
    creatorId: String,
    creatorUsername: String,
    createdAt: Date,
    comments: Array,
    likes: Array,

  }, { timestamps: true });
  return snowFlakesSchema;
}
