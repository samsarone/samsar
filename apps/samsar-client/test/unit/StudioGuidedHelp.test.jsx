import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import VideoCanvasOverlay from '../../src/components/video/editor/overlay/VideoCanvasOverlay.jsx';

vi.mock('../../src/contexts/UserContext.jsx', () => ({ useUser: () => ({ user: { _id: 'owner' } }) }));
vi.mock('../../src/contexts/ColorMode.jsx', () => ({ useColorMode: () => ({ colorMode: 'light' }) }));

it('points at the active canvas controls when switching from images to video', () => {
  const { container } = render(
    <VideoCanvasOverlay
      activeItemList={[]}
      aspectRatio="16:9"
      promptText=""
      videoPromptText=""
      selectedGenerationModel="GPTIMAGE2.6"
      selectedVideoGenerationModel="SORA2"
      setSelectedGenerationModel={vi.fn()}
      setSelectedVideoGenerationModel={vi.fn()}
      currentLayer={{ _id: 'scene' }}
    />
  );
  const imagePrompt = screen.getByRole('textbox');
  const videoTab = screen.getByRole('button', { name: 'Generate Video' });
  expect(imagePrompt).toHaveAttribute('data-help-target', 'studio-image-prompt');
  expect(videoTab).toHaveAttribute('data-help-target', 'studio-video-tools');
  expect(container.querySelector('[data-help-target="studio-video-duration"]')).toBeNull();

  fireEvent.click(videoTab);
  expect(imagePrompt).not.toBeInTheDocument();
  expect(videoTab).not.toHaveAttribute('data-help-target');
  const selector = container.querySelector('[data-help-target="studio-video-model"] select');
  expect(selector).toBeVisible();
  expect(container.querySelector('select[data-help-target="studio-video-duration"]')).toBeVisible();
});
