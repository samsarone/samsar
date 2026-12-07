import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const customNotificationMailerSchema = new Schema({

    sessionId: String,
    notificationType: String,
    status : String, //  'INIT', 'PENDING', 'COMPLETED', 'FAILED'
    sendTime: Date,
    recipientEmail: String,
    userName: String,
    mailSubject: String,
    mailBody: String,
  }, { timestamps: true , strict: false});
  return customNotificationMailerSchema;
}
