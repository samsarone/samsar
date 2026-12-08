// Documentation metadata. Runtime support is read from the registries below.
import {
  DOCKER_MODEL_PROVIDER_PRIORITY_BY_MODEL as providerMap,
  DOCKER_MODEL_ACTIONS_BY_MODEL as actions,
  getDockerModelDisplayName,
} from '../apps/setup-wizard/src/constants/dockerModelAvailability.js';
import path from 'node:path';
import { enrichImageSessionCatalog } from './image-session-catalog.mjs';
import { pathToFileURL } from 'node:url';

// Parent-workspace builds can read live source catalogs before snapshots are synced.
const processorRoot = process.env.SAMSAR_SOURCE_ROOT
  ? pathToFileURL(path.resolve(process.env.SAMSAR_SOURCE_ROOT, 'samsar_processor') + path.sep)
  : new URL('../services/processor/', import.meta.url);
const [modelTypes, inferenceModels, expressModels, branchedModels] = await Promise.all([
  'ModelTypes.js', 'InferenceModels.js', 'ExpressVideoModelOptions.js', 'BranchedModelOptions.js',
].map(file => import(new URL(`src/consts/${file}`, processorRoot))));
const { IMAGE_GENERAITON_MODEL_TYPES, IMAGE_EDIT_MODEL_TYPES, VIDEO_GENERATION_MODEL_TYPES, MUSIC_PROVIDERS } = modelTypes;
const { INFERENCE_MODEL_OPTIONS } = inferenceModels;
const { EXPRESS_VIDEO_IMAGE_MODEL_KEYS, EXPRESS_VIDEO_VIDEO_MODEL_KEYS } = expressModels;
const { BRANCHED_IMAGE_MODEL_KEYS, BRANCHED_VIDEO_MODEL_KEYS } = branchedModels;
const { KLING_V4_DURATION_SECONDS, normalizeKlingModelKey } = await import(new URL('src/utils/KlingModel.js', processorRoot));
const mediaLabels = new Map([
  ...IMAGE_GENERAITON_MODEL_TYPES, ...IMAGE_EDIT_MODEL_TYPES,
  ...VIDEO_GENERATION_MODEL_TYPES, ...MUSIC_PROVIDERS,
].map(row => [row.key, row.name]));

export const providers = {
  samsar: { label: 'Samsar.js', url: 'https://docs.samsar.one/external-requests', credential: 'SAMSAR_API_KEY', note: 'Call the hosted Samsar service using Samsar credits. The samsar-js client is the common entry point.' },
  openai: { label: 'OpenAI', url: 'https://platform.openai.com/docs/overview', credential: 'OPENAI_API_KEY', note: 'Native GPT inference, image and speech adapters; also required for local embedding indexes.' },
  anthropic: { label: 'Anthropic', url: 'https://platform.claude.com/docs/en/api/overview', credential: 'ANTHROPIC_API_KEY', note: 'Native Claude inference and assistant adapter.' },
  googleCloud: { label: 'Google Cloud', url: 'https://cloud.google.com/vertex-ai/generative-ai/docs', credential: 'Google service account / configured Google credentials', note: 'Gemini, Nano Banana, Veo, Google speech and Lyria. Music credentials and model access are validated separately.' },
  kimi: { label: 'Kimi', url: 'https://platform.kimi.ai/docs/overview', credential: 'KIMI_K3_API_KEY', note: 'Native Kimi text, vision and structured output; Samsar is the supported alternative.' },
  alibabaCloud: { label: 'Alibaba Cloud', url: 'https://www.alibabacloud.com/help/en/model-studio/', credential: 'ALIBABA_API_KEY', note: 'Native Qwen inference in Docker, Qwen Image, Wan and Happy Horse. Qwen Image requires standard pay-as-you-go access.' },
  gmicloud: { label: 'GMICloud via GenBlaze', url: 'https://docs.gmicloud.ai/', adapterUrl: 'https://github.com/backblaze-labs/genblaze', credential: 'GMI_API_KEY', note: 'Only exact model and operation mappings validated for your credential are enabled by the local GenBlaze gateway.' },
  fal: { label: 'fal', url: 'https://fal.ai/docs/documentation', credential: 'FAL_API_KEY', note: 'Supported media, speech, music, lip-sync and sound-effect adapters.' },
  openrouter: { label: 'OpenRouter', url: 'https://openrouter.ai/docs/quickstart', credential: 'OPENROUTER_API_KEY', note: 'Supported inference and vision routes. This does not enable image, video or audio generation.' },
  elevenlabs: { label: 'ElevenLabs', url: 'https://elevenlabs.io/docs/overview/intro', credential: 'ELEVENLABS_API_KEY', note: 'Direct music adapter. Speech is enabled through fal in the setup registry; do not assume a direct key enables every speech route.' },
  runway: { label: 'Runway', url: 'https://docs.dev.runwayml.com/', credential: 'RUNWAY_API_KEY', note: 'Native Runway video adapter.' },
  replicate: { label: 'Replicate', url: 'https://replicate.com/docs', credential: 'REPLICATE_API_TOKEN', note: 'The audio worker uses Replicate for AudioCraft music.' },
  custom: { label: 'Custom endpoint', url: 'https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md', credential: 'Adapter URL and server-side authorization', note: 'Register a compatible endpoint in your standalone deployment. Available only after configuration.' },
};

