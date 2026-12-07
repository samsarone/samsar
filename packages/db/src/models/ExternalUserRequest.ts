import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const processor = service !== 'express-video-listener';

  const schema = new Schema({
    externalRequestId: { type: String, required: true, unique: true, index: true },
    internalUserId: { type: String, required: true, index: true },
    externalUserId: { type: Schema.Types.ObjectId, ref: 'ExternalUser', required: true, index: true },
    externalIdentityKey: { type: String, required: true, index: true },
    customerSubAccountId: { type: Schema.Types.ObjectId, ref: 'CustomerSubAccount', default: processor ? null : undefined, index: processor },
    customerSubAccountPublicId: { type: String, default: processor ? null : undefined, index: processor },
    customerSubAccountExternalId: { type: String, default: processor ? null : undefined, index: processor },
    routeKey: { type: String, required: true },
    upstreamRequestId: { type: String, default: null, index: true },
    upstreamSessionId: { type: String, default: null, index: true },
    status: { type: String, default: 'PENDING' },
    refundSettlement: { type: Schema.Types.Mixed, default: undefined },
    refundCeilingCredits: { type: Number, default: undefined },
    billingAccount: { type: Schema.Types.Mixed, default: undefined },
    creditsCharged: { type: Number, default: 0 },
    creditsRefunded: { type: Number, default: 0 },
    remainingCreditsSnapshot: { type: Number, default: null },
    webhookUrl: { type: String, default: null },
    resultUrl: { type: String, default: null },
    requestPayload: { type: Object, default: {} },
    responsePayload: { type: Object, default: {} },
    errorMessage: { type: String, default: null },
    metadata: { type: Object, default: {} },
  }, { timestamps: true, strict: false });

  if (processor) schema.index({ 'refundSettlement.pendingOperation.id': 1 });
  return schema;
}
