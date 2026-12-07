import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const commentSchema = new Schema(
    {
      publicationId: {
        type: Schema.Types.ObjectId,
        ref: 'Publication',
        required: true,
      },
      text: { type: String, required: true },
      createdBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
      creatorHandle: {
        type: String,
        required: true,
      },
      likes: {
        count: { type: Number, default: 0 },
        likedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
      },
      // Self reference for infinite replies
      replies: [{ type: Schema.Types.ObjectId, ref: 'Comment' }],
    },
    { timestamps: true }
  );

  commentSchema.index({ publicationId: 1, createdAt: -1 });
  return commentSchema;
}
