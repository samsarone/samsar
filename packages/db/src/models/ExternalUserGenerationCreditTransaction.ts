import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const externalUserGenerationCreditTransactionSchema = new Schema({
    internalUserId: { type: String, required: true, index: true },
    externalUserId: { type: Schema.Types.ObjectId, ref: 'ExternalUser', required: true, index: true },
    externalIdentityKey: { type: String, default: null, index: true },
    externalProvider: { type: String, default: null, index: true },
    externalUserExternalId: { type: String, default: null, index: true },
    customerSubAccountId: { type: Schema.Types.ObjectId, ref: 'CustomerSubAccount', default: null, index: true },
    customerSubAccountPublicId: { type: String, default: null, index: true },
    customerSubAccountExternalId: { type: String, default: null, index: true },
    amount: { type: Number, required: true, validate: (v: number) => v > 0 && v <= Number.MAX_SAFE_INTEGER },
    direction: { type: String, enum: ['debit', 'credit'], required: true },
    source: { type: String, index: true },
    idempotencyKey: { type: String, default: null },
    metadata: Schema.Types.Mixed,
    balanceAfter: Number,
  }, { timestamps: true });

  externalUserGenerationCreditTransactionSchema.index({ externalUserId: 1, createdAt: -1 });
  externalUserGenerationCreditTransactionSchema.index({ internalUserId: 1, createdAt: -1 });
  externalUserGenerationCreditTransactionSchema.index({ source: 1, createdAt: -1 });

  externalUserGenerationCreditTransactionSchema.index({ idempotencyKey: 1 }, {
    unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  });
  return externalUserGenerationCreditTransactionSchema;
}
