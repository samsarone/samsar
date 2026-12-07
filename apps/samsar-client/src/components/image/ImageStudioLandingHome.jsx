import PageSkeletonLoader from '../common/PageSkeletonLoader.jsx';
import { DEFAULT_IMAGE_MODEL } from '../../utils/generationDefaults.mjs';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

import { useAlertDialog } from '../../contexts/AlertDialogContext.jsx';
import { getCanvasDimensionsForAspectRatio } from '../../utils/canvas.jsx';
import { useUser } from '../../contexts/UserContext.jsx';
import { getHeaders } from '../../utils/web.jsx';
import { CURRENT_TOOLBAR_VIEW, IMAGE_EDIT_MODEL_TYPES } from '../../constants/Types.ts';

import CommonContainer from '../common/CommonContainer.tsx';
import AuthContainer, { AUTH_DIALOG_OPTIONS } from '../auth/AuthContainer.jsx';
import ImageEditorToolbar from './ImageEditorToolbar.jsx';

const PROCESSOR_API = import.meta.env.VITE_PROCESSOR_API;

const DEFAULT_GENERATION_MODEL = DEFAULT_IMAGE_MODEL;
const DEFAULT_EDIT_MODEL = `${DEFAULT_IMAGE_MODEL}EDIT`;

export default function ImageStudioLandingHome() {
  useUiLanguage();
  const { user, userFetching, userInitiated } = useUser();
  const { openAlertDialog } = useAlertDialog();
  const navigate = useNavigate();

  const [currentView, setCurrentView] = useState(CURRENT_TOOLBAR_VIEW.SHOW_GENERATE_DISPLAY);
  const [promptText, setPromptText] = useState('');
  const [aspectRatio] = useState(
    localStorage.getItem('defaultImageAspectRatio') || '1:1'
  );
  const [selectedGenerationModel, setSelectedGenerationModel] = useState(DEFAULT_GENERATION_MODEL);
  const [selectedEditModel, setSelectedEditModel] = useState(DEFAULT_EDIT_MODEL);
  const [selectedEditModelValue, setSelectedEditModelValue] = useState(
    IMAGE_EDIT_MODEL_TYPES.find((model) => model.key === DEFAULT_EDIT_MODEL)
  );
  const [editBrushWidth, setEditBrushWidth] = useState(25);

  const dialogOpenedRef = useRef(false);
  const redirectStartedRef = useRef(false);

  useEffect(() => {
    setSelectedEditModelValue(
      IMAGE_EDIT_MODEL_TYPES.find((model) => model.key === selectedEditModel)
    );
  }, [selectedEditModel]);

  useEffect(() => {
    if (!userInitiated || userFetching) return;
    if (user && user._id) return;
    if (dialogOpenedRef.current) return;
    dialogOpenedRef.current = true;
    openAlertDialog(<AuthContainer redirectTo="/image/studio" />, undefined, false, AUTH_DIALOG_OPTIONS);
  }, [userInitiated, userFetching, user, openAlertDialog]);

  useEffect(() => {
    if (!userInitiated || userFetching) return;
    if (!user || !user._id) return;
    if (redirectStartedRef.current) return;
    redirectStartedRef.current = true;

    const redirectToLastSession = async () => {
      const headers = getHeaders();
      if (!headers) {
        navigate('/image_sessions', { replace: true });
        return;
      }

      const storedSessionId = localStorage.getItem('imageSessionId');
      if (storedSessionId) {
        try {
          await axios.get(
            `${PROCESSOR_API}/image_sessions/session_details?id=${storedSessionId}`,
            headers
          );
          navigate(`/image/studio/${storedSessionId}`, { replace: true });
          return;
        } catch  {
          localStorage.removeItem('imageSessionId');
        }
      }

      try {
        const res = await axios.get(
          `${PROCESSOR_API}/image_sessions/list?page=1&limit=1&aspectRatio=All`,
          headers
        );
        const sessions = res.data?.data || [];
        const lastSession = Array.isArray(sessions) ? sessions[0] : null;
        const sessionId = lastSession?.id ?? lastSession?._id;
        if (sessionId) {
          localStorage.setItem('imageSessionId', sessionId.toString());
          navigate(`/image/studio/${sessionId}`, { replace: true });
          return;
        }
      } catch  {
        // Fall through to projects list.
      }

      navigate('/image_sessions', { replace: true });
    };

    redirectToLastSession();
  }, [userInitiated, userFetching, user, navigate]);

  if (!userInitiated || userFetching || user?._id) return <PageSkeletonLoader page="image" />;

  const dimensions = getCanvasDimensionsForAspectRatio(aspectRatio);
  return (
    <CommonContainer responsiveNavigation>
      <div className="media-editor-workspace">
        <main className="grid min-h-0 min-w-0 place-items-center overflow-hidden [container-type:size]">
          <div aria-hidden="true" className="rounded-sm border border-line bg-surface-sunken shadow-lg"
            style={{
              aspectRatio: dimensions.width / dimensions.height,
              width: `min(100cqw, ${100 * dimensions.width / dimensions.height}cqh, ${dimensions.width}px)`,
            }} />
        </main>
        <div className="media-editor-tools app-panel rounded-xl border">
          <fieldset disabled className="pointer-events-none min-w-0 opacity-60">
            <ImageEditorToolbar
              currentViewDisplay={currentView}
              setCurrentViewDisplay={setCurrentView}
              promptText={promptText}
              setPromptText={setPromptText}
              submitGenerateNewRequest={() => {}}
              isGenerationPending={false}
              selectedGenerationModel={selectedGenerationModel}
              setSelectedGenerationModel={setSelectedGenerationModel}
              generationError={null}
              submitOutpaintRequest={() => {}}
              selectedEditModel={selectedEditModel}
              setSelectedEditModel={setSelectedEditModel}
              selectedEditModelValue={selectedEditModelValue}
              isOutpaintPending={false}
              outpaintError={null}
              editBrushWidth={editBrushWidth}
              setEditBrushWidth={setEditBrushWidth}
              showUploadAction={() => {}}
              onShowLibrary={() => {}}
              aspectRatio={aspectRatio}
              onEditProject={() => {}}
              onDownloadSimple={() => {}}
              onDownloadAdvanced={() => {}}
            />
          </fieldset>
        </div>
      </div>
    </CommonContainer>
  );
}
