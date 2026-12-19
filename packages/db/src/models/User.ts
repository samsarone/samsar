import { guardWallet } from '../credits.js';
import type { Connection } from 'mongoose';
import type { SchemaContext } from '../context.js';

const defaultLanguages = ['en', 'es', 'fr', 'ja', 'th', 'zh', 'bn', 'hi', 'sa', 'la'];

export function createSchema(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const service = context.service ?? 'processor';
  const processor = service === 'processor';
  const listener = service === 'express-video-listener';
  const frames = service === 'frames-processor';
  const aiVideo = service === 'ai-video-layer-generator';
  const generator = service === 'generator';
  const audio = service === 'audio-generator';
  const assistant = service === 'assistant-query-processor';
  const mail = service === 'mail-processor';
  const video = service === 'video-generator';
  const task = service === 'task-processor';

  // Each service sees the complete document shape. An unrelated worker loading an old
  // account must not initialize absent settings, replace a provider default, or write a
  // billing flag as part of an otherwise unrelated save.
  const agentSettings = processor || listener || aiVideo || frames;
  const adapterSettings = processor || listener || aiVideo || generator || audio;
  const inferenceSettings = adapterSettings || assistant;
  const accountSettings = agentSettings || assistant || video;
  const directDebitAccount = accountSettings || task;
  const fontSettings = processor || listener || frames;
  const defaultTextFont = context.defaultLatinSubtitleFont ?? 'Rampart One';
  const inferenceModel = context.getDefaultUserInferenceModel ?? 'claude-fable-5.2';
  const authorization = (ownsSetting: boolean) => ({
    type: String,
    enum: ownsSetting ? ['native', 'deployed'] : undefined,
    default: ownsSetting ? 'native' : undefined,
  });
  const adapterAuthorization = authorization(adapterSettings);
  const inferenceAuthorization = authorization(inferenceSettings);
  const videoFrameSettings = processor || listener || aiVideo || video;

  const userApiKey = new Schema({
    // Do not invent an API-key identity when a worker reads an old unkeyed entry.
    _id: { type: Schema.Types.ObjectId, auto: accountSettings },
    apiKey: String, // Historical plaintext, removed when migrated.
    apiKeyHash: String, maskedKey: String,
    expiresAt: Date,
    userId: String,
    usageLimit: { type: Number, default: processor ? null : undefined },
    usageLimitPeriod: { type: String, enum: processor ? ['monthly', 'total', null] : undefined, default: processor ? null : undefined },
  }, { timestamps: true });
  const oauthRefreshToken = new Schema({
    _id: { type: Schema.Types.ObjectId, auto: processor },
    tokenHash: String, expiresAt: Date, lastUsedAt: Date, checkoutSessionId: String, source: String,
  }, { timestamps: true });
  const appUserData = new Schema({
    _id: { type: Schema.Types.ObjectId, auto: agentSettings },
    appUserId: String, appUserEmail: String,
    isGoldUser: { type: Boolean, default: agentSettings ? false : undefined },
    goldUserAdded: Date, videoGenerationRequestTime: Date,
  });
  const speakerOptions = new Schema({
    allowOpenAI: { type: Boolean, default: processor ? false : undefined },
    allowElevenLabs: { type: Boolean, default: processor ? false : undefined },
    allowGoogle: { type: Boolean, default: processor ? false : undefined },
    openAISpeakers: { type: [String], default: processor ? () => [] : undefined },
    elevenLabsSpeakers: { type: [String], default: processor ? () => [] : undefined },
    googleSpeakers: { type: [String], default: processor ? () => [] : undefined },
    googleSpeakerDetails: { type: [Schema.Types.Mixed], default: processor ? () => [] : undefined },
  }, { _id: false });

  // The processor validates Create preferences. Other services may hydrate a partial
  // historical preference bundle while saving a different part of the user document.
  const createDefaults = new Schema({
    inferenceModel: { type: String, required: processor },
    imageModel: { type: String, required: processor },
    videoModel: { type: String, required: processor },
    inferenceEffort: { type: String, enum: processor ? ['high', 'xhigh'] : undefined, required: processor },
    duration: {
      type: Number, required: processor,
      ...(processor && { enum: [...(context.createDurations ?? [10, 30, 60, 90, 120, 180])] }),
    },
    aspectRatio: {
      type: String, required: processor,
      ...(processor && { enum: [...(context.createAspectRatios ?? ['16:9', '9:16', '1:1'])] }),
    },
    enableSubtitles: { type: Boolean, required: processor },
    subtitleLanguage: { type: String, enum: processor ? ['', ...(context.supportedLanguages ?? defaultLanguages)] : undefined },
  }, { _id: false, strict: processor ? 'throw' : false });
  const customAdapters = new Schema({
    api_key: String, base_url: String,
    text_to_video: String, text_to_video_authorization: adapterAuthorization,
    image_to_video: String, image_to_video_authorization: adapterAuthorization,
    text_to_image: String, text_to_image_authorization: adapterAuthorization,
    text_to_speech: String, text_to_speech_authorization: adapterAuthorization,
    text_to_music: String, text_to_music_authorization: adapterAuthorization,
    text_to_sound_effect: String, text_to_sound_effect_authorization: adapterAuthorization,
    custom_endpoints: { type: [Schema.Types.Mixed], default: undefined },
  }, { _id: false, strict: false });

  function fontPreferences() {
    return Object.fromEntries((context.supportedLanguages ?? defaultLanguages).map(language => {
      const font = context.getSubtitleFontsForLanguage?.(language)?.[0] || defaultTextFont;
      return [language, { expressGenerationTextFont: font, expressGenerationSpeakerFont: font }];
    }));
  }

  const schema = new Schema({
    fid: String, userId: String, email: String, password: String,
    verificationCode: String, verificationCodeExpiresAt: Date,
    isEmailVerified: { type: Boolean, default: !generator && !audio ? false : undefined },
    weeklyNewsletterSubscribed: { type: Boolean, default: processor || mail ? false : undefined },
    weeklyNewsletterSubscribedAt: Date, weeklyNewsletterSubscriptionSource: String, weeklyNewsletterAdminNotifiedAt: Date,
    weeklyNewsletterUnsubscribedAt: Date, weeklyNewsletterUnsubscribeReason: String, weeklyNewsletterUnsubscribeDetails: String,
    bio: String, custody: String, displayName: String, message: String,
    nonce: String, pfpUrl: String, signature: String, state: String, username: String, twitterId: String,
    preferredLanguage: { type: String, default: processor ? 'en' : undefined },
    verifications: { type: [Schema.Types.Mixed], default: !audio && !mail ? () => [] : undefined },

    isPremiumUser: { type: Boolean, default: directDebitAccount ? false : undefined },
    premiumUserAdded: Date, premiumUserCreditsLastUpdated: Date,
    generationCredits: { type: Number, default: directDebitAccount ? 0 : undefined },
    // Keep each service's historical default projection. The wallet operations that
    // explicitly request a nested marker can still recover after a lost response.
    creditOperationMarkers: {
      type: Schema.Types.Mixed, default: undefined, ...(processor || listener ? { select: false } : {}),
    },
    hostedAgentCreditMutations: {
      type: Schema.Types.Mixed, default: undefined, ...(processor || listener ? { select: false } : {}),
    },
    generationCreditDebitReservations: {
      type: Schema.Types.Mixed, default: undefined, ...(processor || assistant ? { select: false } : {}),
    },

    autoRechargeEnabled: { type: Boolean, default: processor ? false : undefined },
    autoRechargeThreshold: { type: Number, default: processor ? 0 : undefined },
    autoRechargeAmountUsd: { type: Number, default: processor ? 0 : undefined },
    autoRechargeMaxMonthlyUsd: { type: Number, default: processor ? 0 : undefined },
    autoRechargePaymentMethodId: String, autoRechargeSetupAt: Date, autoRechargeLastRunAt: Date,
    autoRechargeLastInvoiceId: String, autoRechargeLockUntil: Date,
    premiumUserType: String, userType: String, stripePaymentId: String, stripeCustomerId: String,
    stripeSubscriptionStatus: String, pendingPlanType: String,
    couponCodeRedemptionRetries: { type: Number, default: directDebitAccount ? 0 : undefined },
    couponCodeRedemptionRetriesLastUpdated: Date,
    totalAudioInLibrary: { type: Number, default: directDebitAccount ? 0 : undefined },
    contentFilterRating: { type: Number, default: accountSettings ? 3 : undefined },
    isAdminUser: { type: Boolean, default: accountSettings ? false : undefined },
    dockerAdminBootstrappedAt: Date, dockerAdminOrganizationName: String,
    userApiKeys: { type: [userApiKey], select: false, default: accountSettings ? () => [] : undefined },
    oauthRefreshTokens: { type: [oauthRefreshToken], default: processor ? () => [] : undefined },

    selectedInferenceModel: { type: String, default: task || mail ? undefined : inferenceModel },
    selectedInferenceEffort: { type: String, enum: inferenceSettings ? ['high', 'xhigh'] : undefined, default: inferenceSettings ? 'high' : undefined },
    createDefaults: { type: createDefaults, default: undefined },
    selectedInferenceModelAuthorization: inferenceAuthorization,
    selectedAssistantModel: { type: String, default: accountSettings ? inferenceModel : undefined },
    selectedAssistantModelAuthorization: inferenceAuthorization,
    assistantSystemPrompt: { type: String, default: processor || assistant ? null : undefined },
    selectedNotifyOnCompletion: { type: Boolean, default: accountSettings ? false : undefined },
    videoFramesPerSecond: {
      type: Number, ...(videoFrameSettings && { enum: [16, 24, 30] }), default: videoFrameSettings ? 24 : undefined,
    },
    isAppUser: { type: Boolean, default: agentSettings ? false : undefined },
    userPreferenceTags: { type: [Schema.Types.Mixed], default: agentSettings ? () => [] : undefined },
    preferenceTagsAdded: { type: Boolean, default: agentSettings ? false : undefined },
    appData: appUserData,
    hasUserChosenPaymentMethod: { type: Boolean, default: agentSettings ? false : undefined },
    hasFreeTrialClaimed: { type: Boolean, default: agentSettings ? false : undefined },
    isPartnerUser: { type: Boolean, default: agentSettings ? false : undefined },

    expressGenerationSpeakerFont: { type: String, default: agentSettings ? 'Rampart One' : undefined },
    expressGenerationTextFont: { type: String, default: aiVideo ? 'Montserrat' : fontSettings ? defaultTextFont : undefined },
    fontPreferences: { type: Schema.Types.Mixed, default: fontSettings ? fontPreferences : undefined },
    backingTrackModel: { type: String, default: processor ? 'ELEVENLABS_MUSIC' : agentSettings ? 'LYRIA3' : undefined },
    backingTrackModelAuthorization: adapterAuthorization,
    speakerOptions: { type: speakerOptions, default: processor ? null : undefined },
    agentVideoModel: { type: String, default: agentSettings
      ? () => context.getDefaultCreateMediaModel?.('videoModel') ?? 'HAPPYHORSEI2V' : undefined },
    agentVideoModelAuthorization: adapterAuthorization,
    agentImageModel: { type: String, default: agentSettings
      ? () => context.getDefaultCreateMediaModel?.('imageModel') ?? 'GPTIMAGE2.5' : undefined },
    agentImageModelAuthorization: adapterAuthorization,
    agentSoundEffectModel: { type: String, default: fontSettings ? 'MIRELOAI' : undefined },
    agentSoundEffectModelAuthorization: authorization(processor || generator || audio || listener),
    defaultAgentDuration: { type: Number, default: fontSettings ? 30 : undefined },
    custom_adapters: { type: customAdapters, default: adapterSettings ? null : undefined },
    isTempUser: { type: Boolean, default: processor ? false : undefined },
    isBotUser: { type: Boolean, default: processor ? false : undefined },
    authenticationKey: String,
  }, { timestamps: true, strict: !(audio || generator || mail), collection: 'users' });

  if (processor) {
    // Raw account documents can also be returned by older processor routes.
    // The Settings API builds its key DTOs explicitly.
    schema.set('toJSON', { transform(_doc, result) {
      for (const field of ['userApiKeys', 'password', 'verificationCode', 'verificationCodeExpiresAt',
        'oauthRefreshTokens', 'authenticationKey', 'custom_adapters']) {
        Reflect.deleteProperty(result, field);
      }
      return result;
    } });
    schema.index({ 'userApiKeys.apiKeyHash': 1 }, { sparse: true });
    schema.index({ authenticationKey: 1 }, { unique: true, sparse: true });
    schema.index({ 'oauthRefreshTokens.tokenHash': 1 }, { sparse: true });
  }
  guardWallet(schema, 'User');
  return schema;
}
