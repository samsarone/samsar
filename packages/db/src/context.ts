// Business defaults are supplied by the owning service so the package can also
// be loaded by independent workers with their own model and language settings.
export interface SchemaContext {
  service?: 'processor' | 'generator' | 'audio-generator' | 'frames-processor' |
    'video-generator' | 'ai-video-layer-generator' | 'express-video-listener' |
    'assistant-query-processor' | 'task-processor' | 'mail-processor';
  getDefaultUserInferenceModel?: () => string;
  getDefaultCreateMediaModel?: (field: 'imageModel' | 'videoModel') => string;
  createDurations?: readonly number[];
  createAspectRatios?: readonly string[];
  supportedLanguages?: readonly string[];
  getSubtitleFontsForLanguage?: (language: string) => readonly string[] | undefined;
  defaultLatinSubtitleFont?: string;
  pricingMultiplier?: number;
}
