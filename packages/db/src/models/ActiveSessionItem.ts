import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const activeSessionItemSchema = new Schema({
    type: String,
    id: String,
  }, {
    _id: true,
    strict: false
  });
  return activeSessionItemSchema;
}
