import type { Connection } from 'mongoose';
import type { SchemaContext } from './context.js';
import { videoSessionWriter } from './video-session-writer.js';
import { createSchema as createGenerationModelsSchema } from './models/generationModelsSchema.js';
import { createBranchRenderPath } from './video-session-branches.js';
import { preserveOpaqueValues, preserveSparsePayload } from './video-session-bson.js';
import { createSessionLayer, createSessionAudioLayer, createSessionMedia } from './video-session-media.js';

export function createVideoSessionSchema(connection: Connection, context: SchemaContext = {}) {
  const { Schema } = connection.base;
  const { processor, generator, express, aiVideo, audio, assistant, frames, renderer, task } = videoSessionWriter(context.service);
  const { customAdaptersSchema, globalVideoSchema, footerSchema } = createSessionMedia(connection, context);
  const layerSchema = createSessionLayer(connection, context);
  const audioLayerSchema = createSessionAudioLayer(connection, context);
  const branchedLayerSchema = renderer ? layerSchema : preserveSparsePayload(createSessionLayer(connection, context));
  const branchedAudioSchema = renderer ? audioLayerSchema : preserveSparsePayload(createSessionAudioLayer(connection, context));
  const hasGlobalAudio = processor || frames || renderer;
  const generationModels = createGenerationModelsSchema(connection);
  if (!processor) preserveSparsePayload(generationModels);
  if (!processor && !frames) preserveSparsePayload(globalVideoSchema);
  if (!processor && !frames && !express) preserveSparsePayload(footerSchema);
  const branchRenderPathSchema = createBranchRenderPath(connection, context);
  const initialStatus = {
    prompt_generation: 'PENDING', image_generation: 'PENDING', audio_generation: 'PENDING',
    frame_generation: 'INIT', video_generation: 'INIT', ai_video_generation: 'INIT',
    speech_generation: 'INIT', music_generation: 'INIT', delete_reflow: 'INIT',
    ...(processor || express || renderer ? { timeline_reflowed: 'INIT' } : {}),
  };
  const backingTrackModel = processor ? 'ELEVENLABS_MUSIC'
    : express || renderer ? 'LYRIA3'
    : audio ? 'AUDIOCRAFT'
    : aiVideo || generator || frames ? 'CASSETTEAI'
    : undefined;

  const schema = new Schema({
    userId: String,
    promptlist: [String],
    layers: [layerSchema],
    audioLayers: [audioLayerSchema],
    global_audio_layers: { type: [hasGlobalAudio ? audioLayerSchema : branchedAudioSchema], default: hasGlobalAudio ? [] : undefined },
    global_videos: { type: [globalVideoSchema], default: processor || frames ? [] : undefined },
    timelineHints: { type: [Schema.Types.Mixed], default: processor ? [] : undefined },
    generations: [Schema.Types.Mixed],
    audio: String,
    frameGenerationPending: { type: Boolean, default: false },
    isFrameGenerating: { type: Boolean, default: false },
    videoGenerationPending: { type: Boolean, default: false },
    renderRequestedAt: Date,
    audioGenerationPending: { type: Boolean, default: false },
    transcriptGenerationPending: { type: Boolean, default: false },
    enableSubtitles: { type: Boolean, default: !processor },
    hasSubtitles: { type: Boolean, default: null },
    has_subtitles: { type: Boolean, default: null },
    subtitleLanguage: { type: String, default: processor || express || frames ? null : undefined },
    subtitleLanguageString: { type: String, default: processor || express || frames ? null : undefined },
    subtitleLanguageExplicit: { type: Boolean, default: processor || express || frames ? false : undefined },
    subtitleTranslationRequired: { type: Boolean, default: processor || express || frames ? false : undefined },
    videoLink: String,
    hasOutroImage: { type: Boolean, default: processor || express || frames || renderer ? false : undefined },
    outroImageURL: { type: String, default: processor || express || frames || renderer ? null : undefined },
    outroImageMetadata: { type: Schema.Types.Mixed, default: processor || express || frames ? null : undefined },
    addFooterAnimation: { type: Boolean, default: processor || express || frames ? false : undefined },
    footerMetadata: { type: [footerSchema], default: processor || express || frames ? [] : undefined },
    imageGenerationTheme: String,
    imageGenerationBaseTheme: String,
    imageGenerationBasicTheme: String,
    basicTextTheme: String,
    parentTextTheme: String,
    derivedTextTheme: String,
    parentJsonTheme: String,
    sourceNarrativeRequestId: { type: Schema.Types.ObjectId, ref: 'NarrativeRequest', index: processor, default: processor ? null : undefined },
    sourceNarrativeType: { type: String, enum: processor || express || renderer ? ['singular', 'branched'] : undefined, default: renderer ? 'singular' : processor || express ? null : undefined },
    narrativeType: { type: String, enum: processor || express || frames || renderer ? ['singular', 'branched'] : undefined, default: processor || express || frames || renderer ? 'singular' : undefined },
    themeJson: { type: Schema.Types.Mixed, default: processor ? null : undefined },
    narrativeJson: { type: Schema.Types.Mixed, default: processor ? null : undefined },
    movieResourceList: { type: Schema.Types.Mixed, default: processor ? null : undefined },
    branchingMeta: { type: Schema.Types.Mixed, default: processor || express || frames || renderer ? null : undefined },
    branchingTimeline: { type: Schema.Types.Mixed, default: processor || express || frames || renderer ? null : undefined },
    renderPlanVersion: { type: Number, default: processor || express || frames || renderer ? null : undefined },
    defaultBranchPathId: { type: String, default: processor || express || frames || renderer ? null : undefined },
    branchRenderPaths: { type: [branchRenderPathSchema], default: processor || express || frames || renderer ? [] : undefined },
    branchRenderCompletionFinalized: { type: Boolean, default: processor || express || renderer ? false : undefined },
    branchRenderCompletedAt: { type: Date, default: processor || express || renderer ? null : undefined },
    derivedJsonTheme: String,
    defaultSceneDuration: { type: Number, default: 2 },
    isGuestSession: { type: Boolean, default: false },
    isIntroSession: { type: Boolean, default: false },
    maskGenerationPending: { type: Boolean, default: false },
    sessionName: String,
    sessionDescription: { type: String, default: processor ? null : undefined },
    sessionType: { type: String, default: processor || renderer ? 'video' : undefined },
    projectEditor: { type: String, enum: processor ? ['studio', 'vidgenie'] : undefined },
    sessionMessages: [Schema.Types.Mixed],
    assistantStream: { type: Schema.Types.Mixed, default: processor || assistant ? null : undefined },
    assistantSessionVersion: { type: Number, default: processor || assistant ? 0 : undefined },
    sessionMessageGenerationPending: { type: Boolean, default: false },
    sessionMessageGenerationError: { type: String, default: processor || assistant || renderer ? null : undefined },
    isExpressGeneration: { type: Boolean, default: false },
    expressGenerationPending: { type: Boolean, default: true },
    expressGenerationPaused: { type: Boolean, default: processor || express ? false : undefined },
    expressGenerationPausedAt: { type: Date, default: processor || express ? null : undefined },
    expressGenerationResumedAt: { type: Date, default: processor || express ? null : undefined },
    expressImageRecovery: { type: Schema.Types.Mixed, default: processor || express ? null : undefined },
    expressGenerationCancelled: { type: Boolean, default: processor || express || renderer ? false : undefined },
    expressGenerationStatus: { type: Schema.Types.Mixed, default: initialStatus },
    expressGenerationAnimation: { type: String, default: null },
    expressGenerationType: { type: String, default: processor || express || renderer ? 'TEXT_TO_VIDEO' : null },
    expressGenerationError: { type: String, default: null },
    expressGenerationCreated: { type: Date, default: null },
    expressGenerativeVideoRequired: { type: Boolean, default: false },
    expressGenerativeVideoModel: { type: String, default: null },
    expressGenerativeVideoUseEndFrame: { type: Boolean, default: false },
    expressGenerationFailed: { type: Boolean, default: !assistant && !task ? false : undefined },
    expressGenerativeSpeechRequired: { type: Boolean, default: !assistant && !task ? true : undefined },
    expressGenerationAnimationType: { type: String, default: !assistant && !task ? null : undefined },
    setAutoDurationPerScene: { type: Boolean, default: false },
    splashImage: { type: String, default: null },
    useDefaultAnimationPresets: { type: Boolean, default: false },
    textList: [String],
    addBannerToComposition: { type: Boolean, default: false },
    bannerText: { type: String, default: '' },
    aspectRatio: { type: String, default: '1:1' },
    framesPerSecond: {
      type: Number,
      ...((processor || express || aiVideo || frames || renderer) && { enum: [16, 24, 30], default: 24 }),
    },
    applyAudioDucking: { type: Boolean, default: processor || renderer },
    sceneTransitionPreset: { type: String, default: processor || frames || renderer ? 'none' : undefined },
    appliedSceneTransitionPreset: { type: String, default: processor || frames || renderer ? 'none' : undefined },
    applyAudioVisualizer: { type: Boolean, default: false },
    notifyOnCompletion: { type: Boolean, default: !assistant && !task ? false : undefined },
    notificationEmail: { type: String, default: !assistant && !task ? '' : undefined },
    notificationSent: { type: Boolean, default: !assistant && !task ? false : undefined },
    isMovieGen: { type: Boolean, default: !assistant && !task ? false : undefined },
    isVidGPTGen: { type: Boolean, default: !assistant && !task ? false : undefined },
    movieGenSpeakers: { type: [Schema.Types.Mixed], default: !assistant && !task ? [] : undefined },
    refilterImageGenerationsRequired: { type: Boolean, default: !assistant && !task ? false : undefined },
    refilterImageGenerationCompleted: { type: Boolean, default: !assistant && !task ? false : undefined },
    refilterImagePassNumber: { type: Number, default: !assistant && !task ? 0 : undefined },
    externalWebhook: { type: String, default: !assistant && !task ? null : undefined },
    isExternalUserRequest: { type: Boolean, default: processor || express || renderer ? false : undefined },
    externalRequestUserId: { type: String, default: processor || express || renderer ? null : undefined },
    externalRequestId: { type: String, default: processor || express || renderer ? null : undefined },
    externalRequestIdentityKey: { type: String, default: processor || express || renderer ? null : undefined },
    remoteURL: String,
    provisionalCredits: { type: Number, default: !assistant && !task ? 0 : undefined },
    expressGenerationBillingDurationSeconds: { type: Number, default: processor || express ? 0 : undefined },
    expressGenerationBillingStageDurations: { type: Schema.Types.Mixed, default: processor || express ? {} : undefined },
    expressGenerationCreditCharges: { type: Schema.Types.Mixed, default: processor || express ? {} : undefined },
    hostedAgentBilling: Schema.Types.Mixed,
    postProcessingBilling: Schema.Types.Mixed,
    postProcessingProgress: Schema.Types.Mixed,
    postProcessingPreparationPending: { type: Boolean, default: processor ? false : undefined },
    postProcessingPreferences: Schema.Types.Mixed,
    legacyProvisionalRefund: Schema.Types.Mixed,
    finalVideoDurationSeconds: Number,
    expressGenerationPricingRateClass: { type: String, default: processor || express ? 'studio' : undefined },
    isStepVideoGeneration: { type: Boolean, default: processor || express ? false : undefined },
    expressStepGeneration: { type: Schema.Types.Mixed, default: processor || express ? {} : undefined },
    expressGenerativeVideoModelSubType: String,
    isPartnerUser: { type: Boolean, default: !assistant && !task ? false : undefined },
    apiKeyId: { type: String, default: processor ? null : undefined },
    apiKeyUsage: { type: Schema.Types.Mixed, default: processor ? null : undefined },
    apiKeyUsageLimit: { type: Number, default: processor ? null : undefined },
    apiKeyUsageLimitPeriod: { type: String, default: processor ? null : undefined },
    isPublic: { type: Boolean, default: !assistant && !task ? false : undefined },
    shareEnabled: { type: Boolean, default: processor ? false : undefined },
    shareToken: { type: String, default: processor ? null : undefined },
    shareCreatedAt: { type: Date, default: processor ? null : undefined },
    shareLastViewedAt: { type: Date, default: processor ? null : undefined },
    shareOgImageUrl: { type: String, default: processor ? null : undefined },
    shareOgImagePath: { type: String, default: processor ? null : undefined },
    shareOgImageSource: { type: String, default: processor ? null : undefined },
    shareOgImageCreatedAt: { type: Date, default: processor ? null : undefined },
    shareOgImageUpdatedAt: { type: Date, default: processor ? null : undefined },
    editableShareEnabled: { type: Boolean, default: processor ? false : undefined },
    editableShareToken: { type: String, default: processor ? null : undefined },
    editableShareCreatedAt: { type: Date, default: processor ? null : undefined },
    editableShareLastViewedAt: { type: Date, default: processor ? null : undefined },
    editableShareLastEditedAt: { type: Date, default: processor ? null : undefined },
    editableShareCollaborators: { type: [Schema.Types.Mixed], default: processor ? [] : undefined },
    editableShareImportedUserIds: { type: [String], default: processor ? [] : undefined },
    ispublishedVideo: { type: Boolean, default: processor ? false : undefined },
    publishedTitle: { type: String, default: processor ? null : undefined },
    publishedDescription: { type: String, default: processor ? null : undefined },
    publishedTags: { type: [String], default: processor ? [] : undefined },
    publishedAspectRatio: { type: String, default: processor ? null : undefined },
    publishedVideoURL: { type: String, default: processor ? null : undefined },
    publishedAt: { type: Date, default: processor ? null : undefined },
    publishedOriginalPrompt: { type: String, default: processor ? null : undefined },
    publishedSplashImage: { type: String, default: processor ? null : undefined },
    publishedImageModel: { type: String, default: processor ? null : undefined },
    publishedVideoModel: { type: String, default: processor ? null : undefined },
    publishedInferenceModel: { type: String, default: processor ? null : undefined },
    publishedGenerationModels: { type: generationModels, default: processor ? null : undefined },
    publishedPublicationId: { type: String, default: processor ? null : undefined },
    publishedHasSubtitles: { type: Boolean, default: processor ? null : undefined },
    publishedSessionLanguage: { type: String, default: processor ? null : undefined },
    publishedLanguageString: { type: String, default: processor ? null : undefined },
    expressGenerationSpeakerFont: String,
    expressGenerationTextFont: String,
    expressGenerationImageModel: String,
    inferenceModel: { type: String, default: processor ? null : undefined },
    inferenceEffort: { type: String, enum: processor || generator || express || aiVideo || audio ? ['high', 'xhigh'] : undefined, default: processor || generator || express || aiVideo || audio ? null : undefined },
    expressGenerationInferenceModel: { type: String, default: processor ? null : undefined },
    expressGenerationInferenceEffort: { type: String, enum: processor || generator || express || aiVideo || audio ? ['high', 'xhigh'] : undefined, default: processor || generator || express || aiVideo || audio ? null : undefined },
    totalDuration: { type: Number, default: !assistant && !task ? 0 : undefined },
    videoGenerationModelSubType: String,
    videoTone: String,
    backingTrackModel: { type: String, default: backingTrackModel },
    expressInputPrompt: { type: String, default: processor || express || audio || renderer ? '' : undefined },
    custom_adapters: { type: customAdaptersSchema, default: processor || generator || express || aiVideo || audio ? null : undefined },
    customAdapterFallbacks: { type: Schema.Types.Mixed, default: processor || generator || express || aiVideo || audio ? null : undefined },
    customAdapterOperationUsage: { type: Schema.Types.Mixed, default: processor || generator || express || aiVideo || audio ? null : undefined },
    samsarExternalProviderStages: { type: Schema.Types.Mixed, default: processor || express || aiVideo || audio ? null : undefined },
    expressGenerationCustomStageResults: { type: Schema.Types.Mixed, default: processor || generator || express || aiVideo || audio ? {} : undefined },
    sessionReceipt: { type: Schema.Types.Mixed, default: processor || express || renderer ? {} : undefined },
    videoBillingPolicy: String,
    videoBillingAPIKeyUsage: Schema.Types.Mixed,
    videoBillingDebits: Schema.Types.Mixed,
    videoCreditsCharged: Number,
    videoRemainingCredits: Number,
    inputPrompt: { type: String, default: processor || express || renderer ? '' : undefined },
    sessionLanguage: { type: String, default: 'EN' },
    language: { type: String, default: null },
    languageString: { type: String, default: null },
    lipSyncGenerationStartedAt: Date,
    lipSyncGenerationSkipped: { type: Boolean, default: express ? false : undefined },
    lipSyncGenerationSkippedAt: Date,
    lipSyncGenerationSkipReason: String,
    inferenceModelAuthorization: String,
    expressGenerationInferenceModelAuthorization: String,
    branchedLayers: { type: [branchedLayerSchema], default: renderer ? [] : undefined },
    branchedAudioLayers: { type: [branchedAudioSchema], default: renderer ? [] : undefined },
  }, { timestamps: true, strict: assistant || task });

  if (!frames && !renderer) preserveOpaqueValues(connection, schema.path('branchRenderPaths'), processor || express);
  if (!renderer) {
    preserveOpaqueValues(connection, schema.path('branchedLayers'));
    preserveOpaqueValues(connection, schema.path('branchedAudioLayers'));
  }
  if (!hasGlobalAudio) preserveOpaqueValues(connection, schema.path('global_audio_layers'));
  if (!processor && !frames) preserveOpaqueValues(connection, schema.path('global_videos'));
  if (!processor && !frames && !express) preserveOpaqueValues(connection, schema.path('footerMetadata'));
  if (!processor) preserveOpaqueValues(connection, schema.path('publishedGenerationModels'));

  // The processor owns the existing indexes. Other workers attach to the same
  // collection without creating or synchronizing new indexes at startup.
  if (processor) {
    schema.index({ userId: 1 });
    schema.index({ shareToken: 1 }, { unique: true, sparse: true });
    schema.index({ editableShareToken: 1 }, { unique: true, sparse: true });
    schema.index({ 'legacyProvisionalRefund.status': 1 });
  }
  return schema;
}