export const modalities = [
  { id: 'inference', label: 'Inference & vision', docs: '/external-requests#chat', field: 'inference_model (workflow) / model (chat)', description: 'Plan scenes, understand images, write copy and build assistants.' },
  { id: 'image', label: 'Image generation', docs: '/image-api#post-imagetext_to_image', field: 'image_model (workflow) / model (image)', description: 'Create scene images, illustrations and reusable visual assets.' },
  { id: 'image-edit', label: 'Image editing', docs: '/v2#v2-image-edit-routes', field: 'Route-specific edit model', description: 'Edit reference images, remove objects and fill selected regions.' },
  { id: 'video', label: 'Video generation', docs: '/external-requests#video', field: 'video_model', description: 'Generate motion from text, an image or first and last frames.' },
  { id: 'speech', label: 'Speech', docs: '/external-requests#audio', field: 'tts_model / provider', description: 'Turn dialogue into narration and voice tracks.' },
  { id: 'music', label: 'Music', docs: '/external-requests#audio', field: 'backingtrack_model / model', description: 'Generate a backing track for your video or an audio asset.' },
  { id: 'lip-sync', label: 'Lip sync', docs: '/external-requests#video', field: 'lip_sync_model', description: 'Match a visible speaker to a supplied audio track.' },
  { id: 'sound', label: 'Sound effects', docs: '/external-requests#video', field: 'sound_effect_model', description: 'Add sound to an existing video or generate an audio effect.' },
  { id: 'embeddings', label: 'Embeddings & search', docs: '/chat-api#post-chatcreate_embedding', field: 'Managed embedding model', description: 'Index content for semantic search and recommendations.' },
  { id: 'moderation', label: 'Moderation', docs: '/chat-api#post-v2externalmoderation', field: 'model', description: 'Classify content with the external moderation API.' },
  { id: 'transcription', label: 'Transcription', docs: '/external-requests#audio', field: 'Managed transcription model', description: 'Align speech with text for transcripts and subtitles.' },
];

