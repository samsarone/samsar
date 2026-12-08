import { SUPPORTED_LANGUAGES } from '../../constants/supportedLanguages.js';
import { translateText as uiText } from '../../utils/localization.js';

export default function CreateSubtitleSettings({ defaults, onChange, available }) {
  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface-muted px-4 py-2">
      <label className="flex min-h-10 items-center gap-3 text-sm text-fg">
        <input type="checkbox" checked={defaults.enableSubtitles} disabled={!available}
          onChange={(event) => onChange('enableSubtitles', event.target.checked)} className="size-4 accent-accent" />
        {uiText('Enable subtitles')}
      </label>
      {!available && <p className="pb-2 text-sm text-fg-muted">{uiText('OpenAI or Samsar configuration is required to generate subtitles.')}</p>}
      {available && defaults.enableSubtitles && (
        <label className="block space-y-2 pb-2 text-sm font-medium text-fg-secondary">
          <span>{uiText('Subtitle language')}</span>
          <select className="app-field block min-h-11 w-full rounded-lg border border-line px-3 text-sm sm:max-w-xs"
            value={defaults.subtitleLanguage} onChange={(event) => onChange('subtitleLanguage', event.target.value)}>
            <option value="">{uiText('Same as audio')}</option>
            {SUPPORTED_LANGUAGES.map(({ code, name }) => <option key={code} value={code}>{uiText(name)}</option>)}
            {defaults.subtitleLanguage && !SUPPORTED_LANGUAGES.some(({ code }) => code === defaults.subtitleLanguage) &&
              <option value={defaults.subtitleLanguage}>{defaults.subtitleLanguage}</option>}
          </select>
        </label>
      )}
    </div>
  );
}
