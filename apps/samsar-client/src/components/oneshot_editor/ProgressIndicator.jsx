import { selectPreviewPreloadSegments } from '../../utils/sessionLoadingPolicy.mjs';
import { getVidgeniePreviewFrameStyle } from './vidgenieLayout.js';
import { isWalletShortfall } from '../guidedHelp/creditEvents.js';
import { SkeletonBlock, SkeletonStatus } from '../common/LoadingSkeleton.jsx';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';
import { getStudioMediaIdentity } from '../video/util/studioMediaIdentity.mjs';
import { useStablePreviewMedia } from './useStablePreviewMedia.js';
// ProgressIndicator.jsx
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { FaChevronDown, FaPause, FaPlay, FaSpinner, FaStepForward, FaVolumeMute, FaVolumeUp } from 'react-icons/fa';
import './mobileStyles.css';
import { useColorMode } from '../../contexts/ColorMode.jsx';
import { useLocalization } from '../../contexts/LocalizationContext.jsx';
import StepImageReviewPanel from './StepImageReviewPanel.jsx';
import {
  clampAudioValue,
  isMusicLikeAudioType,
  isSpeechLikeAudioType,
  shouldDuckMusicAgainstAudioType,
} from '../video/util/audioPreviewDucking.js';
import { IS_STANDALONE_DEPLOYMENT } from '../../utils/environment.jsx';
import { resolvePrivateMediaUrl } from '../../utils/privateMediaUrl.mjs';

const PROCESSOR_API_URL = import.meta.env.VITE_PROCESSOR_API;
const STATIC_ASSET_BASE_URL = (
  import.meta.env.VITE_STATIC_CDN_URL ||
  'https://static.samsar.one'
).replace(/\/+$/, '');
const PREVIEW_MUSIC_DUCKED_VOLUME_RATIO = 0.225;
const PREVIEW_MEDIA_PRELOAD_TIMEOUT_MS = 15000;
const PREVIEW_AUDIO_SEEK_TOLERANCE_SECONDS = 0.12;
const PREVIEW_VIDEO_SEEK_TOLERANCE_SECONDS = 0.12;
const PREVIEW_VIDEO_METADATA_READY_STATE = 1;
const PREVIEW_VIDEO_FRAME_READY_STATE = 2;
const PREVIEW_AUDIO_READY_STATE = 3;
const PREVIEW_VIDEO_PLAYBACK_READY_STATE = 3;
const PREVIEW_CLOCK_INTERVAL_MS = 50;
const MOBILE_PREVIEW_MEDIA_QUERY = '(hover: none), (pointer: coarse), (max-width: 767px)';
const USER_RESOURCES_PREFIX = 'user_resources/';
const LAYER_ID_FIELDS = ['id', '_id', 'layerId', 'layer_id'];
const MOBILE_SINGLE_VIDEO_LOAD_STAGES = new Set(['ai_video_generation', 'lip_sync_generation']);
const TIMELINE_SEGMENT_TARGET_WIDTH_PX = 48;
const TIMELINE_SECONDS_TARGET_WIDTH_PX = 6;
const TIMELINE_MAX_WIDTH_FACTOR = 2;
const previewVisualReadyCache = new Set();
const previewAudioPrimeOwners = new WeakMap();

const STAGE_ORDER = [
  'prompt_generation',
  'image_generation',
  'speech_generation',
  'music_generation',
  'audio_generation',
  'ai_video_generation',
  'lip_sync_generation',
  'sound_effect_generation',
  'narrator_avatar_generation',
  'frame_generation',
  'video_generation',
];

const STAGE_LABELS = {
  get prompt_generation() { return uiText("Generating prompt"); },
  get image_generation() { return uiText("Generating images"); },
  get speech_generation() { return uiText("Generating speech"); },
  get music_generation() { return uiText("Generating music"); },
  get audio_generation() { return uiText("Generating audio"); },
  get ai_video_generation() { return uiText("Generating video clips"); },
  get lip_sync_generation() { return uiText("Generating lip sync"); },
  get sound_effect_generation() { return uiText("Generating sound effects"); },
  get narrator_avatar_generation() { return uiText("Generating narrator avatar"); },
  get frame_generation() { return uiText("Rendering frames"); },
  get video_generation() { return uiText("Rendering final video"); },
};

