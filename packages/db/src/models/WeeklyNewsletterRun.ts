import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const weeklyNewsletterRunSchema = new Schema({
    periodKey: { type: String, unique: true },
    periodStart: Date,
    periodEnd: Date,
    status: String,
    postCount: { type: Number, default: 0 },
    recipientCount: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    errorMessage: String,
    startedAt: Date,
    finishedAt: Date,
  }, { timestamps: true });
  return weeklyNewsletterRunSchema;
}
