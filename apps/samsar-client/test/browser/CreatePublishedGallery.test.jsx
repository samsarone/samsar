import { render, waitFor } from '@testing-library/react';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import CreateLanding from '../../src/components/landing/CreateLanding.jsx';
import { AlertDialogProvider } from '../../src/contexts/AlertDialogContext.jsx';
import { ColorModeProvider } from '../../src/contexts/ColorMode.jsx';
import { LocalizationProvider } from '../../src/contexts/LocalizationContext.jsx';
import { NavCanvasControlContext } from '../../src/contexts/NavCanvasControlContext.jsx';
import { WorkspaceNavigationProvider } from '../../src/components/common/WorkspaceNavigation.jsx';
import { setUiLanguage } from '../../src/utils/localization.js';
import clipUrl from '../fixtures/studio-preview.webm?url';
import '../../src/index.css';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({ useUser: () => ({
  user: { _id: 'creator', email: 'creator@example.com', preferredLanguage: 'en', generationCredits: 5000 }, userInitiated: true, userFetching: false,
}) }));
vi.mock('../../src/utils/web.jsx', async (importOriginal) => ({ ...await importOriginal(), getHeaders: () => ({ headers: { Authorization: 'Bearer test' } }) }));
vi.mock('../../src/hooks/useDeploymentModelAvailability.js', () => ({ useDeploymentModelAvailability: () => ({ isStandaloneDeployment: false, isLoading: false }) }));
vi.mock('../../src/hooks/useInferenceModelAvailability.js', () => ({ useInferenceModelAvailability: () => ({ isLoading: false }) }));
vi.mock('../../src/components/oneshot_editor/OneshotEditorContainer.jsx', () => ({ preloadOneshotEditor: vi.fn().mockResolvedValue(undefined) }));

const posterUrl = new URL('/images/splash/samsar-worlds-960.webp', window.location.origin).href;
const nativeFetch = window.fetch;
let feedRequests;
let cursorReady;
function videos(start, count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `video-${start + index}`, title: `Published video ${start + index}`,
    videoUrl: new URL(clipUrl, window.location.href).href,
    splashImage: posterUrl,
    aspectRatio: ['16:9', '9:16', '1:1', '4:3'][index % 4],
    originalPrompt: 'A quiet city waking up in soft morning light.',
    inferenceModel: index % 2 ? 'other-text' : 'claude-fable-5.2', imageModel: index % 2 ? 'other-image' : 'GPTIMAGE2.5',
    videoModel: 'HAPPYHORSEI2V', sessionLanguage: index % 2 ? 'ja' : 'en',
  }));
}

function mount(theme) {
  localStorage.setItem('colorMode', theme);
  return render(<MemoryRouter initialEntries={['/create']}>
    <LocalizationProvider><AlertDialogProvider><ColorModeProvider>
      <NavCanvasControlContext.Provider value={{}}><WorkspaceNavigationProvider>
        <CreateLanding />
      </WorkspaceNavigationProvider></NavCanvasControlContext.Provider>
    </ColorModeProvider></AlertDialogProvider></LocalizationProvider>
  </MemoryRouter>);
}