const inference = new Map(INFERENCE_MODEL_OPTIONS.filter(row => row.exposeInCatalog !== false).map(row => [row.availabilityModel, row]));
const native = { 'gpt-6.2-astra': 'openai', 'gpt-6.1-sol': 'openai', 'claude-opus-5.5': 'anthropic', 'claude-fable-5.2': 'anthropic', 'gemini-4-carbon': 'googleCloud', 'gemini-4-neon': 'googleCloud', KIMIK3: 'kimi', 'QWEN3.8': 'alibabaCloud' };
const notes = {
  'gpt-6.2-astra': 'Default GPT model. Supports high and xhigh effort. Legacy gpt-6-astra and gpt-5.6-sol choices normalize to Astra 6.2; GPT 6.1 Sol is a separate choice. GenBlaze requires an exact validated mapping.',
  'gpt-6.1-sol': 'Supports text inference and vision with high or xhigh effort. Native OpenAI, OpenRouter, and Samsar adapters.',
  'claude-opus-5.5': 'Supports text inference and vision with high or xhigh effort. Native Anthropic, OpenRouter, and Samsar adapters.',
  'claude-fable-5.2': 'Supports text inference and vision with high or xhigh effort. Native Anthropic uses claude-fable-5-2; OpenRouter uses anthropic/claude-fable-5.2.',
  KIMIK3: 'Setup key KIMIK3; inference requests use kimi-k3. Native Kimi first, then Samsar; OpenRouter is not in this chain.',
  'QWEN3.8': 'Native Alibaba is a Docker option. Hosted Qwen uses OpenRouter internally; callers still use Samsar.js.',
  'gemini-4-carbon': 'Text and vision use High thinking. Saved Argon selections resolve to Carbon.',
  'GPTIMAGE2.5': 'Submit GPTIMAGE2.6 for GPT Image 2.6 Sunburst at High quality. Discovery and saved sessions use the compatible GPTIMAGE2.5 key.',
  'GPTIMAGE2.5EDIT': 'Submit GPTIMAGE2.6EDIT for the Sunburst edit model. The setup and storage key is GPTIMAGE2.5EDIT.',
  SEEDREAM: 'Stable key maps to Seedream 5.5 through fal or Samsar. GMICloud 5.0 mappings are excluded for new requests; accepted historical jobs retain their submitted route.',
  KLINGIMAGE4: 'Text-to-image through fal or Samsar. App workflows support one 720p image in 16:9 or 9:16; direct image requests support native 2K, 4K and 8K output. No image-edit route.',
  NANOBANANA2: 'Image generation catalog model; not in the current Express image allowlist.',
  NANOBANANA2EDIT: 'Used by image enhancement and branding removal. Multi-output image-set jobs bypass GenBlaze.',
  NANOBANANAPROEDIT: 'Required by VidGenie image-list mode. Multi-output image-set jobs bypass GenBlaze.',
  RUNWAYML: 'Express turns planned scene images into motion. This is different from a raw text-to-video model call.',
  'VEO3.1': 'Text-to-video model; the I2V variants have separate keys.',
  'VEO3.1FAST': 'Fast text-to-video model; use VEO3.1I2VFAST for Express scene animation.',
  'VEO3.1FLIV': 'Studio requires two adjacent image layers with a start frame in each. The single-image direct API creates only one layer.',
  'SEEDANCE2.0I2V': 'Hosted generation requires the enabled GMICloud route seedance-2-0-260128. In Docker the wizard offers fal or a validated GenBlaze route.',
  'SEEDANCE2.5I2V': 'The agent plans 5, 10 or 15 second scenes. Direct standard 2.5 clips also support 20 seconds at 720p. Exact GenBlaze route: seedance-2-5-260628. Hosted worker uses GMICloud internally.',
  'SEEDANCE2.5FLASHI2V': 'Seedance 2.5 Flash through fal or Samsar. Native audio, optional end frame, 480p or 720p, and 4–30 second clips. Hosted workflows retain standard 2.5 family rates. GMICloud Flash is not advertised without a verified model.',
  HAILUOPRO: 'Direct text-only clips require an adapter that accepts an omitted start image, such as the validated GenBlaze route. The fal worker submits to an image-to-video endpoint.',
  HAPPYHORSEI2V: 'Stable key currently maps to Happy Horse 1.1 I2V.',
  KLINGIMGTOVID4: `Kling 4 I2V: 720p, no native audio, ${KLING_V4_DURATION_SECONDS.join(', ')} second clips. Check the target deployment for adapter availability.`,
  KLINGTXTTOVID4: `Kling 4 T2V: 720p, no native audio, ${KLING_V4_DURATION_SECONDS.join(', ')} second clips. Direct clip generation; not an Express scene-motion selection.`,
  KLINGIMGTOVID3PRO: 'Legacy setup/request alias: new requests normalize to KLINGIMGTOVID4. Previously submitted jobs retain their saved endpoint. New submissions use the Kling 4 adapter chain.',
  KLINGIMGTOVIDTURBO: 'Legacy setup/request alias: new requests normalize to KLINGIMGTOVID4. Previously submitted jobs retain their saved endpoint. New submissions use the Kling 4 adapter chain.',
  ELEVENLABS: 'Use ELEVENLABS for Express or direct speech. The standalone wizard enables fal’s eleven-v3 speech adapter.',
  OPENAI_TTS: 'Use OPENAI for Express speech. Native OpenAI uses gpt-4o-mini-tts. GenBlaze requires an exact model mapping.',
  GOOGLE_TTS: 'Use GOOGLE in the Express tts_model field.',
  LYRIA3: 'The fal route uses google/lyria-3.5. Google’s native route depends on the configured API and model.',
  ELEVENLABS_MUSIC: 'The external music route uses fal. The worker defaults to elevenlabs/music/v2.5 on fal and music_v2_5 for native ElevenLabs.',
  MMAUDIOV2: 'Video-conditioned sound. This is separate from the audio-only SDAUDIO route.',
  MIRELOAI: 'Video-conditioned sound. Provide a video URL and the desired sound prompt.',
};

