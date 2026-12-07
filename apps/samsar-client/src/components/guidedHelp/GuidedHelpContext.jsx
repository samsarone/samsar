import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext.jsx';

// An unavailable optional guide chunk must not interrupt the editor.
const GuidedHelpLayer = lazy(() => import('./GuidedHelpLayer.jsx').catch(() => ({ default: () => null })));
const defaults = { enabled: true, seen: [], replay: 0 };
const HelpContext = createContext({ enabled: true, setEnabled() {}, resetGuides() {} });

function preferencesFor(key) {
  let snapshot = defaults;
  let memoryOnly = false;
  const listeners = new Set();

  function read() {
    if (memoryOnly) return;
    try {
      const stored = JSON.parse(localStorage.getItem(key));
      snapshot = stored ? {
        enabled: stored.enabled !== false,
        replay: Number(stored.replay) || 0,
        seen: Array.isArray(stored.seen) ? stored.seen.filter(id => typeof id === 'string') : [],
      } : defaults;
    } catch { /* Retain this visit's settings if browser storage is unavailable. */ }
  }
  read();

  function sync(event) {
    if (event.key !== key && event.key !== null) return;
    read();
    listeners.forEach(listener => listener());
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!listeners.size) window.addEventListener('storage', sync);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) window.removeEventListener('storage', sync);
      };
    },
    update(change) {
      read();
      snapshot = change(snapshot);
      try { localStorage.setItem(key, JSON.stringify(snapshot)); }
      catch { memoryOnly = true; }
      listeners.forEach(listener => listener());
    },
  };
}

export function GuidedHelpProvider({ children }) {
  const { user, userInitiated, userLoadFailed } = useUser();
  const location = useLocation();
  const owner = user?._id ? 'user:' + user._id : 'guest';
  const store = useMemo(() => preferencesFor('samsar.guidedHelp.v1:' + owner), [owner]);
  const prefs = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const setEnabled = useCallback(enabled => store.update(current => ({ ...current, enabled })), [store]);
  const resetGuides = useCallback(() => store.update(current => ({ ...defaults, replay: current.replay + 1 })), [store]);
  const markSeen = useCallback(id => {
    if (!store.getSnapshot().seen.includes(id)) {
      store.update(current => ({ ...current, seen: [...new Set([...current.seen, id])] }));
    }
  }, [store]);
  const controls = useMemo(() => ({ enabled: prefs.enabled, setEnabled, resetGuides }), [prefs.enabled, setEnabled, resetGuides]);

  return <HelpContext.Provider value={controls}>
    {children}
    {prefs.enabled && userInitiated !== false && !userLoadFailed && (
      <Suspense fallback={null}>
        <GuidedHelpLayer key={owner + '/' + location.key + '/' + prefs.replay} pathname={location.pathname} user={user}
          seen={prefs.seen} replay={prefs.replay} markSeen={markSeen} hide={() => setEnabled(false)} />
      </Suspense>
    )}
  </HelpContext.Provider>;
}

export const useGuidedHelp = () => useContext(HelpContext);
