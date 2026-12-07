import { ProjectCardsSkeleton } from '../../common/PageSkeletonLoader.jsx';
import { rememberSessionLoadingLayout } from '../../../utils/sessionLoadingLayout.js';
import { useUiLanguage } from '../../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../../utils/localization.js';
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { getHeaders } from '../../../utils/web';
import { Link, useNavigate } from 'react-router-dom';
import { FaTimes } from 'react-icons/fa';
import OverflowContainer from '../../common/OverflowContainer.tsx';
import ShowNewUserIntroDisplay from './ShowNewUserIntroDisplay';
import { useColorMode } from '../../../contexts/ColorMode.jsx';
import { useAlertDialog } from '../../../contexts/AlertDialogContext.jsx';
import {
  getSessionIdentifier,
  normalizeSessionListData,
} from './sessionListUtils.js';
import {
  getProjectListErrorMessage,
  PROJECT_LIST_RETRY_DELAYS_MS,
  shouldRetryProjectListRequest,
} from './projectListRequest.mjs';
import {
  isInteractiveVideoSession,
  isVideoSessionPublished,
} from '../../../utils/videoSessionPresentation.mjs';
import { createStudioSession } from '../../../utils/studioSessionApi.js';
import { getStudioSessionId } from '../../../utils/studioSessionPolicy.mjs';
import { createBlankVidgenieSession } from '../../../utils/vidgenieRouting.js';

import SingleSelect from '../../common/SingleSelect'; // adjust path as needed

const PROCESSOR_API = import.meta.env.VITE_PROCESSOR_API;

function getProjectLink(session) {
  const id = encodeURIComponent(getSessionIdentifier(session));
  if (!session.isImportedSession && ['pending', 'paused'].includes(session.renderStatus)) {
    return { to: `/vidgenie/${id}?view=preview`, label: uiText('Live preview') };
  }
  if (!session.isImportedSession && session.projectEditor === 'vidgenie' && !session.renderStatus) {
    return { to: `/vidgenie/${id}`, label: uiText('Open in VidGenie') };
  }
  return { to: `/video/${id}`, label: uiText('Tap to open in Studio') };
}

// Options for the filters
const renderTypeOptions = [
  { value: 'All', get label() { return uiText("All"); } },
  { value: 'Rendered', get label() { return uiText("Rendered"); } },
  { value: 'Pending', get label() { return uiText("Pending"); } },
];

const publishedStatusOptions = [
  { value: 'All', get label() { return uiText("All"); } },
  { value: 'Published', get label() { return uiText("Published"); } },
  { value: 'Unpublished', get label() { return uiText("Unpublished"); } },
];