function modalityFor(key) {
  if (native[key] || inference.has(key)) return 'inference';
  if (['OPENAI_TTS', 'GOOGLE_TTS', 'ELEVENLABS'].includes(key)) return 'speech';
  if (['LYRIA3', 'ELEVENLABS_MUSIC'].includes(key)) return 'music';
  const action = actions[key]?.[0];
  return ({ image: 'image', image_edit: 'image-edit', video: 'video', lip_sync: 'lip-sync', sound_effect: 'sound' })[action];
}

export const models = Object.entries(providerMap).map(([setupKey, adapters]) => {
  const key = setupKey === 'gpt-5.6-sol' ? 'gpt-6.2-astra' : setupKey;
  const modality = modalityFor(key);
  const nativeAdapter = native[key];
  // Editorial order is deliberately separate from the runtime priority array.
  const ordered = [...new Set([nativeAdapter, 'samsar', ...adapters].filter(x => x && adapters.includes(x)))];
  const replacementKey = normalizeKlingModelKey(key);
  const isKlingAlias = replacementKey !== key && replacementKey === 'KLINGIMGTOVID4';
  const option = inference.get(key);
  return {
    key, setupKey, requestKey: option?.value || ({
      KIMIK3: 'kimi-k3', OPENAI_TTS: 'OPENAI', GOOGLE_TTS: 'GOOGLE',
      'GPTIMAGE2.5': 'GPTIMAGE2.6', 'GPTIMAGE2.5EDIT': 'GPTIMAGE2.6EDIT',
    })[key] || key,
    label: ({ 'gpt-6.2-astra': 'GPT 6.2 Astra', SEEDREAM: 'Seedream 5.5', SEEDANCEI2V: 'Seedance 1.5 I2V', HAPPYHORSEI2V: 'Happy Horse 1.1 I2V', HAILUOPRO: 'Hailuo 02 Pro', KLINGIMGTOVID3PRO: 'Kling 4 I2V (legacy 3 Pro key)', KLINGIMGTOVIDTURBO: 'Kling 4 I2V (legacy Turbo key)' })[key] || mediaLabels.get(key) || getDockerModelDisplayName(setupKey),
    modality, adapters: isKlingAlias ? ['samsar', 'fal'] : ordered,
    runtimePriority: adapters, nativeAdapter: nativeAdapter || null,
    hosted: adapters.includes('samsar') || ['ELEVENLABS', 'SEEDANCE2.0I2V', 'QWENIMAGE3PRO'].includes(key),
    ...(key === 'VEO3.1FLIV' ? { hosted: false, accessLabel: 'Studio session' } : {}),
    scope: isKlingAlias ? 'alias' : 'deployment',
    express: modality === 'image' ? EXPRESS_VIDEO_IMAGE_MODEL_KEYS.includes(key) : modality === 'video' ? EXPRESS_VIDEO_VIDEO_MODEL_KEYS.includes(key) : ['inference', 'speech', 'music'].includes(modality),
    branching: modality === 'inference' ? Boolean(option?.isBranchedInferenceModel) : modality === 'image' ? BRANCHED_IMAGE_MODEL_KEYS.includes(key) : modality === 'video' ? BRANCHED_VIDEO_MODEL_KEYS.includes(key) : false,
    note: notes[key] || 'Enable a supported adapter and check the target deployment before selecting this model.',
  };
});

