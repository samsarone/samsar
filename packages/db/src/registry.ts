import { createSchema as createActiveSessionItem } from './models/ActiveSessionItem.js';
import { createSchema as createAIVideoLayerGeneration } from './models/AIVideoLayerGeneration.js';
import { createSchema as createAppKey } from './models/AppKey.js';
import { createSchema as createAssistantBillingRequest } from './models/AssistantBillingRequest.js';
import { createSchema as createAssistantQueryGeneration } from './models/AssistantQueryGeneration.js';
import { createSchema as createAssistantWorkspace } from './models/AssistantWorkspace.js';
import { createSchema as createAudioGeneration } from './models/AudioGeneration.js';
import { createSchema as createAudioJoinRequest } from './models/AudioJoinRequest.js';
import { createSchema as createAuth } from './models/Auth.js';
import { createSchema as createAutomation } from './models/Automation.js';
import { createSchema as createAvatarVoiceoverTask } from './models/AvatarVoiceoverTask.js';
import { createSchema as createComment } from './models/Comment.js';
import { createSchema as createCouponCode } from './models/CouponCode.js';
import { createSchema as createCustomerSubAccount } from './models/CustomerSubAccount.js';
import { createSchema as createCustomNotificationMailer } from './models/CustomNotificationMailer.js';
import { createSchema as createEmbeddingRecord } from './models/EmbeddingRecord.js';
import { createSchema as createEmbeddingTemplate } from './models/EmbeddingTemplate.js';
import { createSchema as createExpressGenerationBuilderRequest } from './models/ExpressGenerationBuilderRequest.js';
import { createSchema as createExternalAssistantClientRequest } from './models/ExternalAssistantClientRequest.js';
import { createSchema as createExternalAssistantRequest } from './models/ExternalAssistantRequest.js';
import { createSchema as createExternalUser } from './models/ExternalUser.js';
import { createSchema as createExternalUserGenerationCreditTransaction } from './models/ExternalUserGenerationCreditTransaction.js';
import { createSchema as createExternalUserPayment } from './models/ExternalUserPayment.js';
import { createSchema as createExternalUserRequest } from './models/ExternalUserRequest.js';
import { createSchema as createFrameGeneration } from './models/FrameGeneration.js';
import { createSchema as createGalleryPublication } from './models/GalleryPublication.js';
import { createSchema as createGalleryRecommendationCache } from './models/GalleryRecommendationCache.js';
import { createSchema as createGallerySyncState } from './models/GallerySyncState.js';
import { createSchema as createGalleryTaxonomyEntry } from './models/GalleryTaxonomyEntry.js';
import { createSchema as createGalleryWatchHistory } from './models/GalleryWatchHistory.js';
import { createSchema as createGeneratedAIVideo } from './models/GeneratedAIVideo.js';
import { createSchema as createGeneratedImage } from './models/GeneratedImage.js';
import { createSchema as createGeneratedMusic } from './models/GeneratedMusic.js';
import { createSchema as createGenerationCreditTransaction } from './models/GenerationCreditTransaction.js';
import { createSchema as createGenerationModelsSchema } from './models/generationModelsSchema.js';
import { createSchema as createGlobalSession } from './models/GlobalSession.js';
import { createSchema as createGoogleOAuthHandoffCode } from './models/GoogleOAuthHandoffCode.js';
import { createSchema as createImageBatchGeneration } from './models/ImageBatchGeneration.js';
import { createSchema as createImageBillingRequest } from './models/ImageBillingRequest.js';
import { createSchema as createImageGeneration } from './models/ImageGeneration.js';
import { createSchema as createInteraction } from './models/Interaction.js';
import { createSchema as createInteractivePublication } from './models/InteractivePublication.js';
import { createSchema as createInteractiveVideoRequest } from './models/InteractiveVideoRequest.js';
import { createSchema as createIntroSession } from './models/IntroSession.js';
import { createSchema as createInvoiceNotification } from './models/InvoiceNotification.js';
import { createSchema as createMailer } from './models/Mailer.js';
import { createSchema as createNarrativeRequest } from './models/NarrativeRequest.js';
import { createSchema as createNotificationMailer } from './models/NotificationMailer.js';
import { createSchema as createPendingUserMusicGeneration } from './models/PendingUserMusicGeneration.js';
import { createSchema as createProviderUsageLog } from './models/ProviderUsageLog.js';
import { createSchema as createPublication } from './models/Publication.js';
import { createSchema as createPublicationMetadataRequest } from './models/PublicationMetadataRequest.js';
import { createSchema as createPublicationWithTags } from './models/PublicationWithTags.js';
import { createSchema as createReceiptTemplate } from './models/ReceiptTemplate.js';
import { createSchema as createRollupBannerEnhanceTask } from './models/RollupBannerEnhanceTask.js';
import { createSchema as createSession } from './models/Session.js';
import { createSchema as createSnowFlakes } from './models/SnowFlakes.js';
import { createSchema as createTagCloud } from './models/TagCloud.js';
import { createSchema as createTemplate } from './models/Template.js';
import { createSchema as createUser } from './models/User.js';
import { createSchema as createUserAPIChats } from './models/UserAPIChats.js';
import { createSchema as createUserPayment } from './models/UserPayment.js';
import { createSchema as createUserVideoUploadTask } from './models/UserVideoUploadTask.js';
import { createSchema as createVideoBillingRequest } from './models/VideoBillingRequest.js';
import { createSchema as createVideoGeneration } from './models/VideoGeneration.js';
import { createSchema as createVideoLayerEditTask } from './models/VideoLayerEditTask.js';
import { createVideoSessionSchema } from './video-session.js';
import { createSchema as createVideoSessionEditLog } from './models/VideoSessionEditLog.js';
import { createSchema as createWeeklyNewsletterDelivery } from './models/WeeklyNewsletterDelivery.js';
import { createSchema as createWeeklyNewsletterRun } from './models/WeeklyNewsletterRun.js';

