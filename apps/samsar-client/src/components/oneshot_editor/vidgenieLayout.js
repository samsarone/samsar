// Shared by the hydrated view and its loading placeholders.
export const VIDGENIE_PAGE_CLASS = 'vidgenie-page-shell workspace-page mx-auto w-full max-w-6xl px-3 pb-6 pt-[calc(var(--app-nav-height)+var(--workspace-inset))] sm:px-6';
export const VIDGENIE_EDITOR_CLASS = 'vidgenie-editor-shell relative mx-auto w-full min-w-0';
export const VIDGENIE_CARD_CLASS = 'vidgenie-editor-card relative flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-4 text-fg shadow-sm sm:p-6';

const previewFrames = {
  '16:9': { shape: 'landscape', aspectRatio: '16 / 9', width: 'min(100%, calc(100vw - 48px), 640px)', maxHeight: 'min(44dvh, 360px)' },
  '9:16': { shape: 'portrait', aspectRatio: '9 / 16', width: 'min(100%, 31.5dvh, 292px)', maxHeight: 'min(56dvh, 520px)' },
  '1:1': { shape: 'square', aspectRatio: '1 / 1', width: 'min(100%, 48dvh, 420px)', maxHeight: 'min(48dvh, 420px)' },
};

export function getVidgeniePreviewFrameClass(aspectRatio) {
  const frame = previewFrames[aspectRatio] || previewFrames['16:9'];
  return `vidgenie-preview-frame vidgenie-preview-frame-${frame.shape}`;
}

export function getVidgeniePreviewFrameStyle(aspectRatio) {
  const { aspectRatio: ratio, width, maxHeight } = previewFrames[aspectRatio] || previewFrames['16:9'];
  return { aspectRatio: ratio, width, maxHeight, maxWidth: '100%' };
}