// The processor can add inference models from runtime credentials ahead of the setup wizard.
const neon = inference.get('gemini-4-neon');
if (neon && !models.some(row => row.key === neon.value)) {
  models.push({
    key: neon.value, requestKey: neon.value, label: neon.label, modality: 'inference',
    adapters: ['googleCloud', 'samsar', 'gmicloud', 'openrouter'], nativeAdapter: 'googleCloud',
    hosted: true, scope: 'runtime', express: true, branching: Boolean(neon.isBranchedInferenceModel),
    note: 'Text and vision use High thinking. The processor discovers Neon from configured providers independently of the wizard’s Carbon entry. GenBlaze requires an exact Neon mapping.',
  });
}

for (const option of INFERENCE_MODEL_OPTIONS.filter(row => row.exposeInCatalog === false && row.reasoningEffort === 'xhigh')) {
  const base = models.find(row => row.key === option.availabilityModel);
  if (!base) continue;
  models.push({
    key: option.value, requestKey: option.value, label: `${base.label} · extra high reasoning`,
    modality: 'inference', adapters: base.adapters.filter(adapter => adapter !== 'gmicloud'),
    nativeAdapter: base.nativeAdapter, hosted: base.hosted, scope: 'option', express: true,
    branching: Boolean(option.isBranchedInferenceModel),
    note: `Reasoning option on ${base.label}; providers receive the base model with xhigh effort. Omitted from the normal runtime catalog.`,
  });
}

for (const [modality, entries] of [['image', IMAGE_GENERAITON_MODEL_TYPES], ['image-edit', IMAGE_EDIT_MODEL_TYPES], ['video', VIDEO_GENERATION_MODEL_TYPES], ['music', MUSIC_PROVIDERS]]) {
  for (const entry of entries) {
    if (models.some(row => row.key === entry.key) || entry.key.startsWith('CUSTOM_')) continue;
    models.push({
      key: entry.key, requestKey: entry.key, label: entry.name, modality,
      adapters: [], hosted: false, scope: 'processor',
      express: modality === 'image' ? EXPRESS_VIDEO_IMAGE_MODEL_KEYS.includes(entry.key) : modality === 'video' ? EXPRESS_VIDEO_VIDEO_MODEL_KEYS.includes(entry.key) : false,
      branching: modality === 'image' ? BRANCHED_IMAGE_MODEL_KEYS.includes(entry.key) : modality === 'video' ? BRANCHED_VIDEO_MODEL_KEYS.includes(entry.key) : false,
      note: notes[entry.key] || 'Retained in the processor catalog. The current Studio picker omits this key.',
    });
  }
}

// These worker routes and client options differ from the processor's media type list.
for (const key of ['KLINGIMGTOVID4', 'KLINGTXTTOVID4']) {
  const row = models.find(model => model.key === key);
  if (row?.scope !== 'processor') continue;
  Object.assign(row, { adapters: ['samsar', 'fal'], hosted: true, scope: 'runtime' });
}
for (const [key, provider] of [['CASSETTEAI', 'fal'], ['AUDIOCRAFT', 'replicate']]) {
  const row = models.find(model => model.key === key);
  if (row?.scope !== 'processor') continue;
  Object.assign(row, {
    adapters: ['samsar', provider], hosted: true, scope: 'runtime',
    note: 'Audio Studio and the direct music worker support this key. Express backingtrack_model accepts LYRIA3 or ELEVENLABS_MUSIC.',
  });
}
for (const [key, label] of [['SORA2', 'Sora 2'], ['SORA2PRO', 'Sora 2 Pro'], ['HAILUO', 'Hailuo 02 Standard']]) {
  if (models.some(row => row.key === key)) continue;
  models.push({
    key, requestKey: key, label, modality: 'video', adapters: [], hosted: false, scope: 'studio',
    express: false, branching: false, note: 'Present in the client video picker. The direct video worker has no matching submission handler. Choose a model with a documented route for API requests.',
  });
}

