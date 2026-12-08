import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useUser } from '../contexts/UserContext.jsx';
import { getHeaders } from '../utils/web.jsx';
import { resolveCreateDefaults } from '../utils/generationDefaults.mjs';
import { translateText as uiText } from '../utils/localization.js';

const api = import.meta.env.VITE_PROCESSOR_API || 'http://localhost:3002';
const guestKey = 'samsarGuestCreationDefaults';
const pendingWrites = new Map();

function readLocalDefaults(key) {
  try { return JSON.parse(localStorage.getItem(key) || '{}'); }
  catch { return {}; }
}

// Older VidGenie releases stored explicit selections without an account ID.
// Capture that browser's choices once for its first signed-in owner.
const legacyKey = 'samsarLegacyVidgenieDefaults';
function readLegacySnapshot(owner) {
  if (!owner) return null;
  try {
    const saved = localStorage.getItem(legacyKey);
    if (saved) return JSON.parse(saved);
    const values = {};
    for (const [field, storage] of Object.entries({
      duration: 'defaultVidGPTDuration', aspectRatio: 'defaultVidGPTAspectRatio',
      imageModel: 'defaultVidGPTImageGenerationModel', videoModel: 'defaultVIdGPTVideoGenerationModel',
      imageListVideoModel: 'defaultVidgenieImageListVideoGenerationModel',
    })) {
      const stored = localStorage.getItem(storage);
      if (stored) values[field] = field === 'duration' ? Number(stored) : stored;
    }
    return { owner, values };
  } catch { return null; }
}

export function useCreationPreferences(user, defaultTextModel, vidgenieMode) {
  const { applySavedCreateDefaults } = useUser();
  const [edit, setEdit] = useState(null);
  const sequence = useRef(0);
  const owner = user?._id || null;
  // External Studio accounts have no access to internal account settings.
  const localKey = user?.isExternalUser && owner ? `samsarExternalCreationDefaults:${owner}` : !owner ? guestKey : null;
  const current = edit?.owner === owner ? edit.fields : {};
  const localValues = {};
  for (const [field, selection] of Object.entries(current)) {
    if (!selection.failed) localValues[field] = selection.value;
  }
  const snapshot = useMemo(() => readLegacySnapshot(owner), [owner]);
  useEffect(() => {
    try {
      if (snapshot && !localStorage.getItem(legacyKey)) localStorage.setItem(legacyKey, JSON.stringify(snapshot));
    } catch { /* Browser storage may be unavailable. */ }
  }, [snapshot]);
  const { imageListVideoModel, ...legacy } = vidgenieMode && !user?.hasSavedCreateDefaults && snapshot?.owner === owner
    ? snapshot?.values || {} : {};
  if (vidgenieMode === 'I2V' && imageListVideoModel) legacy.videoModel = imageListVideoModel;
  const inherited = { ...user?.createDefaults, ...legacy, ...(localKey ? readLocalDefaults(localKey) : {}) };
  const defaults = resolveCreateDefaults({ ...user, createDefaults: { ...inherited, ...localValues } }, defaultTextModel);

  function savePreferences(changes) {
    const revision = ++sequence.current;
    const selections = Object.fromEntries(Object.entries(changes).map(([field, value]) => [field, { value, revision }]));
    setEdit((previous) => ({ owner, fields: { ...(previous?.owner === owner ? previous.fields : {}), ...selections } }));
    function finish(failed) {
      setEdit((previous) => {
        if (previous?.owner !== owner) return previous;
        const fields = { ...previous.fields };
        for (const field of Object.keys(changes)) {
          if (fields[field]?.revision !== revision) continue;
          if (failed) fields[field] = { ...fields[field], failed: true };
          else delete fields[field];
        }
        return { owner, fields };
      });
    }
    if (localKey) {
      try { localStorage.setItem(localKey, JSON.stringify({ ...readLocalDefaults(localKey), ...changes })); }
      catch { finish(true); }
      return;
    }
    // Capture these credentials at selection time. Later account switches and
    // rapid edits must never redirect or reorder a preference write.
    const headers = getHeaders();
    const previousWrite = pendingWrites.get(owner);
    const payload = previousWrite ? changes : { ...legacy, ...changes };
    const write = (previousWrite || Promise.resolve()).then(async () => {
      const { data } = await axios.put(`${api}/users/create_defaults`, { createDefaults: payload }, headers);
      if (!data?.createDefaults) throw new Error('Missing saved Create defaults');
      applySavedCreateDefaults?.(owner, data.createDefaults);
      if (applySavedCreateDefaults) finish(false);
    }).catch(() => finish(true)).finally(() => {
      if (pendingWrites.get(owner) === write) pendingWrites.delete(owner);
    });
    pendingWrites.set(owner, write);
  }
  const preferenceError = Object.values(current).some((selection) => selection.failed)
    ? uiText('Unable to save Create defaults. Please try again.') : '';
  return { defaults, savePreferences, preferenceError };
}
