import { useCallback, useEffect, useRef, useState } from 'react';

const idleDelay = 5 * 60 * 1000;
const firstUseDelay = 800;
const activityEvents = ['pointermove', 'pointerdown', 'keydown', 'input', 'scroll'];
const composerEvents = ['input', 'change', 'click'];
const unavailableStorage = new Map();

function readFlag(storage, key, version) {
  if (unavailableStorage.has(key)) return unavailableStorage.get(key) === version;
  try { return window[storage].getItem(key) === version; }
  catch { return false; }
}

function writeFlag(storage, key, version) {
  try {
    window[storage].setItem(key, version);
    unavailableStorage.delete(key);
  }
  catch { unavailableStorage.set(key, version); }
}

// Eligibility and presentation are separate. A covered or focused control can
// defer the initial offer without using up this tab's idle suggestion.
export function useAssistantSuggestion(owner, { allowFirstUse = false, replay = 0, capIdlePerTab = true } = {}) {
  const active = useRef(null);
  const [pending, setPending] = useState(null);
  const markShown = useCallback(() => active.current?.acknowledge(false), []);
  const dismiss = useCallback(() => active.current?.acknowledge(true), []);

  useEffect(() => {
    setPending(null);
    if (!owner) return;
    const firstKey = 'samsarCreateAssistantWelcomed:' + owner;
    const tabKey = 'samsarAssistantSuggested:' + owner;
    const version = replay ? 'restart:' + replay : '1';
    let canWelcome = allowFirstUse && !readFlag('localStorage', firstKey, version);
    let stopped = capIdlePerTab && readFlag('sessionStorage', tabKey, version);
    let offer = null;
    let lastActivity = Date.now();
    let lastComposerUse = 0;
    let idleTimer;
    let firstTimer;

    function clearTimers() {
      clearTimeout(idleTimer);
      clearTimeout(firstTimer);
      idleTimer = firstTimer = undefined;
    }
    function publish(kind) {
      offer = kind;
      setPending(kind ? { owner, replay, kind } : null);
    }
    function acknowledge(close) {
      if (!close && (!offer || stopped)) return;
      stopped = true;
      clearTimers();
      if (allowFirstUse || close) writeFlag('localStorage', firstKey, version);
      if (capIdlePerTab) writeFlag('sessionStorage', tabKey, version);
      if (close && offer) publish(null);
    }
    active.current = { acknowledge };

    function canOffer() {
      return !stopped && !document.hidden && !document.querySelector('[role="dialog"]:not([aria-hidden="true"]), dialog[open]');
    }
    function checkIdle() {
      idleTimer = undefined;
      if (stopped || document.hidden) return;
      const remaining = idleDelay - (Date.now() - lastActivity);
      if (remaining > 0) idleTimer = setTimeout(checkIdle, remaining);
      else if (canOffer()) publish('idle');
      else idleTimer = setTimeout(checkIdle, idleDelay);
    }
    function activity(event) {
      if (document.hidden) return;
      if (stopped) {
        // Leave the suggestion in place while aiming at it or tabbing to it.
        if (offer && capIdlePerTab && event && event.type !== 'pointermove' && event.key !== 'Tab' &&
          !event.target?.closest?.('[data-guided-help-popover], [data-help-target="assistant-launcher"]')) publish(null);
        return;
      }
      lastActivity = Date.now();
      // A pending idle offer might still be waiting for the overlay to be free.
      if (offer === 'idle') publish(null);
      if (idleTimer === undefined) idleTimer = setTimeout(checkIdle, idleDelay);
    }
    function checkComposer() {
      firstTimer = undefined;
      if (!canWelcome || !canOffer()) return;
      const remaining = firstUseDelay - (Date.now() - lastComposerUse);
      if (remaining > 0) firstTimer = setTimeout(checkComposer, remaining);
      else {
        canWelcome = false;
        publish('first-use');
      }
    }
    function composerUse(event) {
      if (!canWelcome || stopped || document.hidden) return;
      if (!event.target?.closest?.('[data-create-composer]') || event.target.closest('[type="submit"]')) return;
      lastComposerUse = Date.now();
      if (firstTimer === undefined) firstTimer = setTimeout(checkComposer, firstUseDelay);
    }
    function visibilityChanged() {
      clearTimers();
      if (!document.hidden) {
        activity();
      } else if (!stopped && offer) {
        if (offer === 'first-use') canWelcome = true;
        publish(null);
      }
    }
    if (!stopped) {
      activity();
      for (const event of activityEvents) window.addEventListener(event, activity, { capture: true, passive: true });
      if (canWelcome) for (const event of composerEvents) document.addEventListener(event, composerUse);
      document.addEventListener('visibilitychange', visibilityChanged);
    }
    return () => {
      clearTimers();
      active.current = null;
      for (const event of activityEvents) window.removeEventListener(event, activity, true);
      for (const event of composerEvents) document.removeEventListener(event, composerUse);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [owner, allowFirstUse, replay, capIdlePerTab]);

  const offer = pending && pending.owner === owner && pending.replay === replay ? pending.kind : null;
  return { offer, markShown, dismiss };
}
