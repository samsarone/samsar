import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const introSessionSchema = new Schema({
    sessionId: String,
    sessionName: String,
    sessionDescription: String,
    sessionCategory: String,
    sessionFrameImage: String,
  }, { timestamps: true });
  return introSessionSchema;
}