export const schemas = {
  ActiveSessionItem: { create: createActiveSessionItem, collection: null },
  AIVideoLayerGeneration: { create: createAIVideoLayerGeneration, collection: 'aivideolayergenerations' },
  AppKey: { create: createAppKey, collection: 'appkeys' },
  AssistantBillingRequest: { create: createAssistantBillingRequest, collection: 'assistant_billing_requests' },
  AssistantQueryGeneration: { create: createAssistantQueryGeneration, collection: 'assistantquerygenerations' },
  AssistantWorkspace: { create: createAssistantWorkspace, collection: 'assistant_workspaces' },
  AudioGeneration: { create: createAudioGeneration, collection: 'audiogenerations' },
  AudioJoinRequest: { create: createAudioJoinRequest, collection: 'audiojoinrequests' },
  Auth: { create: createAuth, collection: 'auths' },
  Automation: { create: createAutomation, collection: 'automations' },
  AvatarVoiceoverTask: { create: createAvatarVoiceoverTask, collection: 'avatarvoiceovertasks' },
  Comment: { create: createComment, collection: 'comments' },
  CouponCode: { create: createCouponCode, collection: 'couponcodes' },
  CustomerSubAccount: { create: createCustomerSubAccount, collection: 'customersubaccounts' },
  CustomNotificationMailer: { create: createCustomNotificationMailer, collection: 'customnotificationmailers' },
  EmbeddingRecord: { create: createEmbeddingRecord, collection: 'embeddingrecords' },
  EmbeddingTemplate: { create: createEmbeddingTemplate, collection: 'embeddingtemplates' },
  ExpressGenerationBuilderRequest: { create: createExpressGenerationBuilderRequest, collection: 'expressgenerationbuilderrequests' },
  ExternalAssistantClientRequest: { create: createExternalAssistantClientRequest, collection: 'externalassistantclientrequests' },
  ExternalAssistantRequest: { create: createExternalAssistantRequest, collection: 'externalassistantrequests' },
  ExternalUser: { create: createExternalUser, collection: 'externalusers' },
  ExternalUserGenerationCreditTransaction: { create: createExternalUserGenerationCreditTransaction, collection: 'externalusergenerationcredittransactions' },
  ExternalUserPayment: { create: createExternalUserPayment, collection: 'externaluserpayments' },
  ExternalUserRequest: { create: createExternalUserRequest, collection: 'externaluserrequests' },
  FrameGeneration: { create: createFrameGeneration, collection: 'framegenerations' },
  GalleryPublication: { create: createGalleryPublication, collection: 'gallery_publications' },
  GalleryRecommendationCache: { create: createGalleryRecommendationCache, collection: 'gallery_recommendation_cache' },
  GallerySyncState: { create: createGallerySyncState, collection: 'gallery_sync_state' },
  GalleryTaxonomyEntry: { create: createGalleryTaxonomyEntry, collection: 'gallery_taxonomy_entries' },
  GalleryWatchHistory: { create: createGalleryWatchHistory, collection: 'gallery_watch_history' },
  GeneratedAIVideo: { create: createGeneratedAIVideo, collection: 'generatedaivideos' },
  GeneratedImage: { create: createGeneratedImage, collection: 'generatedimages' },
  GeneratedMusic: { create: createGeneratedMusic, collection: 'generatedmusics' },
  GenerationCreditTransaction: { create: createGenerationCreditTransaction, collection: 'generationcredittransactions' },
  generationModelsSchema: { create: createGenerationModelsSchema, collection: null },
  GlobalSession: { create: createGlobalSession, collection: 'globalsessions' },
  GoogleOAuthHandoffCode: { create: createGoogleOAuthHandoffCode, collection: 'googleoauthhandoffcodes' },
  ImageBatchGeneration: { create: createImageBatchGeneration, collection: 'imagebatchgenerations' },
  ImageBillingRequest: { create: createImageBillingRequest, collection: 'image_billing_requests' },
  ImageGeneration: { create: createImageGeneration, collection: 'imagegenerations' },
  Interaction: { create: createInteraction, collection: 'interactions' },
  InteractivePublication: { create: createInteractivePublication, collection: 'interactivepublications' },
  InteractiveVideoRequest: { create: createInteractiveVideoRequest, collection: 'interactive_video_requests' },
  IntroSession: { create: createIntroSession, collection: 'introsessions' },
  InvoiceNotification: { create: createInvoiceNotification, collection: 'invoicenotifications' },
  Mailer: { create: createMailer, collection: 'mailers' },
  NarrativeRequest: { create: createNarrativeRequest, collection: 'narrative_requests' },
  NotificationMailer: { create: createNotificationMailer, collection: 'notificationmailers' },
  PendingUserMusicGeneration: { create: createPendingUserMusicGeneration, collection: 'pendingusermusicgenerations' },
  ProviderUsageLog: { create: createProviderUsageLog, collection: 'provider_usage_logs' },
  Publication: { create: createPublication, collection: 'publications' },
  PublicationMetadataRequest: { create: createPublicationMetadataRequest, collection: 'publicationmetadatarequests' },
  PublicationWithTags: { create: createPublicationWithTags, collection: 'publicationwithtags' },
  ReceiptTemplate: { create: createReceiptTemplate, collection: 'receipttemplates' },
  RollupBannerEnhanceTask: { create: createRollupBannerEnhanceTask, collection: 'rollupbannerenhancetasks' },
  Session: { create: createSession, collection: 'sessions' },
  SnowFlakes: { create: createSnowFlakes, collection: 'snowflakes' },
  TagCloud: { create: createTagCloud, collection: 'tagclouds' },
  Template: { create: createTemplate, collection: 'templates' },
  User: { create: createUser, collection: 'users' },
  UserAPIChats: { create: createUserAPIChats, collection: 'userapichats' },
  UserPayment: { create: createUserPayment, collection: 'userpayments' },
  UserVideoUploadTask: { create: createUserVideoUploadTask, collection: 'uservideouploadtasks' },
  VideoBillingRequest: { create: createVideoBillingRequest, collection: 'video_billing_requests' },
  VideoGeneration: { create: createVideoGeneration, collection: 'videogenerations' },
  VideoLayerEditTask: { create: createVideoLayerEditTask, collection: 'videolayeredittasks' },
  VideoSession: { create: createVideoSessionSchema, collection: 'videosessions' },
  VideoSessionEditLog: { create: createVideoSessionEditLog, collection: 'videosessioneditlogs' },
  WeeklyNewsletterDelivery: { create: createWeeklyNewsletterDelivery, collection: 'weeklynewsletterdeliveries' },
  WeeklyNewsletterRun: { create: createWeeklyNewsletterRun, collection: 'weeklynewsletterruns' },
} as const;
