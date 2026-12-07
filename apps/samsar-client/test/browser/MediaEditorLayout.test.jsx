import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import axios from 'axios';
import ImageStudioHome from '../../src/components/image/ImageStudioHome.jsx';
import AudioStudioHome from '../../src/components/audio/AudioStudioHome.jsx';
import { ColorModeProvider } from '../../src/contexts/ColorMode.jsx';
import { NavCanvasControlProvider } from '../../src/contexts/NavCanvasControlContext.jsx';
import '../../src/index.css';

const owner = vi.hoisted(() => ({ _id: 'layout-owner', generationCredits: 1000 }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({
  useUser: () => ({ user: owner, userFetching: false, userInitiated: true }),
}));
vi.mock('../../src/utils/web.jsx', async original => ({
  ...await original(), getHeaders: () => ({ headers: { Authorization: 'test' } }),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

function mount(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ColorModeProvider><NavCanvasControlProvider><Routes>
        <Route path="/image/studio/:id" element={<ImageStudioHome />} />
        <Route path="/audio/studio" element={<AudioStudioHome />} />
      </Routes></NavCanvasControlProvider></ColorModeProvider>
    </MemoryRouter>
  );
}

function expectPaneWithinViewport(pane) {
  const box = pane.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  expect(box.top).toBeGreaterThanOrEqual(document.querySelector('[data-app-top-nav]').getBoundingClientRect().bottom);
  expect(box.right).toBeLessThanOrEqual(innerWidth);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight);
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
}

it.each([
  ['1:1', 1024, 1024], ['16:9', 1792, 1024], ['9:16', 1024, 1792], ['21:9', 1500, 401],
])('centers a %s image canvas through resize, zoom, and reset', async (aspectRatio, width, height) => {
  axios.get.mockResolvedValue({ data: {
    _id: 'layout', aspectRatio, canvasDimensions: { width, height },
    layers: [{ _id: 'layer', imageSession: { activeItemList: [] } }],
  } });
  await page.viewport(1280, 800);
  mount('/image/studio/layout');
  const workspace = document.querySelector('[data-image-workspace]');
  const checkFit = () => waitFor(() => {
    const stage = document.querySelector('#samsar-konva-stage').getBoundingClientRect();
    const bounds = workspace.getBoundingClientRect();
    const scale = Math.min(workspace.clientWidth / width, workspace.clientHeight / height, 1);
    expect(Math.abs(stage.width - width * scale)).toBeLessThanOrEqual(1);
    expect(Math.abs(stage.height - height * scale)).toBeLessThanOrEqual(1);
    expect(Math.abs(stage.left + stage.width / 2 - bounds.left - bounds.width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(stage.top + stage.height / 2 - bounds.top - bounds.height / 2)).toBeLessThanOrEqual(1);
    expect(workspace.scrollHeight).toBeLessThanOrEqual(workspace.clientHeight + 1);
    expectPaneWithinViewport(workspace);
    expectPaneWithinViewport(document.querySelector('.media-editor-tools'));
  });
  await checkFit();
  await page.viewport(375, 812);
  await checkFit();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await waitFor(() => {
    expect(workspace.scrollWidth > workspace.clientWidth || workspace.scrollHeight > workspace.clientHeight).toBe(true);
  });
  workspace.scrollTo(workspace.scrollWidth, workspace.scrollHeight);
  await page.getByRole('button', { name: 'Reset zoom', exact: true }).click();
  await checkFit();
  expect(workspace.scrollLeft).toBe(0);
  expect(workspace.scrollTop).toBe(0);
});

it.each([320, 768, 1280])('keeps the audio library and both editing modes reachable at %i px', async width => {
  await page.viewport(width, 800);
  axios.get.mockResolvedValue({ data: { items: [], categoryCounts: {}, totalItems: 0 } });
  mount('/audio/studio');
  const library = document.querySelector('main');
  const tools = document.querySelector('.media-editor-tools');
  expectPaneWithinViewport(library);
  expectPaneWithinViewport(tools);
  await page.getByRole('button', { name: 'Join Audio', exact: true }).click();
  await expect.element(page.getByLabelText(/Output title/)).toBeVisible();
  expectPaneWithinViewport(tools);
  await page.getByRole('button', { name: 'Generate audio', exact: true }).click();
  await expect.element(page.getByLabelText('Audio type', { exact: true })).toBeVisible();
});
