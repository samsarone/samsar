import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const googleOAuthHandoffCodeSchema = new Schema({
    codeHash: { type: String, required: true },
    nonceHash: { type: String, required: true },
    userId: { type: String, required: true },
    redirect: { type: String, required: true },
    isNewUser: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  }, { timestamps: true });

  googleOAuthHandoffCodeSchema.index({ codeHash: 1 }, { unique: true });
  googleOAuthHandoffCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  return googleOAuthHandoffCodeSchema;
}
