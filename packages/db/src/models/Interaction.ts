import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const interactionSchema = new Schema({
    publicationId: String,
    interactionType: String, // like or comment
    createdBy: String, // address of user
    text: String,
  }, { timestamps: true });
  return interactionSchema;
}