function normalizeNumber(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildProcessorAssetUrl(path) {
  const normalizedPath = String(path || '').replace(/^\/+/, '');
  const baseUrl = typeof PROCESSOR_API_URL === 'string'
    ? PROCESSOR_API_URL.trim().replace(/\/+$/, '')
    : '';
  return baseUrl ? `${baseUrl}/${normalizedPath}` : `/${normalizedPath}`;
}

function normalizeAssetUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  const privateMediaUrl = resolvePrivateMediaUrl(trimmed, {
    processorApiUrl: PROCESSOR_API_URL,
    staticCdnUrl: STATIC_ASSET_BASE_URL,
  });
  if (privateMediaUrl) return privateMediaUrl;
  const relativePath = trimmed.replace(/^\/+/, '');
  if (relativePath.startsWith(USER_RESOURCES_PREFIX)) {
    return `${STATIC_ASSET_BASE_URL}/${relativePath}`;
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    try {
      const parsedUrl = new URL(trimmed);
      const pathname = parsedUrl.pathname.replace(/^\/+/, '');
      if (pathname.startsWith(USER_RESOURCES_PREFIX)) {
        return `${STATIC_ASSET_BASE_URL}/${pathname}${parsedUrl.search || ''}`;
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }
  return buildProcessorAssetUrl(relativePath);
}

function normalizeStatus(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function isCompletedStatus(value) {
  const normalized = normalizeStatus(value);
  return normalized === 'COMPLETED' || normalized === 'SUCCESS' || normalized === 'SUCCEEDED' || normalized === 'DONE';
}

function getStatusMap(expressGenerationStatus, generationStatusDetails) {
  if (expressGenerationStatus && typeof expressGenerationStatus === 'object') {
    return expressGenerationStatus;
  }
  return generationStatusDetails?.session?.stages || {};
}

function getProgressPercentage(status, generationStatusDetails) {
  const completedStages = Array.isArray(generationStatusDetails?.session?.completedStages)
    ? generationStatusDetails.session.completedStages
    : null;
  if (completedStages && completedStages.length > 0) {
    return Math.min(100, (completedStages.length / STAGE_ORDER.length) * 100);
  }
  if (!status || Object.keys(status).length === 0) return 0;
  const stageKeys = STAGE_ORDER.filter((stage) => status[stage] !== undefined);
  const keys = stageKeys.length ? stageKeys : Object.keys(status);
  const completedTasks = keys.filter((key) => isCompletedStatus(status[key])).length;
  return (completedTasks / keys.length) * 100;
}

function getStageLabel(stage, t) {
  if (!stage) return null;
  const translationMap = {
    prompt_generation: t('progress.generatingPrompt'),
    image_generation: t('progress.generatingImage'),
    audio_generation: t('progress.generatingAudio'),
    ai_video_generation: t('progress.generatingAiVideo'),
    lip_sync_generation: t('progress.generatingLipSync'),
    sound_effect_generation: t('progress.generatingSoundEffects'),
    frame_generation: t('progress.generatingFrames'),
    video_generation: t('progress.finalVideoGeneration'),
  };
  return translationMap[stage] || STAGE_LABELS[stage] || uiText('Processing');
}

function getCurrentStep(status, t, generationStatusDetails) {
  const explicitLabel =
    generationStatusDetails?.current_step_label ||
    generationStatusDetails?.step?.current_step_label ||
    generationStatusDetails?.session?.currentStage;
  if (explicitLabel && !STAGE_ORDER.includes(explicitLabel)) {
    const stage = generationStatusDetails?.current_step || generationStatusDetails?.step?.current_step;
    return stage && STAGE_ORDER.includes(stage) ? getStageLabel(stage, t) : uiText(explicitLabel);
  }

  const explicitStage =
    generationStatusDetails?.current_step ||
    generationStatusDetails?.step?.current_step ||
    generationStatusDetails?.session?.currentStage;
  if (explicitStage) {
    return getStageLabel(explicitStage, t);
  }

  if (!status || !Object.keys(status).length) return null;
  for (const stage of STAGE_ORDER) {
    if (status[stage] !== undefined && !isCompletedStatus(status[stage])) {
      return getStageLabel(stage, t);
    }
  }
  return t('progress.allStepsCompleted');
}

function getCurrentStageKey(status, generationStatusDetails) {
  const explicitStage =
    generationStatusDetails?.current_step ||
    generationStatusDetails?.step?.current_step ||
    generationStatusDetails?.session?.currentStage;
  if (STAGE_ORDER.includes(explicitStage)) {
    return explicitStage;
  }

  if (!status) return null;
  for (const stage of STAGE_ORDER) {
    if (status[stage] !== undefined && !isCompletedStatus(status[stage])) {
      return stage;
    }
  }
  return null;
}

function resolveSegmentEnd(startTime, duration, endTime, fallbackDuration) {
  if (endTime !== null && endTime > startTime) return endTime;
  if (duration !== null && duration > 0) return startTime + duration;
  return startTime + fallbackDuration;
}

function buildVideoSegment({
  source,
  asset,
  index,
  keyPrefix,
  title,
  startTime,
  endTime,
}) {
  const normalizedUrl = normalizeAssetUrl(asset?.url);
  if (!normalizedUrl) return null;
  const sourceId = source?.id || source?._id || index;
  const assetStage = asset.stage || source?.preview?.stage || 'media';

  return {
    key: `${keyPrefix}-${sourceId}-${assetStage}-${getStudioMediaIdentity(normalizedUrl)}`,
    title,
    type: asset.type === 'video' ? 'video' : 'image',
    stage: assetStage,
    status: source?.preview?.status || source?.image?.status || source?.aiVideo?.status || source?.status || asset?.status || null,
    startTime,
    endTime,
    duration: Math.max(0.2, endTime - startTime),
    url: normalizedUrl,
  };
}

function normalizeLayerIdentifier(value) {
  if (value === undefined || value === null || value === '') return '';
  return String(value).trim();
}

function getLayerIdentifierSet(layer = {}) {
  const identifiers = new Set();
  LAYER_ID_FIELDS.forEach((field) => {
    const identifier = normalizeLayerIdentifier(layer?.[field]);
    if (identifier) {
      identifiers.add(identifier);
    }
  });
  return identifiers;
}

function findRawLayerForPreview(rawLayers, layer, index) {
  if (!Array.isArray(rawLayers) || rawLayers.length === 0) {
    return {};
  }

  const identifiers = getLayerIdentifierSet(layer);
  if (identifiers.size > 0) {
    const matchingLayer = rawLayers.find((candidate) => {
      const candidateIdentifiers = getLayerIdentifierSet(candidate);
      return [...candidateIdentifiers].some((identifier) => identifiers.has(identifier));
    });
    if (matchingLayer) {
      return matchingLayer;
    }
  }

  return rawLayers[index] || {};
}

function firstAssetCandidate(candidates = []) {
  return candidates.find((candidate) => normalizeAssetUrl(candidate.url)) || null;
}

function getRawItemAssetUrl(item) {
  if (!item || typeof item !== 'object') return '';
  return (
    item.url ||
    item.previewUrl ||
    item.preview_url ||
    item.signedUrl ||
    item.signed_url ||
    item.displayUrl ||
    item.display_url ||
    item.src ||
    item.imageUrl ||
    item.image_url ||
    item.rawUrl ||
    item.raw_url ||
    item.enhancedUrl ||
    item.enhanced_url ||
    item.assetPath ||
    item.path ||
    (typeof item.image === 'string' && item.image.includes('/') ? item.image : '')
  );
}

function buildVideoAssetCandidates({ stage, status, localUrls = [], remoteUrls = [] }) {
  const orderedUrls = IS_STANDALONE_DEPLOYMENT
    ? [...localUrls, ...remoteUrls]
    : [...remoteUrls, ...localUrls];
  return orderedUrls
    .filter((url, index, urls) => typeof url === 'string' && url.trim() && urls.indexOf(url) === index)
    .map((url) => ({
      type: 'video',
      stage,
      status,
      url,
    }));
}

function resolveLayerPreviewAsset(layer = {}, rawLayer = {}) {
  const rawImageSession = rawLayer.imageSession || layer.imageSession || {};
  const rawActiveItems = Array.isArray(rawImageSession.activeItemList)
    ? rawImageSession.activeItemList
    : [];
  const rawBaseItem = rawActiveItems.find((item) => item?.is_base_image === true) ||
    rawActiveItems.find((item) => item?.type === 'image') ||
    rawActiveItems[0] ||
    null;
  const detailedItemUrl = Array.isArray(layer.image?.items)
    ? layer.image.items.find((item) => item?.isPrimary)?.url || layer.image.items[0]?.url
    : '';
  const frameImages = layer.frameImages || rawLayer.frameImages || {};
  const editedImageUrl = layer.image?.editedImage ||
    layer.editedImage?.url ||
    (typeof layer.editedImage === 'string' ? layer.editedImage : '') ||
    rawImageSession.activeEditedImage;
  const previewVideoCandidate = layer.preview?.type === 'video'
    ? {
        type: 'video',
        stage: layer.preview?.stage || 'media',
        status: layer.preview?.status,
        url: layer.preview?.url,
      }
    : null;
  const videoCandidates = [
    ...buildVideoAssetCandidates({
      stage: 'lip_sync_generation',
      status: layer.lipSyncVideo?.status || rawLayer.lipSyncVideoGenerationStatus,
      localUrls: [rawLayer.lipSyncVideoLayer],
      remoteUrls: [layer.lipSyncVideo?.url, rawLayer.lipSyncRemoteLink],
    }),
    ...buildVideoAssetCandidates({
      stage: 'sound_effect_generation',
      status: layer.soundEffectVideo?.status || rawLayer.soundEffectVideoGenerationStatus,
      localUrls: [rawLayer.soundEffectVideoLayer],
      remoteUrls: [layer.soundEffectVideo?.url, rawLayer.soundEffectRemoteLink],
    }),
    ...buildVideoAssetCandidates({
      stage: 'ai_video_generation',
      status: layer.aiVideo?.status || rawLayer.aiVideoGenerationStatus,
      localUrls: [rawLayer.aiVideoLayer],
      remoteUrls: [layer.aiVideo?.url, rawLayer.aiVideoRemoteLink],
    }),
    ...buildVideoAssetCandidates({
      stage: 'user_video',
      status: layer.userVideo?.status || rawLayer.userVideoGenerationStatus,
      localUrls: [rawLayer.userVideoLayer],
      remoteUrls: [layer.userVideo?.url, rawLayer.userVideoRemoteLink],
    }),
    ...(previewVideoCandidate ? [previewVideoCandidate] : []),
  ];
  const imageCandidates = [
    { type: 'image', stage: 'image_generation', url: frameImages.startFrameUrl },
    { type: 'image', stage: 'image_generation', url: frameImages.startFrame },
    { type: 'image', stage: 'image_generation', url: frameImages.aiLayerStartFrame },
    { type: 'image', stage: 'image_generation', url: frameImages.baseLayerStartFrame },
    { type: 'image', stage: 'image_generation', url: frameImages.aiVideoThumbnailPath },
    { type: 'image', stage: 'image_generation', url: frameImages.thumbnailPath },
    { type: 'image', stage: 'image_generation', url: layer.aiLayerStartFrame || rawLayer.aiLayerStartFrame },
    { type: 'image', stage: 'image_generation', url: layer.baseLayerStartFrame || rawLayer.baseLayerStartFrame },
    { type: 'image', stage: 'image_generation', url: layer.aiVideoThumbnailPath || rawLayer.aiVideoThumbnailPath },
    { type: 'image', stage: 'image_generation', url: layer.thumbnailPath || rawLayer.thumbnailPath },
    { type: 'image', stage: 'image_generation', url: editedImageUrl },
    {
      type: layer.preview?.type || 'image',
      stage: layer.preview?.stage || 'image_generation',
      url: layer.preview?.type !== 'video' ? layer.preview?.url : '',
    },
    { type: 'image', stage: 'image_generation', url: layer.image?.url },
    { type: 'image', stage: 'image_generation', url: detailedItemUrl },
    { type: 'image', stage: 'image_generation', url: getRawItemAssetUrl(rawBaseItem) },
    { type: 'image', stage: 'image_generation', url: rawImageSession.activeImageRemoteLink },
    { type: 'image', stage: 'image_generation', url: rawImageSession.videoRenderStartFrameImage },
    { type: 'image', stage: 'image_generation', url: rawImageSession.activeGeneratedImage },
    { type: 'image', stage: 'image_generation', url: rawImageSession.activeEditedImage },
    { type: 'image', stage: 'image_generation', url: rawImageSession.activeSelectedImage },
  ];
  return firstAssetCandidate(videoCandidates) || firstAssetCandidate(imageCandidates);
}

function buildVisualSegments(sessionPreview, rawSessionDetails) {
  const normalizedLayers = Array.isArray(sessionPreview?.layers) ? sessionPreview.layers : [];
  const rawLayers = Array.isArray(rawSessionDetails?.layers) ? rawSessionDetails.layers : [];
  const shouldUseRawLayers = normalizedLayers.length === 0 && rawLayers.length > 0;
  const layers = shouldUseRawLayers ? rawLayers : normalizedLayers;
  const globalVideos = Array.isArray(sessionPreview?.globalVideos) ? sessionPreview.globalVideos : [];
  const layerSegments = layers
    .map((layer, index) => {
      const rawLayer = shouldUseRawLayers ? layer : findRawLayerForPreview(rawLayers, layer, index);
      const asset = resolveLayerPreviewAsset(layer, rawLayer);
      const startTime = Math.max(0, normalizeNumber(layer.startTime ?? layer.durationOffset, 0));
      const duration = normalizeNumber(layer.duration, null);
      const endTime = resolveSegmentEnd(startTime, duration, normalizeNumber(layer.endTime, null), 4);
      return buildVideoSegment({
        source: layer,
        asset,
        index,
        keyPrefix: 'layer',
        title: layer.prompt || layer.videoGenerationPrompt || layer.image?.prompt || layer.imageSession?.prompt || uiText("Scene {value0}", { value0: index + 1 }),
        startTime,
        endTime,
      });
    })
    .filter(Boolean);

  const globalVideoSegments = globalVideos
    .map((video, index) => {
      const startTime = Math.max(0, normalizeNumber(video.startTime, 0));
      const duration = normalizeNumber(video.duration, null);
      const endTime = resolveSegmentEnd(startTime, duration, normalizeNumber(video.endTime, null), 4);
      return buildVideoSegment({
        source: video,
        asset: {
          ...video,
          type: 'video',
          stage: 'ai_video_generation',
          url: video.url,
        },
        index,
        keyPrefix: 'global-video',
        title: video.title || uiText("Video {value0}", { value0: index + 1 }),
        startTime,
        endTime,
      });
    })
    .filter(Boolean);

  return [...layerSegments, ...globalVideoSegments]
    .sort((left, right) => left.startTime - right.startTime);
}

function buildAudioSegments(sessionPreview) {
  const audioLayers = [
    ...(Array.isArray(sessionPreview?.audioLayers) ? sessionPreview.audioLayers : []),
    ...(Array.isArray(sessionPreview?.globalAudioLayers) ? sessionPreview.globalAudioLayers : []),
  ];

  return audioLayers
    .filter((layer) => isPreviewAudioLayerPlayable(layer))
    .map((layer, index) => {
      const url = normalizeAssetUrl(layer.url);
      if (!url) return null;
      const startTime = Math.max(0, normalizeNumber(layer.startTime, 0));
      const duration = normalizeNumber(layer.duration, null);
      const endTime = resolveSegmentEnd(startTime, duration, normalizeNumber(layer.endTime, null), 4);
      const type = typeof layer.type === 'string' ? layer.type.toLowerCase() : 'audio';
      const volumeValue = normalizeNumber(layer.volume, 1);
      const volume = Math.max(0, Math.min(1, volumeValue > 1 ? volumeValue / 100 : volumeValue));
      return {
        key: `audio-${layer.id || index}`,
        title: layer.prompt || layer.speakerCharacterName || layer.speaker || `${type} ${index + 1}`,
        type,
        status: layer.status,
        startTime,
        endTime,
        duration: Math.max(0.2, endTime - startTime),
        sourceTrimStartTime: Math.max(0, normalizeNumber(layer.sourceTrimStartTime, 0)),
        volume,
        url,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.startTime - right.startTime);
}

function resolveTimelineDuration(sessionPreview, visualSegments, audioSegments) {
  const explicitDuration = normalizeNumber(sessionPreview?.duration, null);
  if (explicitDuration && explicitDuration > 0) return explicitDuration;
  const ends = [...visualSegments, ...audioSegments].map((segment) => segment.endTime).filter(Number.isFinite);
  return ends.length ? Math.max(...ends) : 0;
}

function findActiveVisualSegment(segments, previewTime) {
  if (!segments.length) return null;
  return (
    segments.find((segment) => previewTime >= segment.startTime && previewTime < segment.endTime) ||
    [...segments].reverse().find((segment) => previewTime >= segment.startTime) ||
    segments[0]
  );
}

function normalizeAudioType(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toLowerCase();
  if (
    normalized === 'background_music' ||
    normalized === 'background music' ||
    normalized === 'bgm' ||
    normalized === 'backing_track' ||
    normalized === 'backing track'
  ) {
    return 'music';
  }
  if (
    normalized === 'custom_speech' ||
    normalized === 'custom speech' ||
    normalized === 'recorded_speech' ||
    normalized === 'recorded speech'
  ) {
    return 'speech';
  }
  if (normalized === 'sound') {
    return 'sound_effect';
  }
  if (normalized === 'lip sync') {
    return 'lip_sync';
  }
  return normalized;
}

function isPreviewAudioLayerPlayable(layer = {}) {
  const hasExplicitSelectionState =
    typeof layer.isEnabled === 'boolean' || typeof layer.defaultSelected === 'boolean';
  const isSelectedLayer = hasExplicitSelectionState
    ? Boolean(layer.isEnabled || layer.defaultSelected)
    : true;
  const status = normalizeStatus(layer.status);

  return isSelectedLayer && status !== 'PENDING' && status !== 'FAILED';
}

function isSpeechAudio(segment) {
  const type = normalizeAudioType(segment?.type);
  return isSpeechLikeAudioType(type) || type === 'voice' || type === 'voiceover';
}

function isSegmentActiveAtTime(segment, previewTime) {
  return previewTime >= segment.startTime && previewTime < segment.endTime;
}

function getTimelineStripStyle(segments = [], timelineDuration) {
  const segmentCountWidth =
    Math.max(1, segments.length) * TIMELINE_SEGMENT_TARGET_WIDTH_PX;
  const durationWidth =
    Math.max(0, timelineDuration) * TIMELINE_SECONDS_TARGET_WIDTH_PX;
  const preferredWidth = Math.ceil(Math.max(segmentCountWidth, durationWidth));

  // Keep ordinary timelines fully visible. Dense or long timelines can grow,
  // but never beyond two timeline-panel widths.
  return {
    width: `max(100%, min(${TIMELINE_MAX_WIDTH_FACTOR * 100}%, ${preferredWidth}px))`,
  };
}

function getTimelineSegmentStyle(segment, timelineDuration, constrainToTimeline = false) {
  if (!segment || timelineDuration <= 0) {
    return { left: '0%', width: '100%' };
  }

  const rawLeft = (segment.startTime / timelineDuration) * 100;
  const rawWidth = (segment.duration / timelineDuration) * 100;

  if (!constrainToTimeline) {
    return { left: `${rawLeft}%`, width: `${Math.max(rawWidth, 2)}%` };
  }

  const left = Math.max(0, Math.min(rawLeft, 99.5));
  const right = Math.min(100, left + Math.max(rawWidth, 2));
  const width = Math.max(0.5, right - left);

  return { left: `${left}%`, width: `${width}%` };
}

function resolveAudioVolume(segment, audioSegments, previewTime, masterVolume = 1, muted = false) {
  if (muted) return 0;
  const baseVolume = clampAudioValue((segment.volume ?? 1) * masterVolume);
  if (!isMusicLikeAudioType(segment?.type)) return baseVolume;
  const hasActiveDuckingLayer = audioSegments.some((candidate) => (
    candidate.key !== segment.key &&
    shouldDuckMusicAgainstAudioType(candidate?.type) &&
    isSegmentActiveAtTime(candidate, previewTime)
  ));
  return hasActiveDuckingLayer ? baseVolume * PREVIEW_MUSIC_DUCKED_VOLUME_RATIO : baseVolume;
}

function formatTime(seconds) {
  const normalized = Math.max(0, normalizeNumber(seconds, 0));
  const minutes = Math.floor(normalized / 60);
  const wholeSeconds = Math.floor(normalized % 60);
  return `${minutes}:${wholeSeconds.toString().padStart(2, '0')}`;
}

function normalizePreviewAspectRatio(sessionPreview) {
  const value =
    sessionPreview?.aspectRatio ||
    sessionPreview?.aspect_ratio ||
    sessionPreview?.input?.aspect_ratio;
  return value === '9:16' ? '9:16' : '16:9';
}

function getPreviewVisualCacheKey(segment) {
  if (!segment?.url) return null;
  return `${segment.type || 'media'}:${getStudioMediaIdentity(segment.url)}`;
}

function clearPreviewVisualCaches() {
  previewVisualReadyCache.clear();
}

function requiresPerElementAudioUnlock() {
  if (typeof navigator === 'undefined') return false;
  const userAgent = navigator.userAgent || '';
  return /iP(?:ad|hone|od)/.test(userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    || (/AppleWebKit/.test(userAgent) && /Safari/.test(userAgent)
      && !/Chrome|Chromium|Edg|OPR|Android/.test(userAgent));
}

function primeInactiveAudioElement(element) {
  if (!element) return;
  const owner = {};
  previewAudioPrimeOwners.set(element, owner);
  const previousTime = element.currentTime;
  const previousVolume = element.volume;
  const previousMuted = element.muted;

  const restore = () => {
    // A delayed unlock must not pause or rewind a scene that became active.
    if (previewAudioPrimeOwners.get(element) !== owner) return;
    previewAudioPrimeOwners.delete(element);
    element.pause();
    if (Number.isFinite(previousTime)) {
      try {
        element.currentTime = previousTime;
      } catch {
        // Ignore best-effort media priming restore failures.
      }
    }
    element.volume = previousVolume;
    element.muted = previousMuted;
  };

  element.muted = true;
  element.volume = 0;
  let playPromise = null;
  try {
    playPromise = element.play();
  } catch {
    restore();
    return;
  }
  if (playPromise?.then) {
    playPromise.then(restore).catch(restore);
  } else {
    restore();
  }
}

function markPreviewVisualReady(cacheKey) {
  if (!cacheKey) return;
  previewVisualReadyCache.add(cacheKey);
}

function preloadPreviewImage(url, cacheKey, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const image = new Image();
    let settled = false;
    let timeoutId = null;
    const finish = (ready = false) => {
      if (settled) return;
      settled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      image.onload = image.onerror = null;
      signal?.removeEventListener('abort', abort);
      if (!ready) image.removeAttribute('src');
      if (ready) markPreviewVisualReady(cacheKey);
      resolve(ready);
    };
    const abort = () => finish(false);
    signal?.addEventListener('abort', abort, { once: true });
    image.onload = () => {
      if (typeof image.decode === 'function') image.decode().then(() => finish(true)).catch(() => finish(false));
      else finish(true);
    };
    image.onerror = () => finish(false);
    timeoutId = window.setTimeout(() => finish(false), PREVIEW_MEDIA_PRELOAD_TIMEOUT_MS);
    image.src = url;
    if (image.complete && image.naturalWidth > 0) image.onload();
  });
}

function preloadPreviewVideo(url, cacheKey, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const video = document.createElement('video');
    let settled = false;
    let timeoutId = null;
    const finish = (ready = false) => {
      if (settled) return;
      settled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      video.removeEventListener('loadeddata', readyHandler);
      video.removeEventListener('canplay', readyHandler);
      video.removeEventListener('error', errorHandler);
      signal?.removeEventListener('abort', errorHandler);
      video.removeAttribute('src');
      try { video.load(); } catch { /* Detached browser element. */ }
      if (ready) markPreviewVisualReady(cacheKey);
      resolve(ready);
    };
    const readyHandler = () => finish(true);
    const errorHandler = () => finish(false);
    signal?.addEventListener('abort', errorHandler, { once: true });
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.addEventListener('loadeddata', readyHandler);
    video.addEventListener('canplay', readyHandler);
    video.addEventListener('error', errorHandler);
    timeoutId = window.setTimeout(errorHandler, PREVIEW_MEDIA_PRELOAD_TIMEOUT_MS);
    video.src = url;
    video.load();
  });
}

function preloadPreviewVisualSegment(segment, signal) {
  const cacheKey = getPreviewVisualCacheKey(segment);
  if (!cacheKey || previewVisualReadyCache.has(cacheKey)) return Promise.resolve();
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  return segment.type === 'video'
    ? preloadPreviewVideo(segment.url, cacheKey, signal)
    : preloadPreviewImage(segment.url, cacheKey, signal);
}

export default function ProgressIndicator(props) {
  useUiLanguage();
  const {
    isGenerationPending,
    isGenerationPaused = false,
    isGenerationWaitingForApproval,
    isProcessingNextStep,
    expressGenerationStatus,
    generationStatusDetails,
    videoLink,
    pendingPreviewVideoLink,
    errorMessage,
    rawSessionDetails,
    canProcessNextStep = false,
    canReviewStepImages = false,
    viewInStudio,
    getSessionImageLayers,
    onProcessNextStep,
    onSelectStepImage,
    onRegenerateStepImage,
    enableScrollableLayerTimeline: scrollLayerTimeline = false,
    focused = false,
  } = props;

  const timelineId = useId();
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const showTimeline = !focused || timelineExpanded;
  const enableScrollableLayerTimeline = scrollLayerTimeline && showTimeline;
  const [hasCalledGetSessionImageLayers, setHasCalledGetSessionImageLayers] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewAudioMuted, setPreviewAudioMuted] = useState(true);
  const [previewAudioVolume, setPreviewAudioVolume] = useState(1);
  const [previewAudioUnlocked, setPreviewAudioUnlocked] = useState(false);
  const [visualPreloadVersion, setVisualPreloadVersion] = useState(0);
  const [, setAudioReadyVersion] = useState(0);
  const [activeVideoReadyKey, setActiveVideoReadyKey] = useState(null);
  const [isMobilePreviewDevice, setIsMobilePreviewDevice] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(MOBILE_PREVIEW_MEDIA_QUERY).matches;
  });
  const audioRefs = useRef(new Map());
  const activeVideoRef = useRef(null);
  const timelineSegmentRefs = useRef(new Map());
  const previousSessionPreviewIdentityRef = useRef(null);
  const playbackStateRef = useRef(null);
  const pendingAudioPlayRef = useRef(new WeakSet());
  const failedAudioSourcesRef = useRef(new WeakMap());
  const { colorMode } = useColorMode();
  const { t } = useLocalization();

  const statusMap = useMemo(
    () => getStatusMap(expressGenerationStatus, generationStatusDetails),
    [expressGenerationStatus, generationStatusDetails],
  );
  const progressPercentage = useMemo(
    () => getProgressPercentage(statusMap, generationStatusDetails),
    [generationStatusDetails, statusMap],
  );
  const hasProgressStatus = useMemo(
    () => (
      Object.keys(statusMap || {}).length > 0 ||
      Array.isArray(generationStatusDetails?.session?.completedStages)
    ),
    [generationStatusDetails, statusMap],
  );
  const currentStep = useMemo(
    () => getCurrentStep(statusMap, t, generationStatusDetails),
    [generationStatusDetails, statusMap, t],
  );
  const currentStageKey = useMemo(
    () => getCurrentStageKey(statusMap, generationStatusDetails),
    [generationStatusDetails, statusMap],
  );
  const sessionPreview = generationStatusDetails?.session || null;
  const previewStageLabel = getStageLabel(sessionPreview?.previewStage, t) || currentStep;
  const showProgress = (isGenerationPending || isGenerationWaitingForApproval || isGenerationPaused) && hasProgressStatus;
  const sessionPreviewIdentity = normalizeLayerIdentifier(
    sessionPreview?.id ||
    sessionPreview?._id?.$oid || sessionPreview?._id ||
    sessionPreview?.requestId ||
    generationStatusDetails?.session_id ||
    generationStatusDetails?.request_id ||
    rawSessionDetails?._id?.$oid || rawSessionDetails?._id || rawSessionDetails?.id
  );
  const rawSessionIdentity = normalizeLayerIdentifier(
    rawSessionDetails?._id?.$oid || rawSessionDetails?._id || rawSessionDetails?.id
  );
  const matchingRawSessionDetails = rawSessionIdentity && sessionPreviewIdentity
    && rawSessionIdentity !== sessionPreviewIdentity ? null : rawSessionDetails;
  const shouldLimitMobileVideoPreload =
    isMobilePreviewDevice &&
    isGenerationPending &&
    !videoLink &&
    MOBILE_SINGLE_VIDEO_LOAD_STAGES.has(currentStageKey);
  const incomingVisualSegments = useMemo(
    () => buildVisualSegments(sessionPreview, matchingRawSessionDetails),
    [matchingRawSessionDetails, sessionPreview],
  );
  const { segments: visualSegments, refreshSource: refreshVisualSource } =
    useStablePreviewMedia(incomingVisualSegments, sessionPreviewIdentity);
  const incomingAudioSegments = useMemo(() => buildAudioSegments(sessionPreview), [sessionPreview]);
  const { segments: audioSegments, refreshSource: refreshAudioSource } =
    useStablePreviewMedia(incomingAudioSegments, sessionPreviewIdentity);
  const timelineDuration = useMemo(
    () => resolveTimelineDuration(sessionPreview, visualSegments, audioSegments),
    [audioSegments, sessionPreview, visualSegments],
  );
  const hasTimelinePreview = visualSegments.length > 0 || audioSegments.length > 0;
  // The previous render is a fallback while the destination is being prepared.
  // Prefer its live layers as soon as polling makes them available.
  const pendingPreviewActualLink = hasTimelinePreview ? null : normalizeAssetUrl(pendingPreviewVideoLink);
  const hasPreviewAudio = audioSegments.length > 0;
  const isPreviewAudioEffectivelyMuted =
    previewAudioMuted || !previewAudioUnlocked || previewAudioVolume <= 0;
  const activeVisualSegment = useMemo(
    () => findActiveVisualSegment(visualSegments, previewTime),
    [previewTime, visualSegments],
  );
  const activeAudioSegment = useMemo(
    () => audioSegments.find((segment) => isSegmentActiveAtTime(segment, previewTime)) || null,
    [audioSegments, previewTime],
  );
  const visualTimelineStripStyle = useMemo(
    () => (enableScrollableLayerTimeline
      ? getTimelineStripStyle(visualSegments, timelineDuration)
      : undefined),
    [enableScrollableLayerTimeline, timelineDuration, visualSegments],
  );
  const audioTimelineStripStyle = useMemo(
    () => (enableScrollableLayerTimeline
      ? getTimelineStripStyle(audioSegments, timelineDuration)
      : undefined),
    [audioSegments, enableScrollableLayerTimeline, timelineDuration],
  );
  const visualSegmentsToPreload = selectPreviewPreloadSegments(visualSegments, activeVisualSegment?.key, {
    hidden: Boolean(videoLink || pendingPreviewActualLink),
    limitVideo: shouldLimitMobileVideoPreload,
  });
  const preloadSignature = visualSegmentsToPreload.map((segment) => `${segment.type}:${segment.url}`).join('|');
  const activeVisualCacheKey = getPreviewVisualCacheKey(activeVisualSegment);
  const activeVisualSourceUrl = activeVisualSegment?.url || '';
  const activeVisualRenderKey = activeVisualSegment
    ? `${activeVisualSegment.key}-${activeVisualSegment.stage}-${activeVisualSourceUrl || activeVisualSegment.url}`
    : null;
  const isVisualSegmentPreloaded = useCallback((segment) => {
    // visualPreloadVersion intentionally forces recalculation after async preloads settle.
    const cacheKey = getPreviewVisualCacheKey(segment);
    return !cacheKey || previewVisualReadyCache.has(cacheKey);
  }, [visualPreloadVersion]);
  const isActiveVisualPreloaded = isVisualSegmentPreloaded(activeVisualSegment);
  const isActiveVideoElementReady = activeVisualSegment?.type !== 'video'
    || (activeVideoReadyKey === activeVisualRenderKey
      && (activeVideoRef.current?.error
        || (!activeVideoRef.current?.seeking
          && (activeVideoRef.current?.readyState ?? 0) >= PREVIEW_VIDEO_PLAYBACK_READY_STATE)));
  const isActiveVisualReady = !activeVisualSegment
    || (isActiveVisualPreloaded && isActiveVideoElementReady);
  // Buffer active tracks and the next two start positions, including overlaps.
  const upcomingAudioStarts = [...new Set(audioSegments
    .filter((segment) => segment.startTime > previewTime)
    .map((segment) => segment.startTime))].slice(0, 2);
  const audioKeysToPreload = new Set(audioSegments
    .filter((segment) => isSegmentActiveAtTime(segment, previewTime)
      || upcomingAudioStarts.includes(segment.startTime))
    .map((segment) => segment.key));
  // Read the mounted elements on media events as well as timeline changes.
  const isActiveAudioReady = isPreviewAudioEffectivelyMuted
    || audioSegments.every((segment) => {
      if (!isSegmentActiveAtTime(segment, previewTime) || segment.volume <= 0) return true;
      const element = audioRefs.current.get(segment.key);
      if (element?.error || failedAudioSourcesRef.current.get(element) === segment.url) return true;
      return Boolean(element && !element.seeking && element.readyState >= PREVIEW_AUDIO_READY_STATE);
    });
  const isPreviewMediaReady = isActiveVisualReady && isActiveAudioReady;
  playbackStateRef.current = {
    canAdvance: isPreviewMediaReady,
    timelineDuration,
    visualSegments,
    audioSegments,
  };
  const previewAspectRatio = normalizePreviewAspectRatio(sessionPreview || rawSessionDetails);
  const isPortraitPreview = previewAspectRatio === '9:16';
  const previewFrameStyle = getVidgeniePreviewFrameStyle(previewAspectRatio);
  const previewPlaybackButtonLabel = isPreviewPlaying ? uiText("Pause preview") : uiText("Play preview");

  useEffect(() => {
    if (!sessionPreviewIdentity) return;
    if (previousSessionPreviewIdentityRef.current === sessionPreviewIdentity) return;
    previousSessionPreviewIdentityRef.current = sessionPreviewIdentity;
    clearPreviewVisualCaches();
    setTimelineExpanded(false);
    setPreviewTime(0);
    setActiveVideoReadyKey(null);
    setVisualPreloadVersion((version) => version + 1);
  }, [sessionPreviewIdentity]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const mediaQuery = window.matchMedia(MOBILE_PREVIEW_MEDIA_QUERY);
    const handleMediaQueryChange = () => {
      setIsMobilePreviewDevice(mediaQuery.matches);
    };
    handleMediaQueryChange();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMediaQueryChange);
      return () => mediaQuery.removeEventListener('change', handleMediaQueryChange);
    }

    mediaQuery.addListener(handleMediaQueryChange);
    return () => mediaQuery.removeListener(handleMediaQueryChange);
  }, []);

  const syncActiveAudioElements = useCallback((time, shouldPlay, options = {}) => {
    const activeAudioKeys = new Set();
    const isAudioUnlocked = previewAudioUnlocked || Boolean(options.forceAudioUnlocked);
    const isAudioMuted = Object.prototype.hasOwnProperty.call(options, 'forceAudioMuted')
      ? Boolean(options.forceAudioMuted)
      : previewAudioMuted;

    audioSegments.forEach((segment) => {
      const element = audioRefs.current.get(segment.key);
      if (!element) return;
      const isActive = isSegmentActiveAtTime(segment, time);
      if (!isActive || videoLink) {
        element.pause();
        return;
      }

      previewAudioPrimeOwners.delete(element);
      const localTime = Math.max(0, time - segment.startTime + segment.sourceTrimStartTime);
      if (Number.isFinite(element.duration) && localTime >= element.duration) {
        element.pause();
        activeAudioKeys.add(segment.key);
        return;
      }
      if (
        (shouldPlay || !isPreviewPlaying) &&
        element.readyState >= PREVIEW_VIDEO_METADATA_READY_STATE &&
        !element.seeking &&
        Math.abs(element.currentTime - localTime) > PREVIEW_AUDIO_SEEK_TOLERANCE_SECONDS
      ) {
        element.currentTime = localTime;
      }
      element.muted = isAudioMuted || !isAudioUnlocked;
      element.volume = resolveAudioVolume(
        segment,
        audioSegments,
        time,
        previewAudioVolume,
        isAudioMuted,
      );
      activeAudioKeys.add(segment.key);

      if (shouldPlay && element.paused && !pendingAudioPlayRef.current.has(element)
        && !element.error && failedAudioSourcesRef.current.get(element) !== segment.url) {
        pendingAudioPlayRef.current.add(element);
        Promise.resolve(element.play()).catch((error) => {
          if (error?.name === 'NotSupportedError') {
            failedAudioSourcesRef.current.set(element, segment.url);
            setAudioReadyVersion((version) => version + 1);
          }
        }).finally(() => pendingAudioPlayRef.current.delete(element));
      } else if (!shouldPlay) {
        element.pause();
      }
    });

    if (shouldPlay && options.primeInactive) {
      // Safari grants playback per element. Unlock later scenes in this gesture
      // too; other browsers only need the nearby preload window.
      const primeAllAudio = requiresPerElementAudioUnlock();
      audioRefs.current.forEach((element, key) => {
        if (!activeAudioKeys.has(key) && (primeAllAudio || audioKeysToPreload.has(key))) {
          primeInactiveAudioElement(element);
        }
      });
    }
  }, [audioKeysToPreload, audioSegments, isPreviewPlaying, previewAudioMuted, previewAudioUnlocked, previewAudioVolume, videoLink]);

  const syncActiveVideoElement = useCallback((time, shouldPlay) => {
    const element = activeVideoRef.current;
    if (!element || activeVisualSegment?.type !== 'video') return;
    const localTime = Math.max(0, time - activeVisualSegment.startTime);
    if (!isSegmentActiveAtTime(activeVisualSegment, time)
      || (Number.isFinite(element.duration) && localTime >= element.duration)) {
      element.pause();
      return;
    }
    if (
      (element.readyState ?? 0) >= PREVIEW_VIDEO_METADATA_READY_STATE &&
      !element.seeking &&
      (shouldPlay || !isPreviewPlaying) &&
      Math.abs(element.currentTime - localTime) > PREVIEW_VIDEO_SEEK_TOLERANCE_SECONDS
    ) {
      element.currentTime = localTime;
    }
    if (shouldPlay && !videoLink && element.paused) {
      element.play().catch(() => undefined);
    } else if (!shouldPlay || videoLink) {
      element.pause();
    }
  }, [activeVisualSegment, isPreviewPlaying, videoLink]);

  const handlePreviewPlaybackToggle = useCallback(() => {
    const shouldPlay = !isPreviewPlaying;
    if (shouldPlay) {
      setPreviewAudioUnlocked(true);
    }
    syncActiveVideoElement(previewTime, shouldPlay);
    syncActiveAudioElements(previewTime, shouldPlay, {
      forceAudioUnlocked: shouldPlay,
      primeInactive: shouldPlay,
    });
    setIsPreviewPlaying(shouldPlay);
  }, [isPreviewPlaying,
    previewTime,
    syncActiveAudioElements,
    syncActiveVideoElement,
  ]);

  const handlePreviewAudioMuteToggle = useCallback(() => {
    setPreviewAudioUnlocked(true);
    if (isPreviewAudioEffectivelyMuted && previewAudioVolume <= 0) {
      setPreviewAudioVolume(1);
    }
    const shouldMute = !isPreviewAudioEffectivelyMuted;
    setPreviewAudioMuted(shouldMute);
    syncActiveAudioElements(previewTime, isPreviewPlaying && !videoLink && isActiveVisualReady, {
      forceAudioMuted: shouldMute,
      forceAudioUnlocked: true,
      primeInactive: isPreviewPlaying && !shouldMute,
    });
  }, [isActiveVisualReady,
    isPreviewPlaying,
    isPreviewAudioEffectivelyMuted,
    previewAudioVolume,
    previewTime,
    syncActiveAudioElements,
    videoLink,
  ]);

  const handlePreviewAudioVolumeChange = useCallback((event) => {
    const nextVolume = clampAudioValue(event.target.value);
    setPreviewAudioUnlocked(true);
    setPreviewAudioVolume(nextVolume);
    setPreviewAudioMuted(nextVolume <= 0);
  }, []);

  useEffect(() => {
    if (
      statusMap?.image_generation === 'COMPLETED' &&
      !hasCalledGetSessionImageLayers
    ) {
      // getSessionImageLayers?.();
      setHasCalledGetSessionImageLayers(true);
    }
  }, [
    statusMap?.image_generation,
    hasCalledGetSessionImageLayers,
    getSessionImageLayers,
  ]);

  useEffect(() => {
    if (!timelineDuration || previewTime <= timelineDuration) return;
    setPreviewTime(0);
  }, [previewTime, timelineDuration]);

  useEffect(() => {
    if (!visualSegmentsToPreload.length) return undefined;
    const controller = new AbortController();
    visualSegmentsToPreload.forEach((segment) => {
      preloadPreviewVisualSegment(segment, controller.signal).then(() => {
        if (!controller.signal.aborted) setVisualPreloadVersion((version) => version + 1);
      });
    });
    return () => controller.abort();
    // Polling can recreate the segments without changing any media.
  }, [preloadSignature, sessionPreviewIdentity]);

  useEffect(() => {
    if (activeVisualSegment?.type !== 'video') {
      setActiveVideoReadyKey(null);
      return;
    }
    const element = activeVideoRef.current;
    setActiveVideoReadyKey(
      (element?.readyState ?? 0) >= PREVIEW_VIDEO_FRAME_READY_STATE
        ? activeVisualRenderKey
        : null
    );
  }, [activeVisualRenderKey, activeVisualSegment?.type]);

  useEffect(() => {
    if (!hasTimelinePreview || !isPreviewPlaying || videoLink || pendingPreviewActualLink) return undefined;
    let lastTick = performance.now();
    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.max(0, (now - lastTick) / 1000);
      lastTick = now;
      const state = playbackStateRef.current;
      if (!state?.canAdvance || !state.timelineDuration) return;
      setPreviewTime((current) => {
        let next = current + elapsed;
        // Enter the next scene before waiting for it, so the previous media
        // stop at their boundary instead of looping behind a frozen playhead.
        for (const segment of [...state.visualSegments, ...state.audioSegments]) {
          for (const boundary of [segment.startTime, segment.endTime]) {
            if (boundary > current && boundary < next) next = boundary;
          }
        }
        return next >= state.timelineDuration ? 0 : next;
      });
    }, PREVIEW_CLOCK_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
    // Polls, ready events and buffering update the snapshot without resetting time.
  }, [hasTimelinePreview, isPreviewPlaying, pendingPreviewActualLink, videoLink]);

  useEffect(() => {
    const canPlayPreviewMedia = isPreviewPlaying && !videoLink && !pendingPreviewActualLink && isPreviewMediaReady;
    syncActiveAudioElements(previewTime, canPlayPreviewMedia);
  }, [isPreviewMediaReady, isPreviewPlaying, pendingPreviewActualLink, previewTime, syncActiveAudioElements, videoLink]);

  useEffect(() => {
    syncActiveVideoElement(previewTime, isPreviewPlaying && !videoLink && !pendingPreviewActualLink && isPreviewMediaReady);
  }, [isPreviewMediaReady, isPreviewPlaying, pendingPreviewActualLink, previewTime, syncActiveVideoElement, videoLink]);

  const handleAudioReadyChange = useCallback(() => {
    setAudioReadyVersion((version) => version + 1);
  }, []);

  const handleAudioError = useCallback((segment) => {
    refreshAudioSource(segment.key);
    setAudioReadyVersion((version) => version + 1);
  }, [refreshAudioSource]);

  const handleActiveVideoReady = useCallback((event) => {
    const element = event.currentTarget;
    markPreviewVisualReady(activeVisualCacheKey);
    setVisualPreloadVersion((version) => version + 1);
    if (!element || activeVisualSegment?.type !== 'video') {
      setActiveVideoReadyKey(activeVisualRenderKey);
      return;
    }
    const localTime = Math.max(0, previewTime - activeVisualSegment.startTime);
    if (
      (element.readyState ?? 0) >= PREVIEW_VIDEO_METADATA_READY_STATE &&
      Math.abs(element.currentTime - localTime) > PREVIEW_VIDEO_SEEK_TOLERANCE_SECONDS
    ) {
      element.currentTime = localTime;
      if (element.seeking) return;
    }
    setActiveVideoReadyKey(activeVisualRenderKey);
  }, [activeVisualCacheKey, activeVisualRenderKey, activeVisualSegment, previewTime]);

  const handleActiveVideoWaiting = useCallback((event) => {
    if (!event.currentTarget?.seeking
      && (event.currentTarget?.readyState ?? 0) >= PREVIEW_VIDEO_PLAYBACK_READY_STATE) {
      return;
    }
    setActiveVideoReadyKey(null);
  }, []);

  const handleActiveImageReady = useCallback(() => {
    markPreviewVisualReady(activeVisualCacheKey);
    setVisualPreloadVersion((version) => version + 1);
  }, [activeVisualCacheKey]);

  const handleActiveVisualError = useCallback(() => {
    if (activeVisualSegment && refreshVisualSource(activeVisualSegment.key)) return;
    // A failed asset must not strand the preview or replay the preceding scene.
    markPreviewVisualReady(activeVisualCacheKey);
    setActiveVideoReadyKey(activeVisualRenderKey);
    setVisualPreloadVersion((version) => version + 1);
  }, [activeVisualCacheKey, activeVisualRenderKey, activeVisualSegment, refreshVisualSource]);

  const registerAudioRef = useCallback((key, element) => {
    if (element) {
      audioRefs.current.set(key, element);
    } else {
      audioRefs.current.delete(key);
    }
  }, []);

  const registerTimelineSegmentRef = useCallback((trackKey, segmentKey, element) => {
    const refKey = `${trackKey}:${segmentKey}`;
    if (element) {
      timelineSegmentRefs.current.set(refKey, element);
    } else {
      timelineSegmentRefs.current.delete(refKey);
    }
  }, []);

  const scrollTimelineSegmentIntoView = useCallback((trackKey, segmentKey) => {
    if (!segmentKey || typeof window === 'undefined') return;
    const element = timelineSegmentRefs.current.get(`${trackKey}:${segmentKey}`);
    element?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, []);

  useEffect(() => {
    if (!enableScrollableLayerTimeline) return;
    scrollTimelineSegmentIntoView('visual', activeVisualSegment?.key);
  }, [activeVisualSegment?.key, enableScrollableLayerTimeline, scrollTimelineSegmentIntoView]);

  useEffect(() => {
    if (!enableScrollableLayerTimeline) return;
    scrollTimelineSegmentIntoView('audio', activeAudioSegment?.key);
  }, [activeAudioSegment?.key, enableScrollableLayerTimeline, scrollTimelineSegmentIntoView]);



  const videoActualLink = normalizeAssetUrl(videoLink);

  const panelShell =
    focused
      ? 'text-fg border border-line bg-surface shadow-sm'
      : `text-fg border ${colorMode === 'dark' ? 'bg-[#181b24] border-[#3a4050] shadow-[0_10px_28px_rgba(0,0,0,0.35)]' : 'bg-white/95 border-[#d7deef] shadow-sm'}`;
  const progressTrack = colorMode === 'dark' ? 'bg-[#3a4050]' : 'bg-slate-200';
  const mutedText = "text-fg-muted";
  const timelineTrack = colorMode === 'dark' ? 'bg-[#151720]' : 'bg-slate-100';
  const errorPanel =
    colorMode === 'dark'
      ? "bg-rose-900/50 text-rose-100 border border-rose-700/60"
      : "bg-red-50 text-red-700 border border-red-200";
  const waitingPanel =
    colorMode === 'dark'
      ? 'border-amber-300/20 bg-amber-300/10 text-amber-100'
      : 'border-amber-200 bg-amber-50 text-amber-900';

  return (
    <div className={`app-panel vidgenie-progress-panel ${panelShell} rounded-xl p-3 pt-3 transition-shadow duration-200 sm:rounded-2xl sm:p-4`}>
      {errorMessage && (
        <div role="alert" data-help-credit-blocked={isWalletShortfall(errorMessage) || undefined} className={`${errorPanel} p-3 rounded-xl mb-3`}>
          {errorMessage.error}
          <div>
            <button
              type="button"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
              onClick={viewInStudio}
            >
              {t("common.viewInStudio")}
            </button>
          </div>
        </div>
      )}

      {showProgress ? (
        <div className="clear-both mt-4 flex flex-col gap-2 text-left sm:flex-row sm:items-center">
          <div role="progressbar" aria-label={uiText('Render status')} aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(progressPercentage)} aria-valuetext={`${Math.round(progressPercentage)}% ${currentStep || uiText("Preparing generation")}`}
            className={`w-full ${progressTrack} rounded-full overflow-hidden h-3`}>
            <div
              className={`h-full transition-all duration-300 ${isGenerationPaused ? 'bg-amber-500' : 'bg-blue-500'}`}
              style={{ width: `${progressPercentage}%` }}
            />
          </div>
          <div className="min-w-0 break-words text-sm sm:whitespace-nowrap">
            {Math.round(progressPercentage)}% - {isGenerationPaused ? uiText("Paused - {value0}", { value0: currentStep || uiText("Preparing generation") }) : (currentStep || uiText("Preparing generation"))}
          </div>
        </div>
      ) : expressGenerationStatus === null && !videoLink && !hasTimelinePreview && !pendingPreviewActualLink ? (
        <SkeletonStatus label={uiText("Preparing generation")} className="py-4">
          <SkeletonBlock className="h-3 w-full rounded-full" />
          <SkeletonBlock className="mt-3 h-4 w-44 max-w-full" />
        </SkeletonStatus>
      ) : null}

      {focused && !hasTimelinePreview && !videoActualLink && !pendingPreviewActualLink && !errorMessage?.error && (
        <div className={`vidgenie-preview-frame ${isPortraitPreview ? 'vidgenie-preview-frame-portrait' : 'vidgenie-preview-frame-landscape'} mx-auto mt-5 flex items-center justify-center rounded-xl ${timelineTrack}`} style={previewFrameStyle}>
          <div className="flex items-center gap-2 text-sm text-fg-muted"><FaSpinner aria-hidden="true" className="animate-spin" />{uiText('Preparing generation')}</div>
        </div>
      )}

      {isGenerationWaitingForApproval && canProcessNextStep && onProcessNextStep && (
        <div className={`mt-4 rounded-xl border p-3 ${waitingPanel}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold">{uiText("Images are ready for review")}</div>
              <p className="mt-1 text-xs opacity-80">{uiText("Continue when the preview is ready to move into image-to-video generation.")}</p>
            </div>
            <button
              type="button"
              onClick={onProcessNextStep}
              disabled={isProcessingNextStep}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isProcessingNextStep ? <FaSpinner className="animate-spin" /> : <FaStepForward />}
              {isProcessingNextStep ? uiText("Continuing...") : uiText("Generate video")}
            </button>
          </div>
        </div>
      )}

      {isGenerationWaitingForApproval && canReviewStepImages && (
        <StepImageReviewPanel
          sessionPreview={sessionPreview}
          colorMode={colorMode}
          onSelectImage={onSelectStepImage}
          onRegenerateImage={onRegenerateStepImage}
        />
      )}

      {pendingPreviewActualLink && isGenerationPending && !videoLink && (
        <div className="vidgenie-preview-section mt-5">
          <div className="vidgenie-preview-header mb-3 text-left">
            <div className="text-sm font-semibold">{uiText("Current render preview")}</div>
            <div className={`mt-0.5 break-words text-xs ${mutedText}`}>{uiText("Showing the previous render while your updated preview is being prepared.")}</div>
          </div>
          <div
            className={`vidgenie-preview-frame ${isPortraitPreview ? 'vidgenie-preview-frame-portrait' : 'vidgenie-preview-frame-landscape'} mx-auto overflow-hidden rounded-xl ${timelineTrack} ring-1 ${colorMode === 'dark' ? 'ring-white/10' : 'ring-slate-200'}`}
            style={previewFrameStyle}
          >
            <video
              key={pendingPreviewActualLink}
              controls
              playsInline
              preload="metadata"
              src={pendingPreviewActualLink}
              className="h-full w-full object-contain"
            >
              {t("progress.videoUnsupported")}
            </video>
          </div>
        </div>
      )}

      {hasTimelinePreview && !videoLink && !pendingPreviewActualLink && (
        <div className="vidgenie-preview-section mt-5">
          <div className="vidgenie-preview-header mb-3 flex flex-wrap items-center justify-between gap-2 text-left">
            <div className="min-w-0">
              <div className="text-sm font-semibold">{focused ? uiText('Live preview') : uiText("Timeline preview")}</div>
              {previewStageLabel && (!focused || !showProgress || previewStageLabel !== currentStep) && (
                <div className={`mt-0.5 break-words text-xs ${mutedText}`}>{previewStageLabel}</div>
              )}
            </div>
            <div className={`text-xs tabular-nums ${mutedText}`}>
              {formatTime(previewTime)} / {formatTime(timelineDuration)}
            </div>
          </div>

          <div
            className={`vidgenie-preview-frame ${isPortraitPreview ? 'vidgenie-preview-frame-portrait' : 'vidgenie-preview-frame-landscape'} mx-auto flex items-center justify-center overflow-hidden rounded-xl ${timelineTrack} ring-1 ${colorMode === 'dark' ? 'ring-white/10' : 'ring-slate-200'}`}
            style={previewFrameStyle}
          >
            {activeVisualSegment?.url ? (
              activeVisualSegment.type === 'video' ? (
                <div className="relative h-full w-full">
                  <video
                    key={activeVisualRenderKey}
                    ref={activeVideoRef}
                    src={activeVisualSourceUrl}
                    muted
                    playsInline
                    preload="auto"
                    onLoadedData={handleActiveVideoReady}
                    onCanPlay={handleActiveVideoReady}
                    onSeeked={handleActiveVideoReady}
                    onSeeking={handleActiveVideoWaiting}
                    onError={handleActiveVisualError}
                    onWaiting={handleActiveVideoWaiting}
                    onStalled={handleActiveVideoWaiting}
                    className={`h-full w-full object-contain transition-opacity duration-150 ${isActiveVisualReady ? 'opacity-100' : 'opacity-0'}`}
                  />
                  {!isActiveVisualReady && (
                    <div className={`absolute inset-0 flex items-center justify-center gap-2 text-sm ${mutedText}`}>
                      <FaSpinner className="animate-spin" />{uiText("Loading preview media")}</div>
                  )}
                </div>
              ) : (
                <div className="relative h-full w-full">
                  <img
                    key={activeVisualRenderKey}
                    src={activeVisualSourceUrl}
                    alt={activeVisualSegment.title || uiText("Generated preview")}
                    onLoad={handleActiveImageReady}
                    onError={handleActiveVisualError}
                    className={`h-full w-full object-contain ${isActiveVisualReady ? 'opacity-100' : 'opacity-0'}`}
                  />
                  {!isActiveVisualReady && (
                    <div className={`absolute inset-0 flex items-center justify-center gap-2 text-sm ${mutedText}`}>
                      <FaSpinner className="animate-spin" />{uiText("Loading preview media")}</div>
                  )}
                </div>
              )
            ) : (
              <div className={`flex h-full w-full items-center justify-center text-sm ${mutedText}`}>{uiText("Waiting for preview assets")}</div>
            )}
          </div>

          <div className="vidgenie-preview-controls mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-help-playing={isPreviewPlaying || undefined}
              onClick={handlePreviewPlaybackToggle}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition ${
                colorMode === 'dark'
                  ? 'bg-white/10 text-white hover:bg-white/15'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
              aria-label={previewPlaybackButtonLabel}
              title={previewPlaybackButtonLabel}
            >
              {isPreviewPlaying ? <FaPause /> : <FaPlay />}
            </button>
            <input
              type="range"
              min="0"
              max={Math.max(0.1, timelineDuration)}
              step="0.1"
              value={Math.min(previewTime, Math.max(0.1, timelineDuration))}
              onChange={(event) => setPreviewTime(Number(event.target.value))}
              className="min-w-[160px] flex-1"
              aria-label={uiText("Preview timeline")}
            />
            {hasPreviewAudio && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreviewAudioMuteToggle}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition ${
                    colorMode === 'dark'
                      ? 'bg-white/10 text-white hover:bg-white/15'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                  aria-label={
                    isPreviewAudioEffectivelyMuted
                      ? uiText("Unmute preview audio")
                      : uiText("Mute preview audio")
                  }
                  title={
                    isPreviewAudioEffectivelyMuted
                      ? uiText("Unmute preview audio")
                      : uiText("Mute preview audio")
                  }
                >
                  {isPreviewAudioEffectivelyMuted ? <FaVolumeMute /> : <FaVolumeUp />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={isPreviewAudioEffectivelyMuted ? 0 : previewAudioVolume}
                  onChange={handlePreviewAudioVolumeChange}
                  className="w-24 sm:w-28"
                  aria-label={uiText("Preview audio volume")}
                />
                <span className={`w-9 text-right text-caption tabular-nums ${mutedText}`}>
                  {Math.round((isPreviewAudioEffectivelyMuted ? 0 : previewAudioVolume) * 100)}%
                </span>
              </div>
            )}
          </div>

          {focused && (
            <button type="button" aria-expanded={timelineExpanded} aria-controls={showTimeline ? timelineId : undefined}
              onClick={() => setTimelineExpanded(expanded => !expanded)}
              className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-xs font-medium text-fg-secondary hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
              {uiText('Timeline')}
              <FaChevronDown aria-hidden="true" className={`size-3 ${timelineExpanded ? 'rotate-180' : ''}`} />
            </button>
          )}
          {showTimeline && <div id={timelineId} className="vidgenie-timeline-group mt-3 space-y-2">
            {visualSegments.length > 0 && (
              <div>
                <div className={`mb-1 text-caption font-semibold uppercase tracking-wide ${mutedText}`}>{uiText("Visuals")}</div>
                <div className="vidgenie-timeline-scroller overflow-x-auto pb-1">
                  <div
                    className={`vidgenie-timeline-strip relative h-9 w-full overflow-hidden rounded-lg ${timelineTrack}`}
                    style={visualTimelineStripStyle}
                  >
                    {visualSegments.map((segment) => {
                      const isActive = enableScrollableLayerTimeline && activeVisualSegment?.key === segment.key;
                      return (
                        <div
                          key={segment.key}
                          ref={enableScrollableLayerTimeline
                            ? (element) => registerTimelineSegmentRef('visual', segment.key, element)
                            : null}
                          className={`absolute top-1 h-7 rounded-md px-2 text-caption font-semibold leading-7 text-white transition-shadow ${
                            isActive
                              ? 'bg-indigo-400 ring-2 ring-white/80 shadow-sm'
                              : 'bg-indigo-500/80'
                          }`}
                          style={getTimelineSegmentStyle(segment, timelineDuration, enableScrollableLayerTimeline)}
                          title={segment.title}
                        >
                          <span className="block truncate">{segment.type === 'video' ? uiText("Video") : uiText("Image")}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
            {audioSegments.length > 0 && (
              <div>
                <div className={`mb-1 text-caption font-semibold uppercase tracking-wide ${mutedText}`}>{uiText("Audio")}</div>
                <div className="vidgenie-timeline-scroller overflow-x-auto pb-1">
                  <div
                    className={`vidgenie-timeline-strip relative h-9 w-full overflow-hidden rounded-lg ${timelineTrack}`}
                    style={audioTimelineStripStyle}
                  >
                    {audioSegments.map((segment) => {
                      const isActive = enableScrollableLayerTimeline && activeAudioSegment?.key === segment.key;
                      return (
                        <div
                          key={segment.key}
                          ref={enableScrollableLayerTimeline
                            ? (element) => registerTimelineSegmentRef('audio', segment.key, element)
                            : null}
                          className={`absolute top-1 h-7 rounded-md px-2 text-caption font-semibold leading-7 text-white transition-shadow ${
                            isSpeechAudio(segment) ? 'bg-emerald-500/80' : 'bg-cyan-500/80'
                          } ${
                            isActive ? 'ring-2 ring-white/80 shadow-sm' : ''
                          }`}
                          style={getTimelineSegmentStyle(segment, timelineDuration, enableScrollableLayerTimeline)}
                          title={segment.title}
                        >
                          <span className="block truncate">{isSpeechAudio(segment) ? uiText("Speech") : uiText("Audio")}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>}

          <div className="hidden">
            {audioSegments.map((segment) => (
              <audio
                key={segment.key}
                ref={(element) => registerAudioRef(segment.key, element)}
                src={segment.url}
                preload={audioKeysToPreload.has(segment.key) ? 'auto' : 'none'}
                muted={previewAudioMuted || !previewAudioUnlocked}
                onLoadedData={handleAudioReadyChange}
                onCanPlay={handleAudioReadyChange}
                onSeeked={handleAudioReadyChange}
                onSeeking={handleAudioReadyChange}
                onWaiting={handleAudioReadyChange}
                onStalled={handleAudioReadyChange}
                onError={() => handleAudioError(segment)}
              />
            ))}
          </div>
        </div>
      )}

      {videoActualLink && !isGenerationPending && (
        <div className="vidgenie-preview-section mt-5 clear-both">
          <div
            className={`vidgenie-preview-frame ${isPortraitPreview ? 'vidgenie-preview-frame-portrait' : 'vidgenie-preview-frame-landscape'} mx-auto overflow-hidden rounded-xl ${timelineTrack} ring-1 ${colorMode === 'dark' ? 'ring-white/10' : 'ring-slate-200'}`}
            style={previewFrameStyle}
          >
            <video
              key={videoActualLink}
              controls
              playsInline
              preload="metadata"
              src={videoActualLink}
              className="h-full w-full object-contain"
            >
              {t("progress.videoUnsupported")}
            </video>
          </div>
        </div>
      )}
    </div>
  );
}
