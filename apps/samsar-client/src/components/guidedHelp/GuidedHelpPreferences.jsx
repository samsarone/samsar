import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';
import { useGuidedHelp } from './GuidedHelpContext';

export default function GuidedHelpPreferences() {
  useUiLanguage();
  const { enabled, setEnabled, resetGuides } = useGuidedHelp();

  return (
    <div data-help-target="settings-help" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-current/20 px-3 py-1.5">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="h-4 w-4 accent-rose-500"
        />
        {uiText('Show page tips')}
      </label>
      {enabled && (
        <button
          type="button"
          onClick={resetGuides}
          className="min-h-11 rounded px-2 text-sm underline decoration-current/40 underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2"
        >
          {uiText('Restart all tips')}
        </button>
      )}
    </div>
  );
}
