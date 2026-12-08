import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CreatePublishedGallery, { resolvePublishedMediaUrl } from '../../src/components/landing/CreatePublishedGallery.jsx';
import { setUiLanguage } from '../../src/utils/localization.js';

const edition = vi.hoisted(() => ({ standalone: false }));
vi.mock('../../src/utils/environment.jsx', () => ({ get IS_STANDALONE_DEPLOYMENT() { return edition.standalone; } }));

const observers = [];
const originalFetch = globalThis.fetch;
const originalObserver = globalThis.IntersectionObserver;
const publication = (id, extra = {}) => ({
  id, title: `Video ${id}`, videoUrl: `https://media.example/${id}.mp4`,
  splashImage: `https://media.example/${id}.png`, aspectRatio: '16:9',
  originalPrompt: `Prompt ${id}`, ...extra,
});
const respond = (items, extra = {}) => Promise.resolve({ ok: true, json: async () => ({ items, hasMore: false, ...extra }) });

beforeEach(() => {
  edition.standalone = false;
  setUiLanguage('en');
  observers.length = 0;
  vi.stubGlobal('fetch', vi.fn(() => respond([publication('one')])));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback, options) { this.callback = callback; this.options = options; this.disconnect = vi.fn(); observers.push(this); }
    observe(element) { this.element = element; }
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.IntersectionObserver = originalObserver;
});

it('resolves public CDN and relative media when the production API base is /api', () => {
  const origin = 'https://app.samsar.one';
  expect(resolvePublishedMediaUrl('https://static.samsar.one/published/video.mp4', '/api', origin)).toBe('https://static.samsar.one/published/video.mp4');
  expect(resolvePublishedMediaUrl('/published/thumbnail.png', '/api', origin)).toBe('https://app.samsar.one/published/thumbnail.png');
  expect(resolvePublishedMediaUrl('//static.samsar.one/published/thumbnail.png', '/api', origin)).toBe('https://static.samsar.one/published/thumbnail.png');
  expect(resolvePublishedMediaUrl('https://static.samsar.one/published/video.mp4', '/api', undefined)).toBe('https://static.samsar.one/published/video.mp4');
  expect(resolvePublishedMediaUrl('javascript:alert(1)', '/api', origin)).toBe('');
  expect(resolvePublishedMediaUrl('data:video/mp4;base64,test', '/api', origin)).toBe('');
});

it('does not mount or request the public gallery in standalone editions', () => {
  edition.standalone = true;
  const { container } = render(<CreatePublishedGallery />);
  expect(container).toBeEmptyDOMElement();
  expect(fetch).not.toHaveBeenCalled();
});

it('initially mounts lazy thumbnails with the saved aspect ratio, without mounting video', async () => {
  fetch.mockImplementation(() => respond([publication('portrait', { aspectRatio: '9:16' }), publication('square', { aspectRatio: '1:1' })]));
  const { container } = render(<CreatePublishedGallery />);
  const portrait = await screen.findByRole('button', { name: 'Play Video portrait' });
  expect(portrait.style.aspectRatio).toBe(String(9 / 16));
  expect(screen.getByRole('button', { name: 'Play Video square' }).style.aspectRatio).toBe('1');
  expect(container.querySelectorAll('video')).toHaveLength(0);
  expect([...container.querySelectorAll('img')].every((img) => img.getAttribute('loading') === 'lazy' && img.getAttribute('decoding') === 'async')).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toMatch(/\/publication\?limit=32&sort=recommended$/);
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', signal: expect.any(AbortSignal) });
});