beforeEach(() => {
  feedRequests = [];
  cursorReady = Promise.resolve();
  vi.stubEnv('VITE_PROCESSOR_API', '/api');
  setUiLanguage('en');
  axios.get.mockReset(); axios.post.mockReset();
  vi.spyOn(window, 'fetch').mockImplementation(async (input, options) => {
    if (!String(input).includes('/publication?')) return nativeFetch.call(window, input, options);
    feedRequests.push(String(input));
    const secondPage = new URL(input, window.location.origin).searchParams.has('cursor');
    if (secondPage) await cursorReady;
    const items = secondPage ? [{ ...videos(33, 1)[0], aspectRatio: '9:16' }] : videos(1, 32);
    return new Response(JSON.stringify({ items, hasMore: !secondPage, nextCursor: secondPage ? null : 'page-two' }), { headers: { 'Content-Type': 'application/json' } });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  document.body.classList.remove('theme-dark', 'theme-light');
  document.documentElement.classList.remove('dark');
});

for (const theme of ['light', 'dark']) {
  for (const [width, height] of [[375, 812], [1280, 800]]) {
    it(`shows an image-only mosaic below the composer and a compact playable dialog at ${width}px in ${theme}`, async () => {
      await page.viewport(width, height);
      const view = mount(theme);
      const firstCard = page.getByRole('button', { name: 'Play Published video 1', exact: true });
      await expect.element(firstCard).toBeVisible();
      const feed = new URL(feedRequests[0], window.location.origin);
      expect(feed.pathname).toBe('/api/publication');
      expect(Object.fromEntries(feed.searchParams)).toEqual({
        limit: '32', sort: 'recommended', videoModel: 'HAPPYHORSEI2V',
      });
      await expect.element(page.getByText('Happy Horse 1.1 I2V', { exact: true })).toBeVisible();
      expect(view.container.querySelectorAll('video')).toHaveLength(0);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      const heading = page.getByRole('heading', { name: 'Made with Samsar', exact: true }).element();
      expect(heading.getBoundingClientRect().top).toBeGreaterThan(page.getByRole('textbox', { name: 'Describe your video' }).element().getBoundingClientRect().bottom);
      const portrait = page.getByRole('button', { name: 'Play Published video 2', exact: true }).element();
      const bounds = portrait.getBoundingClientRect();
      expect(bounds.width / bounds.height).toBeCloseTo(9 / 16, 2);
      for (const [id, ratio] of [[1, 16 / 9], [3, 1], [4, 4 / 3]]) {
        const card = page.getByRole('button', { name: `Play Published video ${id}`, exact: true }).element();
        const shape = card.getBoundingClientRect();
        expect(shape.width / shape.height).toBeCloseTo(ratio, 2);
        expect(getComputedStyle(card.querySelector('img')).objectFit).toBe('contain');
      }
      const carousel = page.getByRole('group', { name: 'Published videos', exact: true }).element();
      expect([...carousel.querySelectorAll('img')].every((img) => img.getAttribute('loading') === 'lazy')).toBe(true);
      const info = page.getByRole('button', { name: 'Generation details for Published video 2', exact: true });
      if (width === 1280) await info.hover();
      else await info.click();
      const tooltip = page.getByRole('tooltip');
      await expect.element(tooltip).toBeVisible();
      await expect.element(tooltip).toHaveTextContent('9:16');
      await expect.element(tooltip).toHaveTextContent('other-image');
      await expect.element(tooltip).toHaveTextContent('other-text');
      const tipBounds = tooltip.element().getBoundingClientRect();
      expect(tipBounds.left).toBeGreaterThanOrEqual(0);
      expect(tipBounds.right).toBeLessThanOrEqual(width);
      expect(view.container.querySelector('video')).toBeNull();
      await userEvent.keyboard('{Escape}');
      await expect.element(tooltip).not.toBeInTheDocument();
      firstCard.element().scrollIntoView({ block: 'center' });
      await waitFor(() => expect(firstCard.element().getBoundingClientRect().top).toBeLessThan(height));
      await page.screenshot({ path: `test-results/create-mosaic-${theme}-${width}.png` });
      await firstCard.click();
      const dialog = page.getByRole('dialog');
      await expect.element(dialog).toBeVisible();
      await expect.element(dialog).toHaveTextContent('A quiet city waking up');
      await expect.element(dialog).toHaveTextContent('Claude Fable 5.2');
      await expect.element(dialog).toHaveTextContent('GPTImage 2.6');
      const video = document.querySelector('video');
      await waitFor(() => expect(video.readyState).toBeGreaterThanOrEqual(2));
      await video.play();
      await waitFor(() => expect(video.currentTime).toBeGreaterThan(0.05));
      expect(dialog.element().getBoundingClientRect().width).toBeLessThanOrEqual(width);
      expect(dialog.element().getBoundingClientRect().height).toBeLessThanOrEqual(height);
      await page.screenshot({ path: `test-results/create-video-dialog-${theme}-${width}.png` });
      if (width === 1280) await userEvent.keyboard('{Escape}');
      else await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(video.isConnected).toBe(false);
      expect(video.paused).toBe(true);
      expect(video.getAttribute('src')).toBeNull();
      await expect.element(firstCard).toHaveFocus();
    });
  }
}

it.each([375, 820, 1280])('displays large video cards and automatically appends a cursor on vertical scroll at %i px', async (width) => {
  await page.viewport(width, 800);
  let releaseCursor;
  cursorReady = new Promise((resolve) => { releaseCursor = resolve; });
  mount('light');
  const first = page.getByRole('button', { name: 'Play Published video 1', exact: true });
  await expect.element(first).toBeVisible();
  const grid = page.getByRole('group', { name: 'Published videos', exact: true }).element();
  const cards = [...grid.querySelectorAll('.create-publication-card')];
  expect(cards).toHaveLength(32);
  if (width < 640) await waitFor(() => expect(Math.min(...cards.map((card) => card.getBoundingClientRect().width))).toBeGreaterThan(145));
  expect(cards[0].getBoundingClientRect().width).toBeGreaterThan(width < 640 ? 255 : 245);
  expect(cards.at(-1).getBoundingClientRect().top).toBeGreaterThan(800);
  expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  expect(feedRequests).toHaveLength(1);
  expect(document.querySelector('[aria-roledescription="slide"]')).toBeNull();
  await expect.element(page.getByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  cards.at(-1).scrollIntoView({ block: 'end' });
  await waitFor(() => expect(feedRequests).toHaveLength(2));
  expect(feedRequests[1]).toContain('cursor=page-two');
  const lastTile = cards.at(-1).parentElement;
  const lastCardTop = lastTile.getBoundingClientRect().top;
  releaseCursor();
  const next = page.getByRole('button', { name: 'Play Published video 33', exact: true });
  await expect.element(next).toBeInTheDocument();
  expect(grid.querySelector('button')).toBe(cards[0]);
  expect(lastTile.getBoundingClientRect().top).toBeCloseTo(lastCardTop, 0);
  expect(next.element().getBoundingClientRect().top).toBeGreaterThan(lastCardTop);
  expect(document.querySelectorAll('video')).toHaveLength(0);
});

it.each([375, 1280])('shows a prominent single portrait with keyboard-accessible generation details at %i px', async (width) => {
  await page.viewport(width, 800);
  window.fetch.mockImplementation((input, options) => {
    if (!String(input).includes('/publication?')) return nativeFetch.call(window, input, options);
    feedRequests.push(String(input));
    const items = [{ ...videos(1, 1)[0], aspectRatio: '9:16' }];
    return Promise.resolve(new Response(JSON.stringify({ items, hasMore: false })));
  });
  mount('light');
  const card = page.getByRole('button', { name: 'Play Published video 1', exact: true });
  await expect.element(card).toBeVisible();
  const image = card.element().querySelector('img');
  const frame = image.getBoundingClientRect();
  expect(Math.min(frame.height * 9 / 16, frame.width)).toBeGreaterThan(width < 640 ? 165 : 230);
  expect(getComputedStyle(image).objectFit).toBe('contain');
  card.element().focus();
  await userEvent.keyboard('{Tab}');
  const info = page.getByRole('button', { name: 'Generation details for Published video 1', exact: true });
  await expect.element(info).toHaveFocus();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('9:16');
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  expect(feedRequests).toHaveLength(1);
  expect(document.querySelectorAll('[aria-label="Play Published video 1"]')).toHaveLength(1);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});

it.each([1, 2])('keeps a visible shimmer until the thumbnail is decoded for a feed of %i', async (count) => {
  await page.viewport(900, 800);
  let finishDecode;
  const decoding = new Promise(resolve => { finishDecode = resolve; });
  const decode = vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(() => decoding);
  window.fetch.mockImplementation(async (input, options) => {
    if (!String(input).includes('/publication?')) return nativeFetch.call(window, input, options);
    return Response.json({ items: videos(1, count), hasMore: false });
  });
  try {
    mount('dark');
    const button = page.getByRole('button', { name: 'Play Published video 1', exact: true });
    await expect.element(button).toBeVisible();
    const card = button.element();
    card.scrollIntoView({ block: 'center' });
    const thumb = card.querySelector('.create-publication-thumbnail');
    const placeholder = thumb.querySelector('.create-publication-placeholder');
    const rect = thumb.getBoundingClientRect();
    await waitFor(() => expect(decode).toHaveBeenCalled());
    expect(thumb.dataset.state).toBe('loading');
    expect(getComputedStyle(placeholder).visibility).toBe('visible');
    expect(getComputedStyle(placeholder, '::after').animationName).toBe('create-gallery-shimmer');
    expect(placeholder.getBoundingClientRect().width).toBeCloseTo(rect.width, 2);
    expect(placeholder.getBoundingClientRect().height).toBeCloseTo(rect.height, 2);
    finishDecode();
    await waitFor(() => expect(getComputedStyle(placeholder).visibility).toBe('hidden'));
    expect(thumb.dataset.state).toBe('ready');
    expect(thumb.getBoundingClientRect().width).toBeCloseTo(rect.width, 2);
    expect(thumb.getBoundingClientRect().height).toBeCloseTo(rect.height, 2);
  } finally {
    finishDecode();
    decode.mockRestore();
  }
});

it('shows a responsive skeleton during a slow feed without blocking the composer', async () => {
  await page.viewport(375, 812);
  let finishFeed;
  window.fetch.mockImplementation((input, options) => {
    if (!String(input).includes('/publication?')) return nativeFetch.call(window, input, options);
    feedRequests.push(String(input));
    return new Promise((resolve) => { finishFeed = resolve; });
  });
  mount('light');
  const loading = page.getByRole('status', { name: 'Loading videos...', exact: true });
  await expect.element(loading).toBeVisible();
  await page.getByRole('textbox', { name: 'Describe your video', exact: true }).fill('A city at golden hour');
  await expect.element(page.getByRole('button', { name: 'Create video', exact: true })).toBeEnabled();
  await waitFor(() => expect(feedRequests).toHaveLength(1));
  expect(loading.element().querySelectorAll('video, img')).toHaveLength(0);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  finishFeed(new Response(JSON.stringify({ items: videos(1, 4), hasMore: false }), { headers: { 'Content-Type': 'application/json' } }));
  await expect.element(page.getByRole('button', { name: 'Play Published video 1', exact: true })).toBeVisible();
  await expect.element(loading).not.toBeInTheDocument();
});


for (const scenario of ['empty', 'hidden-only', 'missing endpoint', 'network failure', 'malformed']) {
  it(`keeps the composer usable and omits the gallery for an initial ${scenario} feed`, async () => {
    await page.viewport(375, 812);
    window.fetch.mockImplementation((input, options) => {
      if (!String(input).includes('/publication?')) return nativeFetch.call(window, input, options);
      feedRequests.push(String(input));
      if (scenario === 'network failure') return Promise.reject(new TypeError('Offline'));
      if (scenario === 'missing endpoint') return Promise.resolve(new Response('', { status: 404 }));
      const items = scenario === 'hidden-only' ? videos(1, 2).map((item) => ({ ...item, isHidden: true })) : scenario === 'malformed' ? 'invalid' : [];
      return Promise.resolve(new Response(JSON.stringify({ items, hasMore: false }), { headers: { 'Content-Type': 'application/json' } }));
    });
    const view = mount('dark');
    const prompt = page.getByRole('textbox', { name: 'Describe your video', exact: true });
    await prompt.fill('A story to create without gallery content');
    await waitFor(() => expect(feedRequests).toHaveLength(1));
    expect(new URL(feedRequests[0], window.location.origin).search).toBe('?limit=32&sort=recommended&videoModel=HAPPYHORSEI2V');
    await expect.element(page.getByRole('button', { name: 'Create video', exact: true })).toBeEnabled();
    await expect.element(page.getByRole('heading', { name: 'Made with Samsar', exact: true })).not.toBeInTheDocument();
    expect(view.container.querySelector('[aria-roledescription="carousel"]')).toBeNull();
    expect(view.container.querySelectorAll('video')).toHaveLength(0);
    await expect.element(page.getByRole('group', { name: 'Published videos', exact: true })).not.toBeInTheDocument();
    expect([...view.container.querySelectorAll('img')].some(image => image.src === posterUrl)).toBe(false);
    expect(view.container.textContent).not.toContain('Loading videos...');
    expect(view.container.textContent).not.toContain('Unable to load videos.');
    expect(view.container.textContent).not.toContain('No published videos yet.');
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });
}
