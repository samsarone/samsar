import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';
import { createClassificationSchema } from './GalleryPublication.js';
import { createSchema as createGenerationModelsSchema } from './generationModelsSchema.js';

export function createSchema(connection: Connection, context: SchemaContext = {}) {
  const { Schema } = connection.base;
  const processor = context.service !== 'generator';
  const publicationSchema = new Schema(
    {
      sessionId: String,
      imageHash: String,
      videoURL: String,
      metadataHash: String,
      tokenId: String,
      generationHash: String,
      creatorInitAllocation: Number,
      creatorInitHash: String,
      // The generator has historically written string identifiers; processor queries populate this reference.
      createdBy: processor ? { type: Schema.Types.ObjectId, ref: 'User' } : { type: String },
      creatorHandle: String,
      slug: String,
      title: String,
      description: String,
      tags: { type: [String], default: processor ? () => [] : undefined },
      categories: { type: [String], default: processor ? () => [] : undefined },
      topics: { type: [String], default: processor ? () => [] : undefined },
      classification: { type: createClassificationSchema(connection), default: processor ? () => ({}) : undefined },
      aspectRatio: String,
      splashImage: { type: String, default: processor ? null : undefined },
      imageModel: { type: String, default: processor ? null : undefined },
      videoModel: { type: String, default: processor ? null : undefined },
      inferenceModel: { type: String, default: processor ? null : undefined },
      generationModels: { type: createGenerationModelsSchema(connection), default: processor ? null : undefined },
      originalPrompt: { type: String, default: processor ? '' : undefined },
      sessionTranscript: {
        type: Schema.Types.Mixed,
        default: processor ? () => ({ scenes: [], sounds: [] }) : undefined,
      },
      sessionLanguage: { type: String, default: null },
      language: { type: String, default: null },
      languageString: { type: String, default: null },
      hasSubtitles: { type: Boolean, default: null },
      has_subtitles: { type: Boolean, default: null },
      likes: {
        count: { type: Number, default: processor ? 0 : undefined },
        likedBy: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: processor ? () => [] : undefined },
      },
      shares: { type: Number, default: processor ? 0 : undefined },
      views: {
        total: { type: Number, default: processor ? 0 : undefined },
        unique: { type: Number, default: processor ? 0 : undefined },
        completed: { type: Number, default: processor ? 0 : undefined },
        watchTimeMs: { type: Number, default: processor ? 0 : undefined },
        averageWatchTimeMs: { type: Number, default: processor ? 0 : undefined },
        averageCompletionRate: { type: Number, default: processor ? 0 : undefined },
        completionSum: Number,
        lastViewedAt: { type: Date, default: processor ? null : undefined },
      },
      galleryMetadata: { type: Schema.Types.Mixed, default: processor ? () => ({}) : undefined },
      recommendation: {
        popularityScore: { type: Number, default: processor ? 0 : undefined },
        trendingScore: { type: Number, default: processor ? 0 : undefined },
        qualityScore: { type: Number, default: processor ? 0 : undefined },
        embeddingVersion: { type: String, default: processor ? null : undefined },
        lastIndexedAt: { type: Date, default: processor ? null : undefined },
        embeddingStatus: { type: String, default: processor ? 'pending' : undefined },
        embeddingLastAttemptAt: { type: Date, default: processor ? null : undefined },
        embeddingLeaseExpiresAt: { type: Date, default: processor ? null : undefined },
        embeddingError: { type: String, default: processor ? null : undefined },
        metadata: { type: Schema.Types.Mixed, default: processor ? () => ({}) : undefined },
      },
      // For publications, store an array of comment references
      comments: { type: [{ type: Schema.Types.ObjectId, ref: 'Comment' }], default: processor ? () => [] : undefined },

      isModerationPending: { type: Boolean, default: processor ? false : undefined },
      isHidden: { type: Boolean, default: processor ? false : undefined },

      moderationReports: {
        type: [{
          reportedBy: { type: Schema.Types.ObjectId, ref: 'User' },
          reason: String,
          createdAt: { type: Date, default: Date.now },
        }],
        default: processor ? () => [] : undefined,
      },
      isDeleted: { type: Boolean, default: processor ? false : undefined },
    },
    { timestamps: true }
  );

  if (processor) {
    publicationSchema.index({ 'views.total': -1, createdAt: -1 });
    publicationSchema.index({ 'recommendation.popularityScore': -1, createdAt: -1 });
    publicationSchema.index({ updatedAt: 1 });
  }
  return publicationSchema;
}
