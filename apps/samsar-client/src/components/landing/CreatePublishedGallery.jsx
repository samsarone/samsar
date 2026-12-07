import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { MdClose, MdPlayArrow, MdVideocam } from 'react-icons/md';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { IS_STANDALONE_DEPLOYMENT } from '../../utils/environment.jsx';
import { translateText as uiText } from '../../utils/localization.js';
import { IMAGE_GENERAITON_MODEL_TYPES, VIDEO_GENERATION_MODEL_TYPES, INFERENCE_MODEL_TYPES } from '../../constants/Types.ts';
import { SUPPORTED_LANGUAGES } from '../../constants/supportedLanguages.js';
import CreatePublishedGallerySkeleton from './CreatePublishedGallerySkeleton.jsx';
import PublicationMosaic, { usePublicationLayout } from './PublicationMosaic.jsx';
import PublicationDetailsTooltip from './PublicationDetailsTooltip.jsx';

const API_SERVER = (import.meta.env.VITE_PROCESSOR_API || 'http://localhost:3002').replace(/\/$/, '');
const PAGE_SIZE = 32;
const FEED_TIMEOUT_MS = 12000;
const text = (value) => typeof value === 'string' ? value.trim() : '';

export function resolvePublishedMediaUrl(value, apiBase = API_SERVER, origin = globalThis.location?.origin) {
  const candidate = text(value);
  if (!candidate) return '';
  try {
    let url;
    try {
      // Public CDN URLs do not depend on whether the API uses an absolute or
      // same-origin base (production uses /api).
      url = new URL(candidate);
    } catch {
      const locationOrigin = origin && origin !== 'null' ? origin : 'http://localhost:3002';
      url = new URL(candidate, new URL(apiBase, locationOrigin));
    }
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

const ratioAliases = { portrait: '9:16', vertical: '9:16', landscape: '16:9', horizontal: '16:9', wide: '16:9', square: '1:1' };

function aspectRatio(value) {
  const raw = typeof value === 'number' ? String(value) : text(value).toLowerCase();
  const normalized = Object.hasOwn(ratioAliases, raw) ? ratioAliases[raw] : raw;
  if (!normalized) return null;
  const parts = normalized.split(/\s*[:x/×]\s*/).map(Number);
  const ratio = parts.length === 2 ? parts[0] / parts[1] : Number(normalized);
  if (!parts.every((part) => Number.isFinite(part) && part > 0) || !(ratio >= 0.1 && ratio <= 10)) return null;
  if (parts.length === 2) return { ratio, label: parts.join(':') };
  const standard = [[16, 9], [9, 16], [1, 1], [4, 3], [3, 4], [4, 5]].find(([w, h]) => Math.abs(w / h - ratio) < 0.0001);
  return { ratio, label: standard?.join(':') ?? `${ratio}:1` };
}

function ratioFromDimensions(width, height) {
  const w = Number(width), h = Number(height);
  if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0)) return null;
  let a = w, b = h;
  while (b) [a, b] = [b, a % b];
  return aspectRatio(`${w / a}:${h / a}`);
}

function normalizePublication(item) {
  const id = text(item?.id) || text(item?._id);
  const videoUrl = resolvePublishedMediaUrl(item?.videoUrl || item?.video_url);
  if (!id || !videoUrl || item?.isHidden || item?.isDeleted) return null;
  const shape = aspectRatio(item.aspectRatio) ?? aspectRatio(item.publishedAspectRatio) ?? aspectRatio(item.aspect_ratio)
    ?? ratioFromDimensions(item.videoWidth, item.videoHeight) ?? ratioFromDimensions(item.width, item.height);
  return {
    id,
    videoUrl,
    title: text(item.title),
    posterUrl: resolvePublishedMediaUrl(item.posterUrl || item.splashImage || item.thumbnailUrl || item.thumbnail),
    aspectRatio: shape?.ratio ?? 16 / 9,
    aspectRatioLabel: shape?.label,
    prompt: text(item.originalPrompt || item.original_prompt),
    // The publication snapshot describes the models that made this video.
    models: {
      inference: modelValues(item.generationModels?.inference, item.inferenceModel),
      image: modelValues(item.generationModels?.image, item.imageModel),
      video: modelValues(item.generationModels?.video, item.videoModel),
    },
  };
}

