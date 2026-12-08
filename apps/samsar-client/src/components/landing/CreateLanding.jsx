import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MdArrowForward, MdAspectRatio, MdCenterFocusStrong, MdCloseFullscreen, MdOutlineTune, MdOutlineSettings, MdSchedule, MdAccountBalanceWallet } from 'react-icons/md';
import VideoOptionsDialog from '../common/VideoOptionsDialog.jsx';
import { createModelFields } from './createModelFields.js';
import { FaSpinner } from 'react-icons/fa';
import axios from 'axios';
import { useCreationPreferences } from '../../hooks/useCreationPreferences.js';
import { useUser } from '../../contexts/UserContext.jsx';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { useDeploymentModelAvailability } from '../../hooks/useDeploymentModelAvailability.js';
import { useInferenceModelAvailability } from '../../hooks/useInferenceModelAvailability.js';
import { getHeaders } from '../../utils/web.jsx';
import { rememberSessionLoadingLayout } from '../../utils/sessionLoadingLayout.js';
import { externalRenderPath } from '../../utils/vidgenieRouting.js';
import { buildLoginPathForRedirect } from '../../utils/authRedirect.js';
import { CREATE_ASPECT_RATIOS, CREATE_DURATION_OPTIONS, CREATE_PROMPT_MAX_LENGTH, resolveDefaultTextModel } from '../../utils/generationDefaults.mjs';
import { supportsInferenceEffort } from '../../utils/inferenceModelChoices.mjs';
import { formatUiNumber, translateText as uiText } from '../../utils/localization.js';
import { resolveLanguageCode } from '../../constants/supportedLanguages.js';
import { IMAGE_GENERAITON_MODEL_TYPES, VIDEO_GENERATION_MODEL_TYPES } from '../../constants/Types.ts';
import { VIDEO_MODEL_PRICES } from '../../constants/ModelPrices.jsx';
import { getExpressVideoCreditsPerSecondForRateClass } from '../../constants/pricing/ExpressVideoPricingDistribution.js';
import { isProviderBilledVideoPricing } from '../../utils/videoModelAvailability.mjs';
import { VIDGENIE_EDITOR_CLASS, VIDGENIE_CARD_CLASS } from '../oneshot_editor/vidgenieLayout.js';
import VidgeniePageShell from '../oneshot_editor/VidgeniePageShell.jsx';
import { buildVidgenieLanguageFields } from '../oneshot_editor/vidgenieSubtitleLanguage.mjs';
import { IS_STANDALONE_DEPLOYMENT } from '../../utils/environment.jsx';
import { CreateComposerSkeleton } from './CreateLandingSkeleton.jsx';
import CreatePublishedGallerySkeleton from './CreatePublishedGallerySkeleton.jsx';
import GuidedHelpPreferences from '../guidedHelp/GuidedHelpPreferences.jsx';
import { getHelpBillingPath, isWalletShortfall } from '../guidedHelp/creditEvents.js';
import './createLanding.css';

const WorkspaceAssistant = lazy(() => import('../assistant/WorkspaceAssistant.jsx'));
const CreatePublishedGallery = lazy(() => import('./CreatePublishedGallery.jsx'));
const API_SERVER = import.meta.env.VITE_PROCESSOR_API || 'http://localhost:3002';
const DRAFT_KEY = 'samsarCreatePrompt';
const DRAFT_ID_KEY = 'samsarCreateDraftId';
const controlClass = 'create-control min-h-11 w-full cursor-pointer rounded-lg border border-control-border bg-surface-raised py-2 ps-8 pe-1 text-xs font-semibold text-fg outline-none hover:border-accent/70 focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50';
const controlLabelClass = 'pointer-events-none absolute inset-y-0 start-2.5 flex items-center text-fg-muted';
const quietActionClass = 'create-control inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs text-fg-muted hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9';