function addWorkerVideo(key, details) {
  const existing = models.find(row => row.key === key);
  if (existing) Object.assign(existing, details);
  else models.push({ key, requestKey: key, modality: 'video', express: false, branching: false, ...details });
}

// The direct I2V queue dispatches by worker key. Its contract extends beyond the
// picker and the setup registry. A metered fal call must seal a matching tariff.
for (const [key, label, detail] of [
  ['SDVIDEO', 'Stable Video', 'Uses the starting image.'],
  ['SKYREELSI2V', 'SkyReels I2V', 'Uses the starting image and prompt.'],
  ['VIDUI2V', 'Vidu I2V', 'Uses the starting image and prompt.'],
  ['VEOI2V', 'Veo 2 I2V', 'Use VEOI2V for the image-conditioned Veo 2 worker.'],
  ['PIXVERSEI2V', 'PixVerse 4.5 I2V', 'Metered submissions accept 720p at 5 or 8 seconds.'],
  ['PIXVERSEI2VFAST', 'PixVerse 4.5 Fast I2V', 'Metered submissions accept 720p at 5 or 8 seconds.'],
  ['PIKA2.2I2V', 'Pika 2.2 I2V', 'Metered submissions accept the 5-second 720p configuration.'],
  ['MAGIDISTILLED', 'Magi Distilled I2V', 'The metered configuration uses the provider defaults of 96 frames, 720p and 16 steps.'],
  ['WANI2V', 'Wan 2.2 A14B I2V', 'Uses 81 frames by default or 121 for a requested duration of 7 seconds. The tariff uses 16 frames per second.'],
  ['WANI2V5B', 'Wan 2.2 5B I2V', 'Metered requests support 81 frames. A requested duration of 7 seconds selects 121 frames and fails tariff validation.'],
  ['KLINGIMGTOVIDSTANDARD', 'Kling 1.6 Standard I2V', 'Routes to fal’s v1.6 standard image-to-video endpoint.'],
  ['KLINGIMGTOVIDPROMASTER', 'Kling 2 Master I2V', 'Routes to fal’s v2 master image-to-video endpoint.'],
]) {
  addWorkerVideo(key, {
    label, adapters: ['samsar', 'fal'], scope: 'runtime', hosted: true, accessLabel: 'Direct image-to-video',
    note: `Send a public starting image through direct_image_to_video. ${detail} Outside the standard Express allowlist and current Studio picker.`,
  });
}

for (const [key, label, scope, accessLabel, note, adapters] of [
  ['HAIPER2.0', 'Haiper 2.0 I2V', 'gated', 'Tariff unavailable', 'The fal worker has submission and polling handlers. Metered direct requests are rejected before the provider call because this model has no configured tariff.', ['fal']],
  ['VEO', 'Veo 2 text-to-video', 'gated', 'Worker only', 'The worker has a priced fal text-only endpoint. The direct text-to-video API excludes this key. Use VEOI2V to animate a starting image.', ['fal']],
  ['KLINGTXTTOVIDSTANDARD', 'Kling 1.6 Standard text-to-video', 'gated', 'Worker only', 'The worker retains a priced fal text-only endpoint. The direct text-to-video allowlist excludes this key.', ['fal']],
  ['KLINGTXTTOVIDPRO', 'Kling 1.6 Pro text-to-video', 'gated', 'Worker only', 'The worker retains a priced fal text-only endpoint. The direct text-to-video allowlist excludes this key.', ['fal']],
  ['KLING', 'Kling (unspecified version)', 'gated', 'No mapped endpoint', 'The generic worker key has no matching Kling endpoint or metered tariff. Use a versioned key.', []],
  ['LUMA', 'Luma', 'gated', 'No active worker', 'The legacy queue key has no active native submission or polling handler.', []],
  ['LUMAFLASH2', 'Luma Flash 2', 'gated', 'No active worker', 'The legacy queue key has no active native submission or polling handler.', []],
  ['KLINGTXTTOVIDTURBO', 'Kling 4 T2V (legacy Turbo key)', 'alias', 'Direct text-to-video', 'New text-to-video requests normalize this key to KLINGTXTTOVID4.', ['samsar', 'fal']],
  ['KLINGTXTTOVID3PRO', 'Kling 4 T2V (legacy 3 Pro key)', 'alias', 'Direct text-to-video', 'New text-to-video requests normalize this key to KLINGTXTTOVID4.', ['samsar', 'fal']],
]) {
  addWorkerVideo(key, { label, scope, accessLabel, note, adapters, hosted: scope === 'alias' });
}