function modelValues(snapshot, fallback) {
  const values = Array.isArray(snapshot) ? snapshot.map(text).filter(Boolean) : [];
  return [...new Set(values.length ? values : [text(fallback)].filter(Boolean))];
}

function modelLabel(value, options) {
  const option = options.find((candidate) => (candidate.key || candidate.value) === value);
  return option?.name || option?.label || value;
}

function publicationModelRows(video) {
  return [
    [uiText('Video model'), video.models.video, VIDEO_GENERATION_MODEL_TYPES],
    [uiText('Text model'), video.models.inference, INFERENCE_MODEL_TYPES],
    [uiText('Image model'), video.models.image, IMAGE_GENERAITON_MODEL_TYPES],
  ].map(([label, models, options]) => [label, models.map((model) => modelLabel(model, options)).join(', ') || uiText('Not recorded')]);
}

function PublicationDetails({ video }) {
  const rows = [[uiText('Aspect ratio'), video.aspectRatioLabel || uiText('Not recorded')], ...publicationModelRows(video)];
  return <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2">
    {rows.map(([label, value]) => <div key={label} className="contents">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="break-words text-end font-medium text-fg">{value}</dd>
    </div>)}
  </dl>;
}

function PublicationThumbnail({ src, aspectRatio }) {
  const imageRef = useRef(null);
  const [result, setResult] = useState(null);
  const state = !src ? 'unavailable' : result?.src === src ? result.state : 'loading';

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    let active = true;
    function failed() {
      if (active) setResult({ src, state: 'unavailable' });
    }
    async function loaded() {
      try {
        await image.decode?.();
        if (active) setResult({ src, state: 'ready' });
      } catch { failed(); }
    }
    // A cached image can finish before React attaches the listeners.
    if (image.complete) {
      if (image.naturalWidth) loaded();
      else failed();
    } else {
      image.addEventListener('load', loaded);
      image.addEventListener('error', failed);
    }
    return () => {
      active = false;
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
    };
  }, [src]);

  return <span aria-hidden="true" data-state={state} className="create-publication-thumbnail absolute inset-0 overflow-hidden bg-surface-muted">
    {state === 'unavailable'
      ? <MdVideocam className="absolute left-1/2 top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 text-fg-muted" />
      : <>
        <img ref={imageRef} src={src} alt="" loading="lazy" decoding="async" width={Math.round(aspectRatio * 600)} height="600" className="create-publication-poster absolute inset-0 size-full object-contain" />
        <span className="create-publication-placeholder create-gallery-skeleton-block" />
      </>}
  </span>;
}

function FeaturedPublication({ video, onSelect }) {
  const title = video.title || uiText('Untitled video');
  return (
    <button type="button" onClick={() => onSelect(video)} aria-label={uiText('Play {title}', { title })} className="create-publication-card create-publication-feature group w-full overflow-hidden rounded-2xl border border-line bg-surface text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus" style={{ '--publication-ratio': video.aspectRatio }}>
      <span className="create-publication-feature-media relative flex items-center justify-center bg-surface-muted">
        <PublicationThumbnail src={video.posterUrl} aspectRatio={video.aspectRatio} />
        <span className="absolute bottom-3 left-3 inline-flex size-10 items-center justify-center rounded-full bg-black/65 text-white"><MdPlayArrow aria-hidden="true" className="size-6" /></span>
      </span>
      <span className="flex min-w-0 flex-col justify-center gap-3 p-4 sm:gap-4 sm:p-8 sm:pe-14 lg:p-10 lg:pe-14">
        <span className="line-clamp-3 text-lg font-semibold leading-tight tracking-tight text-fg sm:text-2xl lg:text-3xl">{title}</span>
        {video.prompt && <span className="line-clamp-2 text-sm leading-relaxed text-fg-secondary sm:line-clamp-4 sm:text-base">{video.prompt}</span>}
      </span>
    </button>
  );
}

function PublishedVideoCard({ video, onSelect }) {
  const title = video.title || uiText('Untitled video');
  return (
    <button type="button" onClick={() => onSelect(video)} aria-label={uiText('Play {title}', { title })} className="create-publication-card group relative block w-full overflow-hidden rounded-lg border border-line/40 bg-surface-muted text-left outline-none hover:border-accent/40 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:rounded-xl" style={{ aspectRatio: video.aspectRatio }}>
      <PublicationThumbnail src={video.posterUrl} aspectRatio={video.aspectRatio} />
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/85 to-transparent p-3 pt-8 text-white">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm transition-colors group-hover:bg-white/35 motion-reduce:transition-none sm:size-8"><MdPlayArrow className="size-4" /></span>
        <span className="min-w-0 truncate text-sm font-medium">{title}</span>
      </span>
    </button>
  );
}

