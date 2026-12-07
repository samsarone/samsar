import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    email: String,
    userName: String,
    subject: String,
    message: String,
    status: String,
    sendTime: Date,
    sentTime: Date,
    error: String,
    errorTime: Date,
    mailType: String,
  }, { timestamps: true });
  return schema;
}
