import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { useAlertDialog } from '../../contexts/AlertDialogContext.jsx';
import { useAssistantSuggestion } from '../assistant/useAssistantSuggestion.js';
import { getHelpBillingPath, subscribeToCreditRejections } from './creditEvents.js';
import { labels, stepsFor } from './guides.js';
import HelpPopover from './HelpPopover.jsx';
import useHelpSurface from './useHelpSurface.js';

export default function GuidedHelpLayer({ pathname, user, seen, replay, markSeen, hide }) {
  const navigate = useNavigate();
  const language = useUiLanguage();
  const copy = labels[language] || labels.en;
  const { isAlertDialogOpen } = useAlertDialog();
  const surface = useHelpSurface();
  const [ready, setReady] = useState(false);
  const [pinned, setPinned] = useState(null);
  const [rejection, setRejection] = useState(null);
  const steps = useMemo(() => stepsFor(pathname, user), [pathname, user]);
  const assistant = steps.length ? surface.targets.get('assistant-launcher') : null;
  const { offer, markShown, dismiss } = useAssistantSuggestion(assistant ? user?._id || 'guest' : null, {
    allowFirstUse: pathname === '/create', replay,
  });

  useEffect(() => {
    // Let the route settle before introducing its first control.
    const timer = setTimeout(() => setReady(true), 800);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!user?._id || pathname === '/create') return;
    let timer;
    const unsubscribe = subscribeToCreditRejections(() => {
      setRejection({ balance: user.generationCredits });
      clearTimeout(timer);
      timer = setTimeout(() => setRejection(null), 30000);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [user?._id, user?.generationCredits, pathname]);

  const available = steps.filter(({ target }) =>
    surface.targets.has(target) && (target === pinned || !seen.includes(target))
  );
  const current = available[0];
  const paused = !ready || surface.paused || isAlertDialogOpen;
  const credit = Boolean(user?._id && (surface.creditBlocked || (rejection && rejection.balance === user.generationCredits)));
  const suggestAssistant = assistant && (offer === 'idle' || (offer === 'first-use' && !current && !surface.editing));
  let id = null;
  if (!paused && !credit) {
    if (suggestAssistant) id = 'assistant-ideas';
    else if (!surface.editing) id = current?.target;
  }

  // Remember the introduction when shown. Pin it on this visit so writing
  // progress does not immediately replace the hint the user is reading.
  const rememberTip = useCallback(() => {
    if (id === 'assistant-ideas') markShown();
    else if (id) {
      setPinned(id);
      markSeen(id);
    }
  }, [id, markSeen, markShown]);
  useEffect(() => {
    function acknowledge(event) {
      const target = event.target?.closest?.('[data-help-target]')?.dataset.helpTarget;
      if (target === 'assistant-launcher') {
        dismiss();
      } else if (target) {
        setPinned(null);
      }
    }
    document.addEventListener('click', acknowledge, true);
    document.addEventListener('input', acknowledge, true);
    return () => {
      document.removeEventListener('click', acknowledge, true);
      document.removeEventListener('input', acknowledge, true);
    };
  }, [dismiss]);

  if (paused) return null;
  if (credit) {
    // The blocked control can be below the fold, especially on mobile.
    const anchor = surface.blockedControl || surface.targets.get('credit-balance');
    return <HelpPopover anchor={anchor} unanchored={!anchor} text={copy.credits}
      actionLabel={copy.billing} onAction={() => navigate(getHelpBillingPath(user))}
      dismissLabel={copy.hide} onDismiss={hide} />;
  }
  if (id === 'assistant-ideas') {
    return <HelpPopover anchor={assistant} text={copy.ideas} actionLabel={copy.assistant}
      onVisible={rememberTip} onAction={() => assistant.click()} dismissLabel={copy.hide} onDismiss={hide} />;
  }
  if (!id) return null;
  const hasNext = available.length > 1;
  return <HelpPopover anchor={surface.targets.get(id)} text={current[language] || current.en}
    onVisible={rememberTip} actionLabel={hasNext ? copy.next : copy.done} onAction={() => setPinned(null)}
    dismissLabel={copy.hide} onDismiss={hide} />;
}