function newDraftId() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(DRAFT_ID_KEY, id); } catch { /* Keep this draft in memory. */ }
  return id;
}
function readDraftId() {
  try {
    const id = sessionStorage.getItem(DRAFT_ID_KEY);
    if (/^[a-f0-9]{24}$/.test(id)) return id;
  } catch { /* Storage is optional. */ }
  return newDraftId();
}
function readDraft() {
  try { return sessionStorage.getItem(DRAFT_KEY) || ''; } catch { return ''; }
}
function storeDraft(value) {
  try { sessionStorage.setItem(DRAFT_KEY, value); } catch { /* The form also works without storage. */ }
}
export default function CreateLanding() {
  const locale = useUiLanguage();
  const { user, userFetching, userInitiated } = useUser();
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState(readDraft);
  const [draftId, setDraftId] = useState(readDraftId);
  const [focused, setFocused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [creditRejection, setCreditRejection] = useState(null);
  const [renderSelections, setRenderSelections] = useState(null);
  const [editingOptions, setEditingOptions] = useState(false);
  const submissionRef = useRef(false);
  const previewPreloadRef = useRef(null);
  const promptRef = useRef(null);
  const deployment = useDeploymentModelAvailability();
  const inference = useInferenceModelAvailability();
  const { defaults, savePreferences, preferenceError } = useCreationPreferences(user, resolveDefaultTextModel(inference.modelValues));
  const isLoading = !userInitiated || userFetching || (Boolean(user?._id) && (deployment.isLoading || inference.isLoading));
  const isExternalUser = Boolean(user?.isExternalUser);
  const owner = user?._id ?? null;
  const defaultsPath = isExternalUser ? '/external/studio#settings'
    : owner ? '/account/settings/defaults' : buildLoginPathForRedirect('/account/settings/defaults');
  const renderOptions = renderSelections?.owner === owner ? renderSelections.values : {};
  const { inferenceModel, imageModel, videoModel, inferenceEffort } = { ...defaults, ...renderOptions };
  const duration = renderOptions.duration ?? defaults.duration;
  const aspectRatio = renderOptions.aspectRatio ?? defaults.aspectRatio;
  const canGenerateSubtitles = !(IS_STANDALONE_DEPLOYMENT || deployment.isStandaloneDeployment) || deployment.hasSubtitleGenerationCredentials === true;
  const enableSubtitles = canGenerateSubtitles && defaults.enableSubtitles;
  const providerBilled = IS_STANDALONE_DEPLOYMENT || deployment.isStandaloneDeployment || isProviderBilledVideoPricing(VIDEO_MODEL_PRICES.find((item) => item.key === videoModel));
  const rate = getExpressVideoCreditsPerSecondForRateClass(videoModel, isExternalUser ? 'studio' : 'vidgenie');
  const estimatedCredits = rate == null ? null : duration * rate;
  const language = resolveLanguageCode(user?.preferredLanguage);
  const usesHostedWallet = Boolean(user?._id) && !providerBilled;
  const balance = user?.generationCredits == null ? null : Number(user.generationCredits);
  // A render rejection may have a newer balance than the loaded profile.
  const rejection = usesHostedWallet && creditRejection?.userId === user._id && Object.is(creditRejection.profileBalance, balance)
    ? creditRejection : null;
  const rejectedForCredits = rejection?.duration === duration && rejection.videoModel === videoModel;
  const requiredCredits = rejectedForCredits && Number.isFinite(rejection.requiredCredits) ? rejection.requiredCredits : estimatedCredits;
  const availableCredits = Number.isFinite(rejection?.availableCredits) ? rejection.availableCredits : balance;
  const hasShortfall = usesHostedWallet && Number.isFinite(requiredCredits) && Number.isFinite(availableCredits) && availableCredits < requiredCredits;
  const aspectRatioSupported = (ratio) => [
    IMAGE_GENERAITON_MODEL_TYPES.find((model) => model.key === imageModel),
    VIDEO_GENERATION_MODEL_TYPES.find((model) => model.key === videoModel),
  ].every((model) => !model?.supportedAspectRatios?.length || model.supportedAspectRatios.includes(ratio));

  useEffect(() => {
    if (!focused) return undefined;
    function exitFocus(event) { if (event.key === 'Escape') setFocused(false); }
    window.addEventListener('keydown', exitFocus);
    return () => window.removeEventListener('keydown', exitFocus);
  }, [focused]);

  function changeOptions(changes) {
    if (owner) {
      setRenderSelections((previous) => ({
        owner, values: { ...(previous?.owner === owner ? previous.values : {}), ...changes },
      }));
    } else {
      savePreferences(changes);
    }
    setError('');
  }
  function warmPreview() {
    if (isExternalUser || previewPreloadRef.current) return;
    previewPreloadRef.current = import('../oneshot_editor/OneshotEditorContainer.jsx')
      .then(({ preloadOneshotEditor }) => preloadOneshotEditor())
      .catch(() => { previewPreloadRef.current = null; });
  }
  async function handleSubmit(event) {
    event.preventDefault();
    if (submissionRef.current || isLoading || hasShortfall || !prompt.trim()) return;
    const headers = getHeaders();
    if (!user?._id || !headers) {
      storeDraft(prompt);
      navigate(buildLoginPathForRedirect('/create'));
      return;
    }
    if (deployment.isStandaloneDeployment && (
      !inference.modelValues.includes(inferenceModel)
      || !deployment.textToVideoImageModelValues.includes(imageModel)
      || !deployment.textToVideoVideoModelValues.includes(videoModel)
    )) {
      setError(uiText('Your default models are unavailable. Update your model settings to continue.'));
      return;
    }
    if (!aspectRatioSupported(aspectRatio)) {
      setError(uiText('Choose an aspect ratio supported by both the image and video model.'));
      return;
    }
    submissionRef.current = true;
    warmPreview();
    setIsSubmitting(true);
    setError('');
    const input = {
      prompt: prompt.trim(),
      inference_model: inferenceModel,
      image_model: imageModel,
      video_model: videoModel,
      duration,
      aspect_ratio: aspectRatio,
      ...buildVidgenieLanguageFields({ audioLanguage: language, enableSubtitles, subtitleLanguage: defaults.subtitleLanguage }),
    };
    if (!isExternalUser) Object.assign(input, {
      generation_step_mode: 'one_step', auto_render_full_video: true, manual_step_stages: [],
    });
    if (supportsInferenceEffort(input.inference_model)) input.effort = inferenceEffort;
    try {
      const endpoint = isExternalUser ? '/v1/external_users/text_to_video' : '/v2/video/step/text_to_video';
      const { data } = await axios.post(`${API_SERVER}${endpoint}`, { input }, headers);
      const sessionId = isExternalUser ? data?.request_id : data?.session_id || data?.request_id || data?.sessionID;
      if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('Missing session id');
      try {
        sessionStorage.removeItem(DRAFT_KEY);
        sessionStorage.removeItem(DRAFT_ID_KEY);
        if (!isExternalUser) {
          rememberSessionLoadingLayout({ _id: sessionId }, { variant: 'pending', aspectRatio });
          localStorage.setItem('videoSessionId', sessionId);
          localStorage.setItem(`vidgenieRequestStepMode:${sessionId}`, 'one_step');
        }
      } catch { /* Navigation does not depend on browser storage. */ }
      navigate(isExternalUser ? externalRenderPath(sessionId) : `/vidgenie/${encodeURIComponent(sessionId)}?view=preview`);
    } catch (failure) {
      if ([401, 403].includes(failure?.response?.status)) navigate(buildLoginPathForRedirect('/create'));
      else if (usesHostedWallet && isWalletShortfall(failure?.response?.data)) {
        const { requiredCredits, availableCredits } = failure.response.data || {};
        setCreditRejection({ userId: user._id, duration, videoModel, profileBalance: balance, requiredCredits, availableCredits });
      } else setError(failure?.response?.data?.message || uiText('Unable to create your video. Please try again.'));
      submissionRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <VidgeniePageShell>
      <main className={VIDGENIE_EDITOR_CLASS}>
        {isLoading ? <CreateComposerSkeleton /> : <section className={`${VIDGENIE_CARD_CLASS} vidgenie-content-ready text-left`} aria-labelledby="create-title">
          <header className="video-composer-header">
            <h1 id="create-title" className="video-composer-title">{uiText('Create video')}</h1>
            <div className="ms-auto flex min-w-0 items-center gap-3">
              <div role="status" aria-label={uiText('Render estimate')} className="min-w-0 text-end">
                <p className="text-[0.6875rem] leading-tight text-fg-muted">{uiText('Estimated render cost')}</p>
                <p className="text-sm font-semibold tabular-nums text-fg">{providerBilled ? uiText('API charge') : estimatedCredits == null ? uiText('Estimate unavailable') : uiText('{credits} credits', { credits: formatUiNumber(estimatedCredits) })}</p>
                {!providerBilled && rate != null && <p className="sr-only">{uiText('{seconds}s × {rate} credits/s', { seconds: duration, rate })}</p>}
              </div>
              {!isSubmitting && <Link
                to={defaultsPath}
                aria-label={uiText('Change defaults')} title={uiText('Change defaults')}
                className={`${quietActionClass} min-w-11 border-s border-line sm:min-w-9`}
              ><MdOutlineSettings aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{uiText('Change defaults')}</span></Link>}
            </div>
          </header>
          <form data-create-composer onSubmit={handleSubmit} onFocusCapture={warmPreview} aria-busy={isSubmitting} className="mt-4">
            <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
              <label htmlFor="create-prompt" className="text-sm font-semibold">{uiText('Describe your video')}</label>
              <div data-help-target={isSubmitting ? undefined : 'create-format'} className="col-span-2 row-start-2 grid min-w-0 grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:flex" role="group" aria-label={`${uiText('Duration')} · ${uiText('Aspect ratio')}`}>
                <div className="relative min-w-0">
                  <label htmlFor="create-duration" className={controlLabelClass}><MdSchedule aria-hidden="true" className="size-4" /><span className="sr-only">{uiText('Duration')}</span></label>
                  <select id="create-duration" value={duration} title={uiText('Default duration: {seconds} seconds.', { seconds: defaults.duration })} aria-describedby="create-defaults-hint" onChange={(event) => changeOptions({ duration: Number(event.target.value) })} disabled={isSubmitting} className={controlClass}>
                    {CREATE_DURATION_OPTIONS.map((value) => <option key={value} value={value}>{uiText('{seconds} seconds', { seconds: value })}</option>)}
                  </select>
                </div>
                <div className="relative min-w-0">
                  <label htmlFor="create-aspect-ratio" className={controlLabelClass}><MdAspectRatio aria-hidden="true" className="size-4" /><span className="sr-only">{uiText('Aspect ratio')}</span></label>
                  <select id="create-aspect-ratio" value={aspectRatio} title={uiText('Default aspect ratio: {ratio}.', { ratio: defaults.aspectRatio })} aria-describedby="create-defaults-hint" onChange={(event) => changeOptions({ aspectRatio: event.target.value })} disabled={isSubmitting} className={controlClass}>
                    {CREATE_ASPECT_RATIOS.map((value) => <option key={value} value={value} disabled={!aspectRatioSupported(value)}>{value === '16:9' ? uiText('Landscape · 16:9') : value === '9:16' ? uiText('Portrait · 9:16') : uiText('Square · 1:1')}</option>)}
                  </select>
                </div>
              </div>
              <button type="button" aria-pressed={focused} disabled={isSubmitting} onClick={() => setFocused(!focused)} className={`${quietActionClass} col-start-2 row-start-1 sm:col-start-3`}>
                {focused ? <MdCloseFullscreen aria-hidden="true" className="size-4" /> : <MdCenterFocusStrong aria-hidden="true" className="size-4" />}
                {focused ? uiText('Exit focus mode') : uiText('Focus mode')}
              </button>
            </div>
            <textarea
              ref={promptRef}
              id="create-prompt"
              data-help-target={isSubmitting ? undefined : 'create-prompt'}
              value={prompt}
              onChange={(event) => { setPrompt(event.target.value); storeDraft(event.target.value); setError(''); }}
              placeholder={uiText('A story, a product, a world you want to share…')}
              aria-describedby={`create-prompt-hint${error ? ' create-error' : ''}`}
              aria-invalid={Boolean(error)}
              maxLength={CREATE_PROMPT_MAX_LENGTH}
              required
              disabled={isSubmitting}
              className={`block w-full resize-y rounded-xl border border-control-border bg-surface-raised px-4 py-3 text-base leading-7 text-fg outline-none transition-[border-color,box-shadow] placeholder:text-fg-muted focus:border-accent/70 focus:ring-2 focus:ring-accent/15 disabled:opacity-60 motion-reduce:transition-none ${focused ? 'min-h-72 sm:min-h-96' : 'min-h-40 sm:min-h-44'}`}
            />
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-fg-muted">
              <p id="create-prompt-hint">{uiText('Include the subject, visual style, and story.')}</p>
              <span className="shrink-0 tabular-nums" aria-label={uiText('Prompt character count')}>{formatUiNumber(prompt.length)} / {formatUiNumber(CREATE_PROMPT_MAX_LENGTH)}</span>
            </div>
            <p id="create-defaults-hint" className="sr-only">{uiText('Saved defaults: {seconds}s · {ratio}', { seconds: defaults.duration, ratio: defaults.aspectRatio })}. {owner ? uiText('Quick changes apply to this video.') : uiText('Your duration and aspect ratio choices are saved for future videos.')}</p>
            {preferenceError && <p role="alert" className="mt-2 text-xs text-danger">{preferenceError}</p>}
            {error && <p id="create-error" role="alert" className="create-content-enter mt-4 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-sm text-danger">{error} {!isExternalUser && <Link to="/account/settings/defaults" className="font-medium underline">{uiText('Defaults')}</Link>}</p>}
            {(hasShortfall || rejectedForCredits) && <div id="create-credit-notice" role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
              <div className="flex items-start gap-2.5">
                <MdAccountBalanceWallet aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
                <div>
                  <p className="font-semibold text-fg">{uiText('Not enough credits for this video')}</p>
                  {hasShortfall && <p className="mt-1 text-fg-secondary">{uiText('This render needs {required} credits. Your balance is {available}.', { required: formatUiNumber(requiredCredits), available: formatUiNumber(availableCredits) })}</p>}
                </div>
              </div>
              <Link data-help-credit-blocked="true" to={getHelpBillingPath(user)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-semibold text-fg underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{uiText('Purchase credits')}<MdArrowForward aria-hidden="true" /></Link>
            </div>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <button data-help-target={isSubmitting ? undefined : 'create-options'} type="button" aria-haspopup="dialog" disabled={isSubmitting} className={quietActionClass} onClick={() => setEditingOptions(true)}>
                <MdOutlineTune aria-hidden="true" className="size-4" />{uiText('Video options')}
              </button>
              {editingOptions && <VideoOptionsDialog key={owner || 'guest'} settings={{ inferenceModel, inferenceEffort, imageModel, videoModel, aspectRatio }}
                modelFields={createModelFields(inference, deployment)} onClose={() => setEditingOptions(false)}
                onApply={next => { changeOptions(next); setEditingOptions(false); }}>
                <Link to={defaultsPath} className="block text-xs font-semibold text-fg-secondary underline">{uiText('Saved defaults: {seconds}s · {ratio}', { seconds: defaults.duration, ratio: defaults.aspectRatio })}</Link>
                <p className="mt-1 text-xs text-fg-muted">{owner ? uiText('Quick changes apply to this video.') : uiText('Your choices are saved in this browser.')}</p>
                {!owner && <GuidedHelpPreferences />}
              </VideoOptionsDialog>}
              {isExternalUser && <Link to="/external/studio" className={quietActionClass}>{uiText('External Studio')}<MdArrowForward aria-hidden="true" /></Link>}
              <div className="ml-auto flex items-center gap-2">
                {prompt && <button type="button" disabled={isSubmitting} onClick={() => { setPrompt(''); storeDraft(''); setDraftId(newDraftId()); setError(''); promptRef.current?.focus(); }} className={quietActionClass}>{uiText('Clear')}</button>}
                <button type="submit" disabled={isSubmitting || hasShortfall || !prompt.trim()} aria-describedby={hasShortfall || rejectedForCredits ? 'create-credit-notice' : undefined} className="create-action inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-accent-from to-accent-to px-4 py-2.5 text-sm font-semibold text-on-accent hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 dark:shadow-[0_8px_18px_rgba(3,12,28,0.22)]">
                  {isSubmitting ? <FaSpinner aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
                  {isSubmitting ? uiText('Creating your video...') : uiText('Create video')}
                  {!isSubmitting && <MdArrowForward aria-hidden="true" className="create-submit-arrow size-4" />}
                </button>
              </div>
            </div>
          </form>
        </section>}
        {!isLoading && !isSubmitting && !focused && !IS_STANDALONE_DEPLOYMENT && !deployment.isStandaloneDeployment && (
          <Suspense fallback={<CreatePublishedGallerySkeleton />}>
            <CreatePublishedGallery videoModel={videoModel} />
          </Suspense>
        )}
      </main>
      {!isLoading && !isSubmitting && (
        <Suspense fallback={null}>
          <WorkspaceAssistant draftId={draftId} ownerId={user?._id} workspace="create" loginHref={buildLoginPathForRedirect('/create')} context={{
            version: 1, page: 'create', view: 'compose', draft: prompt.slice(0, CREATE_PROMPT_MAX_LENGTH),
            selectedModel: inferenceModel, selectedImageModel: imageModel,
            selectedVideoModel: videoModel, duration, aspectRatio, language, locale,
          }} />
        </Suspense>
      )}
    </VidgeniePageShell>
  );
}
