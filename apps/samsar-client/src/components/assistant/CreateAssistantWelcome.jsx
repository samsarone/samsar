import { useEffect } from 'react';
import { useAssistantSuggestion } from './useAssistantSuggestion.js';
import { MdClose } from 'react-icons/md';
import { translateText as uiText } from '../../utils/localization.js';

export function useCreateAssistantWelcome(ownerKey) {
  const { offer, markShown, dismiss } = useAssistantSuggestion(ownerKey, { allowFirstUse: true, capIdlePerTab: false });
  useEffect(() => { if (offer) markShown(); }, [offer, markShown]);
  return { showWelcome: Boolean(offer), idle: offer === 'idle', dismissWelcome: dismiss };
}

export function createWelcomeText(hasDraft) {
  return hasDraft
    ? uiText('Welcome! I can help refine your prompt to fit your video settings.')
    : uiText('Welcome! Tell me your video idea and I can help you shape the prompt.');
}

export default function CreateAssistantWelcome({ hasDraft, guest, loginHref, onDismiss, onOpen }) {
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape') onDismiss(); }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);
  return <aside aria-label={uiText('Assistant')} className="absolute bottom-full right-0 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line-strong bg-surface p-4 text-left text-fg shadow-lg">
    <button type="button" onClick={onDismiss} aria-label={uiText('Dismiss')} className="absolute end-1 top-1 inline-flex size-10 items-center justify-center rounded-full text-fg-secondary hover:bg-surface-hover focus-visible:outline-2">
      <MdClose aria-hidden="true" />
    </button>
    <p role="status" className="pe-5 text-sm leading-5">{createWelcomeText(hasDraft)}</p>
    {guest
      ? <a href={loginHref} className="mt-2 inline-flex min-h-9 items-center font-semibold text-sm text-fg underline">{uiText('Sign in to chat')}</a>
      : <button type="button" onClick={onOpen} className="mt-2 inline-flex min-h-9 items-center font-semibold text-sm text-fg underline">{uiText('Open assistant')}</button>}
  </aside>;
}
