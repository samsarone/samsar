import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  // Keep omitted values consistent with the caller’s existing writes and document hydration.
  const service = context.service ?? 'processor';
  const audioGenerator = service === 'audio-generator';
  const expressVideoListener = service === 'express-video-listener';
  const processor = service !== 'audio-generator' && service !== 'express-video-listener';

  const schema = new Schema({
    userId: String,
    sessionId: String,
    // Untagged generations use the existing video-session or standalone audio handling.
    pipelineType: { type: String, enum: ['T2V', 'T2MV'] },
    prompt: String,
    rowLocked: { type: Boolean, default: false },
    generationType: String,
    isInstrumental: { type: Boolean, default: expressVideoListener ? undefined : false },
    musicGenerationIds: { type: [String], default: expressVideoListener ? undefined : [] },
    musicGenerationStatus: String,
    audioLayerId: String,
    speaker: String,
    speakerVoiceId: String,
    speakerLabel: String,
    speakerDetails: Object,
    languageCode: String,
    languageCodes: { type: [String], default: expressVideoListener ? undefined : [] },
    model: String,
    generationId: String,
    duration: Number,
    requestDuration: Number,
    volume: Number,
    status: { type: String, default: expressVideoListener ? undefined : 'INIT' },
    secondsTotal: Number,
    expireAt: {
      type: Date,
      default: expressVideoListener ? undefined : Date.now,
      ...(expressVideoListener ? {} : { expires: 3600 }),
    },
    numRetries: { type: Number, default: expressVideoListener ? undefined : 0 },
    isStreamGenerationPending: { type: Boolean, default: expressVideoListener ? undefined : false },
    ttsProvider: String,
    defaultSelected: { type: Boolean, default: expressVideoListener ? undefined : false },
    isBackingTrack: { type: Boolean, default: expressVideoListener ? undefined : false },
    apiRequestId: String,
    // Keep recovery on the adapter that already accepted the request.
    submittedAdapter: String,
    submissionOutcomeUnknown: { type: Boolean, default: false },
    providerSubmissionStartedAt: Date,
    providerSubmissionLeaseExpiresAt: Date,
    providerNetworkErrorCount: { type: Number, default: audioGenerator ? 0 : undefined },
    providerNetworkFirstErrorAt: Date,
    providerNetworkLastErrorAt: Date,
    providerNetworkRecoveryExhausted: { type: Boolean, default: audioGenerator ? false : undefined },
    providerNetworkFailureCode: String,
    providerNetworkFailureMessage: String,
    providerNetworkFailureFinalized: { type: Boolean, default: audioGenerator ? false : undefined },
    nextAttemptAfter: Date,
    requestTimeoutUntil: Date,
    generationMeta: Object,
    speakerCharacterName: String,
    instructions: { type: String, default: processor ? '' : undefined },
  }, { timestamps: true, strict: false });
  return schema;
}
