import { useState } from 'react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { CREATE_ASPECT_RATIOS } from '../../utils/generationDefaults.mjs';
import { supportsInferenceEffort } from '../../utils/inferenceModelChoices.mjs';
import { translateText as t } from '../../utils/localization.js';

const formats = { '16:9': 'Landscape', '9:16': 'Portrait', '1:1': 'Square' };
const selectClass = 'app-field mt-1 min-h-11 w-full rounded-lg border border-control-border bg-surface-raised px-3 text-sm text-fg focus-visible:ring-2 focus-visible:ring-focus';

export default function VideoOptionsDialog({ settings, modelFields, onApply, onClose, children }) {
  const [draft, setDraft] = useState(settings);
  const select = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  const selected = modelFields.map(field => field.options.find(option => option.value === draft[field.key]));
  const supportsRatio = ratio => selected.every(option => !option?.supportedAspectRatios || option.supportedAspectRatios.includes(ratio));
  const valid = selected.every(Boolean) && supportsRatio(draft.aspectRatio);
  return <Dialog open onClose={onClose} className="fixed inset-0 z-[11060]">
    <div className="fixed inset-0 bg-black/55" aria-hidden="true" />
    <div className="fixed inset-0 flex items-center justify-center p-3">
      <DialogPanel className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface p-5 text-start text-fg shadow-xl sm:p-6">
        <DialogTitle className="mb-4 text-xl font-semibold">{t('Video options')}</DialogTitle>
        <fieldset className="mb-5">
          <legend className="mb-2 text-sm font-semibold">{t('Aspect ratio')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {CREATE_ASPECT_RATIOS.map(ratio => <label key={ratio} className="relative">
              <input className="peer sr-only" type="radio" name="video-format" data-autofocus={draft.aspectRatio === ratio || undefined} aria-label={t(formats[ratio]) + ' ' + ratio} checked={draft.aspectRatio === ratio}
                disabled={!supportsRatio(ratio)} onChange={() => select('aspectRatio', ratio)} />
              <span className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-control-border px-1 py-2 text-sm peer-checked:border-accent peer-checked:bg-surface-hover peer-checked:font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-focus peer-disabled:cursor-not-allowed peer-disabled:opacity-40">
                <span className="flex h-5 items-center" aria-hidden="true"><span className="block max-h-5 rounded-sm border-2 border-current" style={{height: ratio === '16:9' ? 13 : 20, aspectRatio: ratio.replace(':', ' / ')}} /></span>
                <span>{t(formats[ratio])}</span><span className="text-xs tabular-nums text-fg-secondary">{ratio}</span>
              </span>
            </label>)}
          </div>
        </fieldset>
        {modelFields.map(({ key, label, options }) => <label className="mb-3 block text-sm font-semibold" key={key}>{label}
          <select className={selectClass} value={draft[key]} onChange={event => select(key, event.target.value)}>
            {!options.some(option => option.value === draft[key]) && <option value={draft[key]} disabled>{draft[key]} · {t('Unavailable')}</option>}
            {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>)}
        {draft.inferenceEffort !== undefined && supportsInferenceEffort(draft.inferenceModel) && <label className="mb-3 block text-sm font-semibold">{t('Reasoning effort')}
          <select className={selectClass} value={draft.inferenceEffort} onChange={event => select('inferenceEffort', event.target.value)}>
            <option value="high">{t('High')}</option>
            <option value="xhigh">{t('Extra high')}</option>
          </select>
        </label>}
        {!supportsRatio(draft.aspectRatio) && <p role="status" className="text-sm text-fg-secondary">{t('Choose an aspect ratio supported by both the image and video model.')}</p>}
        {children}
        <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4 text-sm font-semibold">
          <button type="button" className="min-h-11 rounded-lg px-4 hover:bg-surface-hover" onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="min-h-11 rounded-lg bg-accent px-4 text-on-accent disabled:opacity-50" disabled={!valid} onClick={() => onApply(draft)}>{t('Apply')}</button>
        </div>
      </DialogPanel>
    </div>
  </Dialog>;
}
