import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, _context: SchemaContext) {
  const { Schema } = connection.base;
  const schema = new Schema({
    // One conversation per owner and workspace for pages without a video project.
    userId: { type: String, required: true },
    workspace: { type: String, enum: ['audio', 'create'], required: true },
    sessionMessages: { type: [Object], default: [] },
    assistantStream: { type: Object, default: null },
    assistantSessionVersion: { type: Number, default: 0 },
    sessionMessageGenerationPending: { type: Boolean, default: false },
    sessionMessageGenerationError: { type: String, default: null },
  }, { timestamps: true, collection: 'assistant_workspaces' });
  return schema;
}