const aspectRatioOptions = [
  { value: 'All', get label() { return uiText("All"); } },
  { value: '16:9', label: '16:9' },
  { value: '19:6', label: '19:6' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
];

const getStoredFilterValue = (storageKey, options) => {
  if (typeof window === 'undefined') {
    return 'All';
  }

  const storedValue = window.localStorage.getItem(storageKey);
  return options.some((option) => option.value === storedValue) ? storedValue : 'All';
};

const normalizeSessionText = (value) => (
  typeof value === 'string' ? value.trim() : ''
);

const truncateSessionDescription = (value, maxLength = 110) => {
  const normalized = normalizeSessionText(value);
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength).trimEnd()}...`;
};

const getRawSessionPreviewImages = (session = {}) => (
  [
    ...(Array.isArray(session.thumbnailUrls) ? session.thumbnailUrls : []),
    session.thumbnailUrl,
    session.thumbnailURL,
    session.previewImageUrl,
    session.previewImageURL,
    session.previewImage,
    session.thumbnail,
  ]
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim())
    .filter((value, index, values) => values.indexOf(value) === index)
);

const resolveSessionPreviewSource = (previewImage) => {
  const normalizedPreviewImage = typeof previewImage === 'string'
    ? previewImage.trim()
    : '';

  if (!normalizedPreviewImage) {
    return '';
  }

  if (/^(https?:|data:|blob:)/i.test(normalizedPreviewImage)) {
    return normalizedPreviewImage;
  }

  if (normalizedPreviewImage.startsWith('//')) {
    return `https:${normalizedPreviewImage}`;
  }

  const normalizedPath = normalizedPreviewImage.startsWith('/')
    ? normalizedPreviewImage
    : `/${normalizedPreviewImage}`;
  const processorBaseUrl = typeof PROCESSOR_API === 'string'
    ? PROCESSOR_API.trim().replace(/\/+$/, '')
    : '';

  return processorBaseUrl ? `${processorBaseUrl}${normalizedPath}` : normalizedPath;
};

const resolveSessionPreviewImage = (session = {}, failedPreviewSources = new Set()) => {
  const sessionIdentifier = getSessionIdentifier(session);
  const providedPreviewImages = getRawSessionPreviewImages(session)
    .map(resolveSessionPreviewSource)
    .filter(Boolean);
  const availablePreviewImage = providedPreviewImages.find(
    (previewImage) => !failedPreviewSources.has(previewImage)
  );

  if (availablePreviewImage) {
    return {
      src: availablePreviewImage,
      isPlaceholder: false,
    };
  }

  if (!sessionIdentifier) {
    return {
      src: '',
      isPlaceholder: true,
    };
  }

  const sessionSplashPath = `/video/splash/${encodeURIComponent(sessionIdentifier)}/splash.png`;
  const sessionSplashUrl = resolveSessionPreviewSource(sessionSplashPath);
  if (failedPreviewSources.has(sessionSplashUrl)) {
    return {
      src: '',
      isPlaceholder: true,
    };
  }

  return {
    src: sessionSplashUrl,
    isPlaceholder: false,
  };
};

function DeleteVideoSessionDialog({ session, onDeleted, onClose, colorMode }) {
  useUiLanguage();
  const [deleteArtifacts, setDeleteArtifacts] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const sessionIdentifier = session?.id ?? session?._id;
  const sessionName = normalizeSessionText(session?.sessionName) || session?.name || uiText("this session");
  const dialogTextClass = 'text-fg-secondary';
  const subtleTextClass = 'text-fg-muted';
  const checkboxClass = colorMode === 'dark'
    ? 'border-slate-600 bg-slate-900 text-rose-500'
    : 'border-slate-300 bg-white text-rose-600';
  const secondaryButtonClass = `border text-fg-body ${colorMode === 'dark' ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-50'}`;

  const handleConfirmDelete = async () => {
    if (!sessionIdentifier || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage('');

    try {
      await axios.post(
        `${PROCESSOR_API}/video_sessions/delete_session`,
        {
          sessionId: sessionIdentifier.toString(),
          deleteArtifacts,
        },
        getHeaders()
      );
      onDeleted?.(sessionIdentifier.toString());
      onClose?.();
    } catch (error) {
      setErrorMessage(
        error?.response?.data?.error ||
        error?.message ||
        uiText("Unable to delete session.")
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="w-full text-left">
      <div className="pr-8 text-lg font-semibold">{uiText("Delete session?")}</div>
      <div className={`mt-2 text-sm leading-5 ${dialogTextClass}`}>{uiText("This will permanently delete {value0}.", { value0: sessionName })}</div>

      <label className={`mt-5 flex cursor-pointer items-center gap-3 text-sm ${dialogTextClass}`}>
        <input
          type="checkbox"
          checked={deleteArtifacts}
          onChange={(event) => setDeleteArtifacts(event.target.checked)}
          disabled={isDeleting}
          className={`h-4 w-4 rounded focus:ring-rose-500 ${checkboxClass}`}
        />
        <span>{uiText("Delete session artifacts")}</span>
      </label>

      {errorMessage && (
        <div className="mt-4 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {errorMessage}
        </div>
      )}

      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          disabled={isDeleting}
          className={`min-h-[38px] rounded-md px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${secondaryButtonClass}`}
        >{uiText("No")}</button>
        <button
          type="button"
          onClick={handleConfirmDelete}
          disabled={isDeleting}
          className="min-h-[38px] rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDeleting ? uiText("Deleting") : uiText("Yes")}
        </button>
      </div>

      <div className={`mt-3 text-xs ${subtleTextClass}`}>{uiText("This action cannot be undone.")}</div>
    </div>
  );
}

export default function ListVideoSessions() {
  useUiLanguage();
  const [sessionList, setSessionList] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(30); // Show 30 items per page by default
  const [totalPages, setTotalPages] = useState(1);
  const [totalSessions, setTotalSessions] = useState(0);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [failedPreviewSources, setFailedPreviewSources] = useState(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [listError, setListError] = useState('');
  const listRequestIdRef = useRef(0);

  // Rendered/Pending and Completed/Not completed were two names for the same
  // final-video filter. Do not revive a stale status filter when returning to
  // My Sessions: the default view must include in-progress projects.
  const [renderType, setRenderType] = useState('All');
  const [aspectRatio, setAspectRatio] = useState(() => (
    getStoredFilterValue('defaultSessionSelectAspectRatio', aspectRatioOptions)
  ));
  const [publishedStatus, setPublishedStatus] = useState(() => (
    getStoredFilterValue('defaultSessionSelectPublishedStatus', publishedStatusOptions)
  ));
  const [, setShowIntroDisplay] = useState(false);

  const navigate = useNavigate();
  const { colorMode } = useColorMode();
  const { openAlertDialog, closeAlertDialog } = useAlertDialog();
  const containerSurface =
    `text-fg ${colorMode === 'dark' ? 'bg-[#0c0d12]' : 'bg-[#f7f9fc]'}`;
  const cardSurface =
    `bg-surface border border-line ${colorMode === 'dark' ? 'shadow-[0_14px_36px_rgba(0,0,0,0.35)]' : 'shadow-sm'}`;
  const resetButtonClass =
    colorMode === 'dark'
      ? 'bg-rose-500/90 hover:bg-rose-500 text-white'
      : 'bg-rose-500 hover:bg-rose-600 text-white';
  const paginationButtonClass =
    `bg-surface-raised hover:bg-surface-hover text-fg-body border border-line ${colorMode === 'dark' ? '' : 'shadow-sm'}`;

  // Fetch sessions whenever pagination or a filter changes. Filters are read
  // during initial state creation so the first request is the same request
  // the user expects after returning from the editor.
  useEffect(() => {
    localStorage.setItem('currentSessionsPage', page.toString());

    let isCancelled = false;
    let retryTimer = null;
    let returnTimer = null;
    let authorization = getHeaders()?.headers?.Authorization;
    const queryParams = new URLSearchParams({
      page: page.toString(),
      limit: limit.toString(),
      renderType,
      aspectRatio,
      publishedStatus,
    });

    setIsLoading(true);
    setListError('');

    const requestSessions = (attempt = 0) => {
      const requestId = ++listRequestIdRef.current;
      const headers = getHeaders();
      if (headers?.headers?.Authorization !== authorization) {
        authorization = headers?.headers?.Authorization;
        setSessionList([]);
        setTotalSessions(0);
        setIsLoading(true);
      }
      axios
        .get(`${PROCESSOR_API}/video_sessions/list?${queryParams.toString()}`, headers)
        .then(function (response) {
          if (isCancelled || requestId !== listRequestIdRef.current) {
            return;
          }

          // Expecting { data, total, totalPages, currentPage, pageSize } from the server
          const responsePayload = response.data || {};
          const total = Number(responsePayload.total) || 0;
          const normalizedTotalPages = total > 0
            ? Math.max(1, Math.ceil(total / limit))
            : 1;

          // A page persisted before a filter change can be outside the new
          // result set. Re-request the first valid page instead of leaving the
          // projects grid empty.
          const validPage = total > 0
            ? Math.min(Math.max(1, page), normalizedTotalPages)
            : 1;
          if (validPage !== page) {
            setPage(validPage);
            return;
          }

          const normalizedData = normalizeSessionListData(responsePayload.data);
          setSessionList(normalizedData);
          setFailedPreviewSources(new Set());
          setTotalSessions(total);
          setTotalPages(normalizedTotalPages);
          setListError('');
          setIsLoading(false);

          // If no sessions, show your intro display
          if (normalizedData.length === 0) {
            setShowIntroDisplay(true);
          } else {
            setShowIntroDisplay(false);
          }
        })
        .catch((error) => {
          if (isCancelled || requestId !== listRequestIdRef.current) {
            return;
          }

          const retryDelay = PROJECT_LIST_RETRY_DELAYS_MS[attempt];
          if (
            retryDelay !== undefined &&
            shouldRetryProjectListRequest(error)
          ) {
            retryTimer = window.setTimeout(
              () => requestSessions(attempt + 1),
              retryDelay
            );
            return;
          }

          setIsLoading(false);
          if ([401, 403].includes(error?.response?.status)) {
            setSessionList([]);
            setTotalSessions(0);
          }
          setListError(getProjectListErrorMessage(error));
        });
    };

    requestSessions();
    const refreshOnReturn = () => {
      if (document.hidden || returnTimer !== null) return;
      // A project handoff can coincide with both visibilitychange and focus.
      returnTimer = window.setTimeout(() => {
        returnTimer = null;
        window.clearTimeout(retryTimer);
        requestSessions();
      }, 50);
    };
    const refreshOnProjectChange = (event) => {
      if (event.storageArea === window.localStorage && event.key === 'videoSessionId' && event.newValue) {
        refreshOnReturn();
      }
    };
    window.addEventListener('focus', refreshOnReturn);
    window.addEventListener('storage', refreshOnProjectChange);
    document.addEventListener('visibilitychange', refreshOnReturn);

    return () => {
      isCancelled = true;
      window.removeEventListener('focus', refreshOnReturn);
      window.removeEventListener('storage', refreshOnProjectChange);
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.clearTimeout(returnTimer);
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [page, limit, renderType, aspectRatio, publishedStatus, refreshCounter]);

  const retrySessionList = () => {
    setRefreshCounter((currentValue) => currentValue + 1);
  };

  // Handle filter changes
  const handleChangeRenderType = (selectedOption) => {
    const val = selectedOption.value;
    setRenderType(val);
    // Reset page to 1 when filter changes
    setPage(1);
  };

  const handleChangeAspectRatio = (selectedOption) => {
    const val = selectedOption.value;
    setAspectRatio(val);
    localStorage.setItem('defaultSessionSelectAspectRatio', val);
    // Reset page to 1 when filter changes
    setPage(1);
  };

  const handleChangePublishedStatus = (selectedOption) => {
    const val = selectedOption.value;
    setPublishedStatus(val);
    localStorage.setItem('defaultSessionSelectPublishedStatus', val);
    setPage(1);
  };

  // Reset everything
  const handleResetFilters = () => {
    setPage(1);
    setRenderType('All');
    setAspectRatio('All');
    setPublishedStatus('All');

    localStorage.setItem('currentSessionsPage', '1');
    localStorage.removeItem('defaultSessionSelectRenderType');
    localStorage.setItem('defaultSessionSelectAspectRatio', 'All');
    localStorage.setItem('defaultSessionSelectPublishedStatus', 'All');
    localStorage.removeItem('defaultSessionSelectCompletionStatus');
  };

  // Navigation
  const rememberSelectedProject = (session) => {
    const newSessionId = getSessionIdentifier(session);
    if (!newSessionId) return;
    rememberSessionLoadingLayout(session);
    try {
      localStorage.setItem('sessionId', newSessionId);
      localStorage.setItem('videoSessionId', newSessionId);
    } catch {
      // A full/blocked browser store must not prevent opening the selected URL.
    }
  };

  const handleSessionDeleted = (deletedSessionId) => {
    const normalizedDeletedSessionId = deletedSessionId?.toString?.();
    if (!normalizedDeletedSessionId) {
      return;
    }

    setSessionList((currentList) => (
      currentList.filter((session) => {
        const currentSessionId = session?.id ?? session?._id;
        return currentSessionId?.toString?.() !== normalizedDeletedSessionId;
      })
    ));

    if (localStorage.getItem('sessionId') === normalizedDeletedSessionId) {
      localStorage.removeItem('sessionId');
    }
    if (localStorage.getItem('videoSessionId') === normalizedDeletedSessionId) {
      localStorage.removeItem('videoSessionId');
    }

    setRefreshCounter((currentValue) => currentValue + 1);
  };

  const openDeleteSessionDialog = (event, session) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();

    openAlertDialog(
      <DeleteVideoSessionDialog
        session={session}
        onDeleted={handleSessionDeleted}
        onClose={closeAlertDialog}
        colorMode={colorMode}
      />,
      undefined,
      false,
      {
        centerContent: true,
        containerClassName: 'w-full max-w-md',
        hideCloseButton: true,
      }
    );
  };

  const createNewStudioSession = () => {
    const headers = getHeaders();
    const payload = {
      prompts: [],
    };
    createStudioSession({
      processorServer: PROCESSOR_API,
      headers,
      payload,
    }).then(function (session) {
      const sessionId = getStudioSessionId(session);
      localStorage.setItem('videoSessionId', sessionId);

      navigate(`/video/${sessionId}`);
    });

  };



  const createNewVidGPTSession = () => {
    const headers = getHeaders();
    createBlankVidgenieSession(PROCESSOR_API, headers).then(function (sessionId) {
      if (sessionId) navigate(`/vidgenie/${sessionId}`);
    });

  };

  const createNewAdVideoSession = () => {
    const headers = getHeaders();
    const payload = {
      prompts: [],
    };
    axios.post(`${PROCESSOR_API}/video_sessions/create_video_session`, payload, headers).then(function (response) {
      const session = response.data;
      const sessionId = session._id.toString();
      localStorage.setItem('videoSessionId', sessionId);
      navigate(`/adcreator/${session._id}`);
    });
  };

  const handleImportClick = () => {
    // ... your existing code ...
  };

  // Pagination handlers
  const handlePrevPage = () => {
    if (page > 1) {
      setPage((prev) => prev - 1);
    }
  };

  const handleNextPage = () => {
    if (page < totalPages) {
      setPage((prev) => prev + 1);
    }
  };

  const getSessionKey = (session, index) => (
    (getSessionIdentifier(session) ?? `session-${index}`).toString()
  );

  const handleSessionPreviewImageError = (previewSource) => {
    if (!previewSource) {
      return;
    }

    setFailedPreviewSources((currentSources) => {
      if (currentSources.has(previewSource)) {
        return currentSources;
      }
      const nextSources = new Set(currentSources);
      nextSources.add(previewSource);
      return nextSources;
    });
  };

  // If sessionList is null or undefined, return nothing
  if (!sessionList) return null;

  // Projects label
  let projectsLabelDisplay = null;
  if (sessionList.length > 0 || isLoading || listError) {
    projectsLabelDisplay = (
      <div className="mx-auto mb-3 w-full max-w-[1600px] text-left text-lg font-bold">{uiText("My Projects")}</div>
    );
  } else {
    projectsLabelDisplay = (
      <div className="mx-auto mb-3 w-full max-w-[1600px] text-left text-lg font-bold">{uiText("Looks like you don't have any projects yet. Get started by creating a new project.")}</div>
    );
  }

  return (
    <OverflowContainer>
      <div className={`min-h-screen w-full px-4 pb-12 pt-20 sm:px-6 lg:px-8 ${containerSurface}`}>
        {/* Top Section: Filters + Reset + Pagination controls */}
        <div className="mx-auto mb-6 flex w-full max-w-[1600px] flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          {/* Filters */}
          <div data-help-target="project-filters" className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:w-auto lg:grid-cols-[repeat(3,minmax(0,180px))_auto]">
            {/* Render Type Filter */}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="project-render-filter">{uiText("Render status")}</label>
              <SingleSelect
                options={renderTypeOptions}
                value={renderTypeOptions.find((o) => o.value === renderType)}
                onChange={handleChangeRenderType}
                classNamePrefix="renderTypeSelect"
                name="project-render-filter"
                isSearchable={false}
              />
            </div>

            {/* Aspect Ratio Filter */}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="project-aspect-ratio-filter">{uiText("Aspect ratio")}</label>
              <SingleSelect
                options={aspectRatioOptions}
                value={aspectRatioOptions.find((o) => o.value === aspectRatio)}
                onChange={handleChangeAspectRatio}
                classNamePrefix="aspectRatioSelect"
                name="project-aspect-ratio-filter"
                isSearchable={false}
              />
            </div>

            {/* Published Status Filter */}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="project-published-filter">{uiText("Publication")}</label>
              <SingleSelect
                options={publishedStatusOptions}
                value={publishedStatusOptions.find((o) => o.value === publishedStatus)}
                onChange={handleChangePublishedStatus}
                classNamePrefix="publishedStatusSelect"
                name="project-published-filter"
                isSearchable={false}
              />
            </div>

            {/* Reset Button */}
            <button
              onClick={handleResetFilters}
              className={`min-h-[40px] rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 ${resetButtonClass}`}
            >{uiText("Reset")}</button>
          </div>

          {/* Pagination controls */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
            <span className="text-xs text-slate-500">{uiText("Showing {value0} of {value1} projects", { value0: sessionList.length, value1: totalSessions })}</span>
            <button
              onClick={handlePrevPage}
              disabled={page <= 1}
              className={`min-h-[40px] rounded-md px-4 py-2 font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${paginationButtonClass}`}
            >{uiText("Prev")}</button>
            <span className="min-w-[96px] text-center">{uiText("Page {value0} of {value1}", { value0: page, value1: totalPages })}</span>
            <button
              onClick={handleNextPage}
              disabled={page >= totalPages}
              className={`min-h-[40px] rounded-md px-4 py-2 font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${paginationButtonClass}`}
            >{uiText("Next")}</button>
          </div>
        </div>

        {/* Projects label */}
        {projectsLabelDisplay}

        {isLoading && sessionList.length === 0 && (
          <ProjectCardsSkeleton />
        )}

        {listError && (
          <div
            className={`mx-auto mb-6 flex w-full max-w-[1600px] flex-col gap-3 rounded-xl border px-4 py-4 text-left text-sm sm:flex-row sm:items-center sm:justify-between ${
              colorMode === 'dark'
                ? 'border-rose-400/30 bg-rose-500/10 text-rose-100'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
            role="alert"
          >
            <span>{listError}</span>
            <button
              type="button"
              onClick={retrySessionList}
              className="min-h-[38px] shrink-0 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white transition-colors hover:bg-rose-500"
            >{uiText("Try again")}</button>
          </div>
        )}

        {/* Sessions grid */}
        <div className="mx-auto grid w-full max-w-[1600px] grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-4 sm:gap-5 lg:gap-6">
          {sessionList.map((session, index) => {
            if (!session) return null;
            const sessionKey = getSessionKey(session, index);
            const projectLink = getProjectLink(session);
            const sessionName = normalizeSessionText(session.sessionName);
            const sessionDescription = normalizeSessionText(session.sessionDescription);
            const sessionDisplayName =
              sessionName ||
              normalizeSessionText(session.name) ||
              uiText("Untitled project");
            const sessionDisplayDescription = truncateSessionDescription(sessionDescription);
            const sessionPreview = resolveSessionPreviewImage(
              session,
              failedPreviewSources
            );
            const sessionAspectRatio = normalizeSessionText(
              session.aspectRatio ?? session.aspect_ratio
            ) || '1:1';
            const isExpressSession = Boolean(session.isExpressGeneration);
            const isImportedSession = Boolean(session.isImportedSession);
            const isInteractiveVideo = isInteractiveVideoSession(session);
            const isPublishedSession = isVideoSessionPublished(session);

            return (
              <div
                key={sessionKey}
                className={`group relative min-w-0 cursor-pointer overflow-hidden rounded-lg ${cardSurface} transition-transform duration-200 hover:-translate-y-1`}
              >
                {!isImportedSession && (
                  <button
                    type="button"
                    aria-label={uiText("Delete session")}
                    title={uiText("Delete session")}
                    onClick={(event) => openDeleteSessionDialog(event, session)}
                    className={`absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs transition-colors ${
                      colorMode === 'dark'
                        ? 'bg-slate-950/80 text-slate-300 hover:bg-rose-500 hover:text-white'
                        : 'bg-white/90 text-slate-500 shadow-sm hover:bg-rose-500 hover:text-white'
                    }`}
                  >
                    <FaTimes />
                  </button>
                )}
                <div className="flex min-h-[54px] items-start justify-between gap-2 px-4 py-3 pr-11">
                  <div className="min-w-0 flex-1 text-left">
                    <Link data-help-target={index === 0 ? "project-open" : undefined} to={projectLink.to} onClick={() => rememberSelectedProject(session)} className="block text-sm font-semibold leading-5 after:absolute after:inset-0 after:z-[2] focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus">
                      {sessionDisplayName}
                    </Link>
                    {sessionDisplayDescription && (
                      <div
                        className="mt-1 text-xs font-normal leading-4 text-slate-500"
                        title={sessionDescription}
                      >
                        {sessionDisplayDescription}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-row flex-nowrap items-center gap-1">
                    <span
                      title={uiText("Aspect ratio {value0}", { value0: sessionAspectRatio })}
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold tabular-nums tracking-wide text-fg-secondary ring-1 ${colorMode === 'dark' ? 'bg-slate-700/70 ring-slate-500/40' : 'bg-slate-100 ring-slate-200'}`}
                    >
                      {sessionAspectRatio}
                    </span>
                    {isImportedSession && (
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold uppercase tracking-wide ${
                          colorMode === 'dark'
                            ? 'bg-emerald-400/12 text-emerald-200 ring-1 ring-emerald-300/25'
                            : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                        }`}
                      >{uiText("Imported")}</span>
                    )}
                    {isInteractiveVideo && (
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold tracking-wide ${
                          colorMode === 'dark'
                            ? 'bg-sky-400/12 text-sky-200 ring-1 ring-sky-300/25'
                            : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                        }`}
                      >{uiText("Interactive video")}</span>
                    )}
                    {isExpressSession && !isInteractiveVideo && (
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold uppercase tracking-wide ${
                          colorMode === 'dark'
                            ? 'bg-cyan-400/12 text-cyan-200 ring-1 ring-cyan-300/25'
                            : 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200'
                        }`}
                      >{uiText("Express")}</span>
                    )}
                    {isPublishedSession && (
                      <span
                        title={uiText("Published to gallery")}
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold uppercase tracking-wide ${
                          colorMode === 'dark'
                            ? 'bg-violet-400/12 text-violet-200 ring-1 ring-violet-300/25'
                            : 'bg-violet-50 text-violet-700 ring-1 ring-violet-200'
                        }`}
                      >{uiText("Published")}</span>
                    )}
                  </div>
                </div>
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-900">
                  {!sessionPreview.isPlaceholder && sessionPreview.src && (
                    <img
                      src={sessionPreview.src}
                      onError={() => handleSessionPreviewImageError(sessionPreview.src)}
                      className="h-full w-full object-cover"
                      alt={uiText("Session {value0}", { value0: index + 1 })}
                    />
                  )}
                  {sessionPreview.isPlaceholder && (
                    <div className="pointer-events-none absolute inset-x-0 top-[calc(50%+1.25rem)] z-[1] flex justify-center px-4">
                      <span
                        className={`rounded-full px-3 py-1 text-caption font-semibold uppercase tracking-[0.18em] ${
                          colorMode === 'dark'
                            ? 'bg-slate-950/55 text-slate-200 ring-1 ring-white/10'
                            : 'bg-white/75 text-slate-600 ring-1 ring-slate-200/80'
                        }`}
                      >{uiText("Missing thumbnail")}</span>
                    </div>
                  )}
                </div>
                <div className="px-4 py-3 text-xs text-slate-500">{projectLink.label}</div>
              </div>
            );
          })}
        </div>

        {/* New user intro / create session */}
        <div className="mx-auto mt-8 w-full max-w-[1600px]">
          <ShowNewUserIntroDisplay
            createNewStudioSession={createNewStudioSession}
            createNewVidGPTSession={createNewVidGPTSession}
            createNewAdVideoSession={createNewAdVideoSession}
            handleImportClick={handleImportClick}
          />
        </div>
      </div>
    </OverflowContainer>
  );
}