it.each([
  ['a canonical publication ratio', { aspectRatio: '9:16' }, 9 / 16],
  ['a numeric ratio', { aspectRatio: 0.5625 }, 9 / 16],
  ['a published ratio after invalid primary metadata', { aspectRatio: 'invalid', publishedAspectRatio: '3:4' }, 3 / 4],
  ['a snake case ratio', { aspectRatio: null, aspect_ratio: '4/5' }, 4 / 5],
  ['video dimensions', { aspectRatio: null, videoWidth: 1080, videoHeight: 1920 }, 9 / 16],
  ['legacy dimensions', { aspectRatio: null, width: 1440, height: 1080 }, 4 / 3],
  ['a legacy shape label', { aspectRatio: 'horizontal' }, 16 / 9],
  ['an invalid ratio', { aspectRatio: '-9:-16', width: 0, height: 1080 }, 16 / 9],
])('uses %s to size both the mosaic tile and player', async (_name, metadata, expected) => {
  fetch.mockImplementation(() => respond([publication('shape', metadata), publication('second')]));
  render(<CreatePublishedGallery />);
  const card = await screen.findByRole('button', { name: 'Play Video shape' });
  expect(Number(card.style.aspectRatio)).toBeCloseTo(expected);
  expect(card.querySelector('img')).toHaveClass('object-contain');
  fireEvent.click(card);
  expect(Number(screen.getByLabelText('Video preview').style.aspectRatio)).toBeCloseTo(expected);
});

