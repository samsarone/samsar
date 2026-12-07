import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const service = context.service ?? 'processor';
  const ownsTeamIndexes = service === 'express-video-listener' || service === 'ai-video-layer-generator';
  const schema = new Schema({
    userId: { type: String, required: true, index: true },
    teamOwnerUserId: { type: String, index: ownsTeamIndexes },
    teamMemberUserId: { type: String, index: ownsTeamIndexes },
    teamMemberName: String,
    teamMemberEmail: { type: String, index: ownsTeamIndexes },
    sessionId: { type: String, index: true },
    layerId: String,
    audioLayerId: String,
    localRequestId: { type: String, index: true },
    providerRequestId: String,
    idempotencyKey: { type: String, index: true },
    requestType: { type: String, index: true },
    callType: String,
    jobType: String,
    provider: { type: String, index: true },
    authorizationProvider: String,
    model: String,
    status: { type: String, default: 'requested' },
    source: String,
    service: String,
    metadata: { type: Schema.Types.Mixed, default: {} },
  }, { timestamps: true, strict: false, collection: 'provider_usage_logs' });

  schema.index({ userId: 1, createdAt: -1 });
  if (ownsTeamIndexes) schema.index({ userId: 1, teamMemberEmail: 1, createdAt: -1 });
  if (service === 'processor') schema.index({ userId: 1, createdAt: -1, _id: -1 });
  schema.index({ sessionId: 1, createdAt: -1 });
  return schema;
}