function PublishedVideoDialog({ video, onClose }) {
  const videoRef = useRef(null);
  useEffect(() => () => {
    const element = videoRef.current;
    if (!element) return;
    element.pause();
    element.removeAttribute('src');
    element.load();
  }, [video.id]);
  const title = video.title || uiText('Untitled video');
  return (
    <Dialog open onClose={onClose} className="relative z-[11060]">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-3 sm:p-6">
        <DialogPanel className="create-publication-dialog flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-surface text-left text-fg shadow-2xl sm:max-h-[calc(100dvh-3rem)]">
          <div className="flex shrink-0 items-center gap-3 px-5 py-3">
            <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">{title}</DialogTitle>
            <button type="button" onClick={onClose} aria-label={uiText('Close dialog')} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-secondary transition duration-150 hover:bg-surface-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:scale-100 motion-reduce:transition-none">
              <MdClose aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            <div className="flex justify-center bg-black">
              <video ref={(element) => { if (element) videoRef.current = element; }} key={video.id} src={video.videoUrl} poster={video.posterUrl || undefined} controls autoPlay playsInline preload="metadata" aria-label={uiText('Video preview')} className="block max-h-[48dvh] w-full object-contain" style={{ aspectRatio: video.aspectRatio }} />
            </div>
            <div className="space-y-5 px-5 py-5">
              <section>
                <h3 className="mb-2 text-xs font-medium text-fg-muted">{uiText('Prompt')}</h3>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-fg-body">{video.prompt || uiText('Prompt unavailable')}</p>
              </section>
              <section>
                <h3 className="mb-2 text-xs font-medium text-fg-muted">{uiText('Model settings')}</h3>
                <dl className="grid gap-2 text-xs sm:grid-cols-3 sm:gap-3">
                  {publicationModelRows(video).map(([label, value]) => <div key={label} className="min-w-0 rounded-xl bg-surface-muted px-3 py-2.5">
                    <dt className="mb-1 text-fg-muted">{label}</dt>
                    <dd className="break-words font-medium text-fg-body">{value}</dd>
                  </div>)}
                </dl>
              </section>
            </div>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}

function filterDescription(query) {
  const params = new URLSearchParams(query);
  const language = params.get('language');
  const languageName = SUPPORTED_LANGUAGES.find((entry) => entry.code === language)?.name;
  const settings = [
    modelLabel(params.get('inferenceModel'), INFERENCE_MODEL_TYPES),
    modelLabel(params.get('videoModel'), VIDEO_GENERATION_MODEL_TYPES),
    languageName ? uiText(languageName) : language,
  ].filter(Boolean).join(' · ');
  return settings || uiText('Recent and popular videos');
}

function PublishedGallery({ feedQuery, isCreatePage }) {
  const [request, setRequest] = useState({ cursor: null });
  const [page, setPage] = useState({ batches: [], loading: true, error: false, next: null });
  const [selectedVideo, setSelectedVideo] = useState(null);
  const sentinel = useRef(null);
  const pending = useRef(true);
  const seenIds = useRef(new Set());
  const visitedCursors = useRef(new Set());
  const layout = usePublicationLayout();

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
    let active = true;
    pending.current = true;
    setPage((previous) => ({ ...previous, loading: true, error: false }));
    const params = new URLSearchParams(feedQuery);
    if (request.cursor) params.set('cursor', request.cursor);
    async function load() {
      try {
        const response = await fetch(`${API_SERVER}/publication?${params}`, { signal: controller.signal, credentials: 'omit' });
        if (!response.ok) throw new Error('Publication request failed');
        const payload = await response.json();
        if (!active) return;
        if (!Array.isArray(payload?.items)) throw new Error('Invalid publication feed');
        const additions = [];
        for (const entry of payload.items) {
          const video = normalizePublication(entry);
          if (video && !seenIds.current.has(video.id)) {
            additions.push(video);
            seenIds.current.add(video.id);
          }
        }
        visitedCursors.current.add(request.cursor);
        const cursor = text(payload.nextCursor);
        const next = payload.hasMore !== false && cursor && !visitedCursors.current.has(cursor) ? { cursor } : null;
        setPage((previous) => ({
          batches: additions.length ? [...previous.batches, additions] : previous.batches,
          next, loading: false, error: false,
        }));
      } catch {
        if (active) setPage((previous) => ({ ...previous, loading: false, error: true }));
      } finally {
        clearTimeout(timeout);
        if (active) pending.current = false;
      }
    }
    void load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [feedQuery, request]);

  useEffect(() => {
    if (page.loading || page.error || !page.next || selectedVideo) return undefined;
    function loadNext() {
      if (pending.current) return;
      pending.current = true;
      setRequest(page.next);
    }
    // Empty pages (including invalid media) have nothing to scroll past.
    if (!page.batches.length) { loadNext(); return undefined; }
    const end = sentinel.current;
    if (!end) return undefined;
    if (typeof IntersectionObserver === 'function') {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadNext();
      }, { rootMargin: '0px 0px 240px 0px' });
      observer.observe(end);
      return () => observer.disconnect();
    }
    // Older browsers can also scroll inside the Studio workspace shell.
    function checkPosition() {
      if (end.getBoundingClientRect().top <= window.innerHeight + 240) loadNext();
    }
    window.addEventListener('scroll', checkPosition, true);
    window.addEventListener('resize', checkPosition);
    checkPosition();
    return () => {
      window.removeEventListener('scroll', checkPosition, true);
      window.removeEventListener('resize', checkPosition);
    };
  }, [page, selectedVideo]);

  if (!page.batches.length && (page.loading || (page.next && !page.error))) return <CreatePublishedGallerySkeleton />;
  if (!page.batches.length) return null;
  function renderCard(video, featured = false) {
    const Card = featured ? FeaturedPublication : PublishedVideoCard;
    const card = <Card video={video} onSelect={setSelectedVideo} />;
    if (!isCreatePage) return card;
    return <div className="relative">
      {card}
      <PublicationDetailsTooltip label={uiText('Generation details for {title}', { title: video.title || uiText('Untitled video') })}>
        <PublicationDetails video={video} />
      </PublicationDetailsTooltip>
    </div>;
  }
  const singleResult = isCreatePage && !page.next && page.batches.length === 1 && page.batches[0].length === 1;
  return (
    <section aria-labelledby="create-gallery-heading" className="mt-9 min-w-0 pb-8 sm:mt-12">
      <h2 data-help-target="create-examples" id="create-gallery-heading" className="text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{uiText('Made with Samsar')}</h2>
      <p className="mb-4 mt-1 text-sm text-fg-muted sm:mb-5">{filterDescription(feedQuery)}</p>
      <div role="group" aria-label={uiText('Published videos')} className="space-y-3 sm:space-y-4">
        {singleResult ? renderCard(page.batches[0][0], true) : page.batches.map((batch) => (
          <PublicationMosaic key={batch[0].id} items={batch} layout={layout} renderTile={renderCard} />
        ))}
      </div>
      {/* Observe the end of the last row, including inside clipped workspace scrollers. */}
      {page.next && <div ref={sentinel} aria-hidden="true" className="pointer-events-none -mt-8 h-8" />}
      {page.loading && <CreatePublishedGallerySkeleton compact />}
      {page.error && <div role="status" className="flex items-center justify-center gap-3 py-4 text-sm text-fg-muted">
        <span>{uiText('Unable to load videos.')}</span>
        <button type="button" onClick={() => setRequest({ ...request })} className="min-h-10 rounded-full px-4 font-medium text-fg-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{uiText('Try again')}</button>
      </div>}
      {selectedVideo && <PublishedVideoDialog video={selectedVideo} onClose={() => setSelectedVideo(null)} />}
    </section>
  );
}

export default function CreatePublishedGallery({ inferenceModel, videoModel, language, isCreatePage = false }) {
  useUiLanguage();
  if (IS_STANDALONE_DEPLOYMENT) return null;
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), sort: 'recommended' });
  if (text(inferenceModel)) params.set('inferenceModel', text(inferenceModel));
  if (text(videoModel)) params.set('videoModel', text(videoModel));
  const selectedLanguage = text(language).toLowerCase();
  if (selectedLanguage && selectedLanguage !== 'auto') params.set('language', selectedLanguage);

  return <PublishedGallery key={params.toString()} feedQuery={params.toString()} isCreatePage={isCreatePage} />;
}