for (const [key, label, modality, note] of [
  ['CUSTOM_TEXT_TO_IMAGE:<adapter-id>', 'Custom image endpoint', 'image', 'Register a named standalone image adapter; use the exact returned key. The standalone Express image validator also accepts this key. Includes the optional Vast.ai FLUX.2 utility.'],
  ['CUSTOM_IMAGE_TO_VIDEO', 'Custom video endpoint', 'video', 'Requires a compatible standalone image-to-video adapter and its configured authorization.'],
  ['CUSTOM_TEXT_TO_SPEECH', 'Custom speech endpoint', 'speech', 'Select a configured standalone text-to-speech endpoint for an audio job.'],
  ['CUSTOM_TEXT_TO_SOUND_EFFECT', 'Custom sound effect endpoint', 'sound', 'Generate audio with a configured standalone text-to-sound-effect endpoint.'],
  ['CUSTOM_TEXT_TO_MUSIC', 'Custom music endpoint', 'music', 'Requires a compatible configured text-to-music endpoint.'],
]) models.push({ key, requestKey: key, label, modality, adapters: ['custom'], hosted: false, scope: 'custom', express: false, branching: false, note });

for (const [key, label, modality, adapters, note] of [
  ['text-embedding-3-small', 'OpenAI embedding vectors', 'embeddings', ['samsar', 'openai'], 'The raw v2 embeddings endpoint accepts only this model. It returns 1,536 dimensions.'],
  ...['omni-moderation-latest', 'omni-moderation-2024-09-26', 'text-moderation-latest', 'text-moderation-stable'].map(key => [key, key, 'moderation', ['samsar', 'openai'], key === 'omni-moderation-latest' ? 'Default moderation model.' : 'Accepted model key on the external moderation route.']),
  ['text-embedding-3-large', 'OpenAI embeddings', 'embeddings', ['samsar', 'openai'], 'Hosted search is accessed through Samsar.js. Local indexing still requires OPENAI_API_KEY; crawling URLs also requires FIRECRAWL_API_KEY.'],
  ['whisper-1', 'Whisper transcript alignment', 'transcription', ['samsar', 'openai'], 'Managed transcript-alignment route; not a freely selectable Express inference model.'],
  ['PLAYAI', 'PlayAI speech', 'speech', ['samsar', 'fal'], 'The direct speech worker uses fal-ai/playai/tts/v3. Express speech accepts OPENAI, GOOGLE or ELEVENLABS.'],
  ['SDAUDIO', 'Audio sound effects', 'sound', ['samsar', 'fal'], 'Hosted text-to-sound-effect audio route. Different from video-conditioned MMAudio and Mirelo.'],
]) models.push({ key, requestKey: key, label, modality, adapters, hosted: true, scope: 'service', express: false, branching: false, note, ...(key === 'text-embedding-3-small' ? { docs: '/external-requests#embeddings' } : {}), ...(key === 'SDAUDIO' ? { docs: '/external-requests#audio' } : {}) });

enrichImageSessionCatalog(models);

export default { version: 1, providers, modalities, models };
