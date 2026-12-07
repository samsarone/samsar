import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const mailProcessor = service === 'mail-processor';

  const schema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    stripeCustomerId: { type: String, index: true },
    stripeInvoiceId: { type: String, index: true },
    invoicePdfUrl: String,
    invoiceHostedUrl: String,
    invoiceS3Key: String,
    invoiceS3Bucket: String,
    amountPaidCents: Number,
    currency: { type: String, default: 'usd' },
    creditsApplied: { type: Number, default: 0 },
    paymentType: { type: String, default: 'auto_recharge' },
    email: String,
    notificationType: { type: String, default: 'AUTO_RECHARGE' },
    status: { type: String, default: 'PENDING', index: true },
    sendAfter: { type: Date, default: () => new Date() },
    retryCount: { type: Number, default: mailProcessor ? 0 : undefined },
    processingAttempts: { type: Number, default: mailProcessor ? 0 : undefined },
    processingStartedAt: Date,
    processingFinishedAt: Date,
    lastRetryAt: Date,
    failedAt: Date,
    lastErrorMessage: String,
    lastErrorCode: String,
    errorMessage: String,
    errorCode: String,
    retryableFailure: Boolean,
    metadata: Schema.Types.Mixed,
  }, { timestamps: true });

  schema.index({ sendAfter: 1, status: 1 });
  return schema;
}
