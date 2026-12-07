import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const mailProcessor = service === 'mail-processor';

  const schema = new Schema({
    sessionId: String,
    notificationType: String,
    status: String,
    sendTime: Date,
    retryCount: { type: Number, default: mailProcessor ? 0 : undefined },
    processingAttempts: { type: Number, default: mailProcessor ? 0 : undefined },
    processingStartedAt: Date,
    lastRetryAt: Date,
    failedAt: Date,
    lastErrorMessage: String,
    lastErrorCode: String,
    errorMessage: String,
    errorCode: String,
    retryableFailure: Boolean,
    recipientEmail: String,
    sessionLink: String,
    downloadLink: String,
    userName: String,
    chargeType: String,
    paymentType: String,
    paymentStatus: String,
    amountPaidCents: Number,
    currency: String,
    paymentDate: Date,
    billingReason: String,
    productSummary: String,
    creditsApplied: Number,
    stripeInvoiceId: String,
    stripeInvoiceNumber: String,
    paymentIntentId: String,
    receiptUrl: String,
    receiptS3Key: String,
    receiptS3Bucket: String,
    hostedInvoiceUrl: String,
    invoicePdfUrl: String,
  }, { timestamps: true, strict: false });

  if (mailProcessor) schema.index({ status: 1, sendTime: 1, createdAt: 1 });
  return schema;
}
