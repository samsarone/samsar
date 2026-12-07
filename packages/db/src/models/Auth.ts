import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const authSchema = new Schema({
    codeVerifier: String,
    state: String,

  }, { timestamps: true });
  return authSchema;
}
