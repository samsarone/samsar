import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import AudioStudioHome from '../../src/components/audio/AudioStudioHome.jsx';
import ImageStudioHome from '../../src/components/image/ImageStudioHome.jsx';
import { GuidedHelpProvider } from '../../src/components/guidedHelp/GuidedHelpContext.jsx';
import { audioSteps, imageSteps } from '../../src/components/guidedHelp/editors.js';
import { ColorModeProvider } from '../../src/contexts/ColorMode.jsx';
import { NavCanvasControlProvider } from '../../src/contexts/NavCanvasControlContext.jsx';
import { setUiLanguage } from '../../src/utils/localization.js';
import '../../src/index.css';

const owner = vi.hoisted(() => ({ _id: 'tutorial-owner', generationCredits: 1000 }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({
  useUser: () => ({ user: owner, userInitiated: true, userFetching: false }),
}));
vi.mock('../../src/utils/web.jsx', async (original) => ({
  ...await original(), getHeaders: () => ({ headers: { Authorization: 'test' } }),
}));
vi.mock('axios', () => ({ default: {
  get: vi.fn(async url => ({ data: url.includes('/image_sessions/session_details')
    ? { _id: 'project', aspectRatio: '1:1', layers: [{ _id: 'layer', imageSession: { activeItemList: [] } }] }
    : { items: [], categoryCounts: {}, totalPages: 1, totalItems: 0 } })),
  post: vi.fn(),
} }));
vi.mock('../../src/components/video/editor/VideoCanvasContainer.jsx', () => ({ default: () => null }));

afterEach(() => setUiLanguage('en'));

it.each([
  { path: '/image/studio/project', width: 1280, height: 800, locale: 'ja', steps: imageSteps },
  { path: '/audio/studio', width: 390, height: 844, locale: 'th', steps: audioSteps },
])('keeps $path tips readable and leaves its controls usable at $width px', async ({ path, width, height, locale, steps }) => {
  await page.viewport(width, height);
  setUiLanguage(locale);
  render(
    <MemoryRouter initialEntries={[path]}>
      <ColorModeProvider><NavCanvasControlProvider><GuidedHelpProvider>
        <Routes>
          <Route path="/image/studio/:id" element={<ImageStudioHome />} />
          <Route path="/audio/studio" element={<AudioStudioHome />} />
        </Routes>
      </GuidedHelpProvider></NavCanvasControlProvider></ColorModeProvider>
    </MemoryRouter>
  );

  await waitFor(() => {
    const tip = document.querySelector('[data-guided-help-popover]');
    expect(tip).toBeVisible();
    expect(steps.some(step => tip.textContent.includes(step[locale]))).toBe(true);
    const bounds = tip.getBoundingClientRect();
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width + 1);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(height + 1);
    const described = document.querySelector(`[aria-describedby~="${tip.getAttribute('aria-labelledby')}"]`);
    const anchor = described?.closest('[data-help-target]');
    expect(anchor).toBeVisible();
    const box = anchor.getBoundingClientRect();
    const centerX = (Math.max(0, box.left) + Math.min(width, box.right)) / 2;
    const top = Math.max(0, box.top);
    const bottom = Math.min(height, box.bottom);
    expect([top + 1, (top + bottom) / 2, bottom - 1].some(y =>
      anchor.contains(document.elementFromPoint(centerX, y))
    )).toBe(true);
  }, { timeout: 6000 });

  await userEvent.click(document.querySelector('[data-guided-help-popover] button[aria-label]'));
  await waitFor(() => expect(document.querySelector('[data-guided-help-popover]')).toBeNull());
  const input = document.querySelector(path === '/audio/studio' ? '#audio-generation-prompt' : '[data-help-target="image-prompt"]');
  await userEvent.click(input);
  await userEvent.type(input, 'Soft rain');
  expect(input).toHaveFocus();
  expect(input).toHaveValue('Soft rain');
});
