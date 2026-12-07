import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const weeklyNewsletterDeliverySchema = new Schema({
    periodKey: { type: String, required: true },
    recipientEmail: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    runId: { type: Schema.Types.ObjectId, ref: 'WeeklyNewsletterRun' },
    status: { type: String, default: 'PROCESSING' },
    postCount: { type: Number, default: 0 },
    attemptedAt: Date,
    sentAt: Date,
    failedAt: Date,
    errorMessage: String,
    errorCode: String,
  }, { timestamps: true });

  weeklyNewsletterDeliverySchema.index({ periodKey: 1, recipientEmail: 1 }, { unique: true });
  weeklyNewsletterDeliverySchema.index({ periodKey: 1, status: 1 });
  return weeklyNewsletterDeliverySchema;
}