it('loads another cursor on intersection, deduplicates items, and stops repeated cursors', async () => {
  fetch.mockImplementationOnce(() => respond([publication('one')], { hasMore: true, nextCursor: 'next-page' }))
    .mockImplementationOnce(() => respond([publication('one'), publication('two')], { hasMore: true, nextCursor: 'next-page' }));
  render(<CreatePublishedGallery />);
  await screen.findByRole('button', { name: 'Play Video one' });
  expect(fetch).toHaveBeenCalledOnce();
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  await screen.findByRole('button', { name: 'Play Video two' });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toContain('cursor=next-page');
  expect(screen.getAllByRole('button', { name: 'Play Video one' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
});

it('preserves the ranked API order across appended pages', async () => {
  fetch.mockImplementationOnce(() => respond([
    publication('older-popular', { createdAt: '2026-08-20', stats: { views: 350 } }),
    publication('new', { createdAt: '2026-08-21', stats: { views: 2 } }),
  ], { hasMore: true, nextCursor: 'ranked-next' }))
    .mockImplementationOnce(() => respond([publication('third')]));
  render(<CreatePublishedGallery />);
  await screen.findByRole('button', { name: 'Play Video new' });
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  await screen.findByRole('button', { name: 'Play Video third' });
  expect(screen.getAllByRole('button', { name: /^Play Video/ }).map(card => card.getAttribute('aria-label'))).toEqual([
    'Play Video older-popular', 'Play Video new', 'Play Video third',
  ]);
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('sort')).toBe('recommended');
});

it('starts a fresh filtered feed and ignores a previous selection’s pending cursor', async () => {
  let finishCursor;
  fetch.mockImplementationOnce(() => respond([publication('first')], { hasMore: true, nextCursor: 'older' }))
    .mockImplementationOnce(() => new Promise((resolve) => { finishCursor = resolve; }))
    .mockImplementationOnce(() => respond([publication('current')]));
  const view = render(<CreatePublishedGallery videoModel="first-model" />);
  await screen.findByRole('button', { name: 'Play Video first' });
  expect(screen.getByText('first-model')).toBeVisible();
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  const [url, options] = fetch.mock.calls[1];
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    limit: '32', sort: 'recommended', cursor: 'older', videoModel: 'first-model',
  });
  view.rerender(<CreatePublishedGallery videoModel="next-model" />);
  await screen.findByRole('button', { name: 'Play Video current' });
  expect(screen.getByText('next-model')).toBeVisible();
  expect(options.signal.aborted).toBe(true);
  expect(Object.fromEntries(new URL(fetch.mock.calls[2][0]).searchParams)).toEqual({
    limit: '32', sort: 'recommended', videoModel: 'next-model',
  });
  await act(async () => finishCursor(await respond([publication('outdated')])));
  expect(screen.queryByRole('button', { name: 'Play Video first' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Play Video outdated' })).toBeNull();
});

it('follows an empty filtered page to the next matching playable result', async () => {
  fetch.mockImplementationOnce(() => respond([], { hasMore: true, nextCursor: 'next-visible' }))
    .mockImplementationOnce(() => respond([publication('visible')]));
  render(<CreatePublishedGallery videoModel="chosen" />);
  await screen.findByRole('button', { name: 'Play Video visible' });
  expect(Object.fromEntries(new URL(fetch.mock.calls[1][0]).searchParams)).toEqual({
    limit: '32', sort: 'recommended', videoModel: 'chosen', cursor: 'next-visible',
  });
});

it('paginates only the selected video model across publication shapes, languages and model settings', async () => {
  fetch.mockImplementationOnce(() => respond([
    publication('wide', { videoModel: 'chosen', inferenceModel: 'first-text', imageModel: 'first-image', language: 'ja' }),
  ], { hasMore: true, nextCursor: 'more' })).mockImplementationOnce(() => respond([
    publication('portrait', { videoModel: 'chosen', aspectRatio: '9:16', inferenceModel: 'other-text', imageModel: 'other-image', language: 'th' }),
  ]));
  render(<CreatePublishedGallery videoModel="chosen" />);
  const first = await screen.findByRole('button', { name: 'Play Video wide' });
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  const portrait = await screen.findByRole('button', { name: 'Play Video portrait' });
  expect(Number(portrait.style.aspectRatio)).toBeCloseTo(9 / 16);
  expect(screen.getByRole('button', { name: 'Play Video wide' })).toBe(first);
  expect(fetch.mock.calls.map(([url]) => new URL(url).search)).toEqual([
    '?limit=32&sort=recommended&videoModel=chosen',
    '?limit=32&sort=recommended&videoModel=chosen&cursor=more',
  ]);
  expect(observers.at(-1).disconnect).toHaveBeenCalled();
});

it('never falls back to another model when the selected model has no videos', async () => {
  fetch.mockImplementation(() => respond([]));
  const view = await act(async () => render(<CreatePublishedGallery videoModel="chosen" />));
  expect(view.container).toBeEmptyDOMElement();
  expect(fetch).toHaveBeenCalledOnce();
});

it('plays only the selected publication and shows its saved prompt and model snapshot', async () => {
  fetch.mockImplementation(() => respond([publication('one', {
    imageModel: 'fallback-image', videoModel: 'fallback-video', inferenceModel: 'fallback-text',
    generationModels: { image: ['original-image'], video: ['first-video', 'second-video'], inference: ['original-text'] },
  })]));
  render(<CreatePublishedGallery />);
  const card = await screen.findByRole('button', { name: 'Play Video one' });
  card.focus();
  fireEvent.click(card);
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Prompt one');
  expect(dialog).toHaveTextContent('original-image');
  expect(dialog).toHaveTextContent('first-video, second-video');
  expect(dialog).toHaveTextContent('original-text');
  expect(dialog).not.toHaveTextContent('fallback-image');
  const video = screen.getByLabelText('Video preview');
  expect(video).toHaveAttribute('src', 'https://media.example/one.mp4');
  expect(video).toHaveAttribute('preload', 'metadata');
  expect(fetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(video.pause).toHaveBeenCalled();
  expect(video.load).toHaveBeenCalled();
  expect(video).not.toHaveAttribute('src');
  await waitFor(() => expect(card).toHaveFocus());
});

it('keeps already loaded thumbnails and retries the failed page without starting over', async () => {
  fetch.mockImplementationOnce(() => respond([publication('one')], { hasMore: true, nextCursor: 'second' }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(() => respond([publication('two')]));
  render(<CreatePublishedGallery />);
  await screen.findByRole('button', { name: 'Play Video one' });
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  await screen.findByText('Unable to load videos.');
  expect(screen.getByRole('button', { name: 'Play Video one' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'Play Video two' });
  expect(fetch.mock.calls[2][0]).toContain('cursor=second');
});

it('labels missing published metadata without substituting account defaults', async () => {
  fetch.mockImplementation(() => respond([publication('one', { originalPrompt: '', imageModel: null, videoModel: null, inferenceModel: null })]));
  render(<CreatePublishedGallery />);
  fireEvent.click(await screen.findByRole('button', { name: 'Play Video one' }));
  await screen.findByRole('dialog');
  expect(screen.getByText('Prompt unavailable')).toBeVisible();
  expect(screen.getAllByText('Not recorded')).toHaveLength(3);
  expect(screen.queryByText('Claude Opus 5.5')).toBeNull();
});

it('aborts pending feed requests when the landing page unmounts', () => {
  fetch.mockReturnValue(new Promise(() => {}));
  const view = render(<CreatePublishedGallery />);
  const { signal } = fetch.mock.calls[0][1];
  expect(signal.aborted).toBe(false);
  view.unmount();
  expect(signal.aborted).toBe(true);
});


it('opens the featured video’s details independently of playback and uses its recorded model snapshot', async () => {
  fetch.mockImplementation(() => respond([publication('one', {
    aspectRatio: null, videoWidth: 1080, videoHeight: 1920,
    inferenceModel: 'legacy-text', imageModel: 'legacy-image', videoModel: 'legacy-video',
    generationModels: { inference: ['original-text'], image: ['first-image', 'second-image'], video: ['chosen'] },
  })]));
  render(<CreatePublishedGallery videoModel="chosen" />);
  const info = await screen.findByRole('button', { name: 'Generation details for Video one' });
  expect(screen.getByRole('button', { name: 'Play Video one' })).toHaveClass('create-publication-feature');
  fireEvent.click(info);
  const tooltip = await screen.findByRole('tooltip');
  expect(info).toHaveAttribute('aria-describedby', tooltip.id);
  expect(tooltip).toHaveTextContent('Aspect ratio9:16');
  expect(tooltip).toHaveTextContent('Text modeloriginal-text');
  expect(tooltip).toHaveTextContent('Image modelfirst-image, second-image');
  expect(tooltip).toHaveTextContent('Video modelchosen');
  expect(tooltip).not.toHaveTextContent('legacy');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(info, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  expect(fetch).toHaveBeenCalledOnce();
});

it('distinguishes missing metadata from layout defaults and reads scalar model fields on older videos', async () => {
  fetch.mockImplementation(() => respond([publication('legacy', { aspectRatio: null, imageModel: 'legacy-image' }), publication('other')]));
  render(<CreatePublishedGallery />);
  const info = await screen.findByRole('button', { name: 'Generation details for Video legacy' });
  fireEvent.click(info);
  const tooltip = await screen.findByRole('tooltip');
  expect(tooltip).toHaveTextContent('Aspect ratioNot recorded');
  expect(tooltip).toHaveTextContent('Image modellegacy-image');
  expect(tooltip).not.toHaveTextContent('16:9');
  fireEvent.pointerDown(document.body);
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
});

it('opens generation details on keyboard focus and dismisses them without moving focus', async () => {
  render(<CreatePublishedGallery />);
  const info = await screen.findByRole('button', { name: 'Generation details for Video one' });
  await act(async () => info.focus());
  expect(await screen.findByRole('tooltip')).toHaveTextContent('16:9');
  fireEvent.keyDown(info, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  expect(info).toHaveFocus();
  expect(screen.queryByLabelText('Video preview')).toBeNull();
});

it('shows generation details on mouse hover without mounting a player', async () => {
  render(<CreatePublishedGallery />);
  const info = await screen.findByRole('button', { name: 'Generation details for Video one' });
  const pointer = new MouseEvent('pointerover', { bubbles: true });
  Object.defineProperty(pointer, 'pointerType', { value: 'mouse' });
  fireEvent(info, pointer);
  fireEvent.mouseEnter(info);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('16:9');
  expect(screen.queryByLabelText('Video preview')).toBeNull();
});

it('filters hidden publications and unsafe playback URLs while keeping frame-only fallbacks', async () => {
  fetch.mockImplementation(() => respond([
    publication('hidden', { isHidden: true }), publication('deleted', { isDeleted: true }),
    publication('unsafe', { videoUrl: 'javascript:alert(1)' }),
    publication('no-frame', { splashImage: 'data:image/png;base64,invalid' }),
  ]));
  const { container } = render(<CreatePublishedGallery />);
  expect(await screen.findByRole('button', { name: 'Play Video no-frame' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Play Video hidden' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Play Video deleted' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Play Video unsafe' })).toBeNull();
  expect(container.querySelectorAll('img, video')).toHaveLength(0);
});


it('reveals cached thumbnails whose load event has already fired', async () => {
  const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  const width = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(300);
  try {
    render(<CreatePublishedGallery />);
    const card = await screen.findByRole('button', { name: 'Play Video one' });
    await waitFor(() => expect(card.querySelector('.create-publication-thumbnail')).toHaveAttribute('data-state', 'ready'));
  } finally { complete.mockRestore(); width.mockRestore(); }
});

it('replaces a failed thumbnail with a static playable fallback', async () => {
  render(<CreatePublishedGallery />);
  const card = await screen.findByRole('button', { name: 'Play Video one' });
  expect(card.querySelector('.create-publication-thumbnail')).toHaveAttribute('data-state', 'loading');
  fireEvent.error(card.querySelector('img'));
  expect(card.querySelector('.create-publication-thumbnail')).toHaveAttribute('data-state', 'unavailable');
  expect(card.querySelector('.create-publication-placeholder, img')).toBeNull();
  fireEvent.click(card);
  expect(screen.getByLabelText('Video preview')).toBeVisible();
});

it('shows an accessible mosaic skeleton while the first publication request is pending', () => {
  fetch.mockReturnValue(new Promise(() => {}));
  const { container } = render(<CreatePublishedGallery />);
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.getByRole('status', { name: 'Loading videos...' })).toHaveAttribute('aria-busy', 'true');
  expect(container.querySelectorAll('.create-gallery-skeleton-block').length).toBeGreaterThan(4);
  expect(container.querySelectorAll('img, video, button')).toHaveLength(0);
});

it('keeps existing cards mounted while a subsequent page shows skeleton placeholders', async () => {
  let finishPage;
  fetch.mockImplementationOnce(() => respond([publication('one')], { hasMore: true, nextCursor: 'second' }))
    .mockImplementationOnce(() => new Promise((resolve) => { finishPage = resolve; }));
  render(<CreatePublishedGallery />);
  const first = await screen.findByRole('button', { name: 'Play Video one' });
  await act(async () => observers.at(-1).callback([{ isIntersecting: true }]));
  expect(screen.getByRole('status', { name: 'Loading videos...' }).querySelectorAll('.create-gallery-skeleton-block')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Play Video one' })).toBe(first);
  await act(async () => { finishPage(await respond([publication('two')])); });
  await screen.findByRole('button', { name: 'Play Video two' });
  expect(screen.queryByRole('status', { name: 'Loading videos...' })).toBeNull();
});

it.each([
  ['empty', () => respond([])],
  ['hidden-only', () => respond([publication('hidden', { isHidden: true }), publication('deleted', { isDeleted: true })])],
  ['malformed', () => Promise.resolve({ ok: true, json: async () => ({ items: 'invalid' }) })],
  ['missing endpoint', () => Promise.resolve({ ok: false, status: 404 })],
  ['network failure', () => Promise.reject(new Error('Offline'))],
])('silently omits an %s initial feed without empty/error placeholders', async (_scenario, response) => {
  fetch.mockImplementation(response);
  let view;
  await act(async () => { view = render(<CreatePublishedGallery />); });
  expect(fetch).toHaveBeenCalledOnce();
  expect(view.container).toBeEmptyDOMElement();
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.queryByText('Unable to load videos.')).toBeNull();
  expect(screen.queryByText('No published videos yet.')).toBeNull();
});

it('bounds a hanging optional feed request without exposing an error section', async () => {
  vi.useFakeTimers();
  fetch.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
  const { container } = render(<CreatePublishedGallery />);
  const { signal } = fetch.mock.calls[0][1];
  expect(signal.aborted).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
  expect(signal.aborted).toBe(true);
  expect(container).toBeEmptyDOMElement();
});
