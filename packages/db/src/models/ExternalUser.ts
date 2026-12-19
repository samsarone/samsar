import { guardWallet } from '../credits.js';
import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const processor = service !== 'express-video-listener';

  const schema = new Schema({
    internalUserId: { type: String, required: true, index: true },
    provider: { type: String, required: true, trim: true, lowercase: true },
    externalUserId: { type: String, required: true, trim: true },
    uniqueKey: { type: String, default: processor ? null : undefined, trim: true, ...(processor ? { unique: true, sparse: true, index: true } : {}) },
    externalAppId: { type: String, default: null },
    externalCompanyId: { type: String, default: null },
    externalAccountId: { type: String, default: null },
    customerSubAccountId: { type: Schema.Types.ObjectId, ref: 'CustomerSubAccount', default: processor ? null : undefined, index: processor },
    customerSubAccountPublicId: { type: String, default: processor ? null : undefined, index: processor },
    customerSubAccountExternalId: { type: String, default: processor ? null : undefined, index: processor },
    externalIdentityKey: { type: String, required: true, unique: true, index: true },
    email: { type: String, default: null },
    username: { type: String, default: null },
    displayName: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    userType: { type: String, default: processor ? null : undefined, index: processor },
    browserInstallation: { type: Object, default: processor ? null : undefined },
    metadata: { type: Object, default: {} },
    creditOperationMarkers: { type: Schema.Types.Mixed, default: undefined, select: false },
    generationCredits: { type: Number, default: 0 },
    assistantSystemPrompt: { type: String, default: processor ? null : undefined },
    externalApiKey: { type: String, default: null, index: true, unique: true, sparse: true },
    externalApiKeyCreatedAt: { type: Date, default: null },
    externalApiKeyLastUsedAt: { type: Date, default: null },
    totalRequests: { type: Number, default: 0 },
    totalCreditsUsed: { type: Number, default: 0 },
    totalCreditsRefunded: { type: Number, default: 0 },
    totalCreditsPurchased: { type: Number, default: 0 },
    lastRequestAt: { type: Date, default: null },
    lastPurchaseAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: null },
  }, { timestamps: true, strict: false });
  guardWallet(schema, 'ExternalUser');
  return schema;
}
