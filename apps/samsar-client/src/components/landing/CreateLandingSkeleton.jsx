import { VIDGENIE_EDITOR_CLASS, VIDGENIE_CARD_CLASS } from '../oneshot_editor/vidgenieLayout.js';
import VidgeniePageShell from '../oneshot_editor/VidgeniePageShell.jsx';
import { SkeletonBlock, SkeletonStatus } from '../common/LoadingSkeleton.jsx';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';

export function CreateComposerSkeleton() {
  useUiLanguage();
  return (
    <SkeletonStatus label={uiText('Loading...')} data-loading-page="create" className={VIDGENIE_CARD_CLASS}>
      <div className="video-composer-header">
        <SkeletonBlock className="h-6 w-32 max-w-[45%]" />
        <SkeletonBlock className="h-8 w-24 max-w-[40%]" />
      </div>
      <div className="mt-4">
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <SkeletonBlock className="h-5 w-36 max-w-full" />
          <div className="col-span-2 row-start-2 grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:flex">
            <SkeletonBlock className="h-11 w-full rounded-lg sm:w-28" />
            <SkeletonBlock className="h-11 w-full rounded-lg sm:w-36" />
          </div>
          <SkeletonBlock className="col-start-2 row-start-1 h-11 w-24 sm:col-start-3 sm:h-9" />
        </div>
        <SkeletonBlock className="h-40 w-full rounded-xl sm:h-44" />
        <div className="mt-3 flex justify-between gap-3">
          <SkeletonBlock className="h-3 w-56 max-w-[70%]" />
          <SkeletonBlock className="h-3 w-16" />
        </div>
        <div className="mt-4 flex justify-between gap-3 border-t border-line pt-4">
          <SkeletonBlock className="h-9 w-20" />
          <SkeletonBlock className="h-11 w-36" />
        </div>
      </div>
    </SkeletonStatus>
  );
}

export default function CreateLandingSkeleton() {
  return <VidgeniePageShell><main className={VIDGENIE_EDITOR_CLASS}><CreateComposerSkeleton /></main></VidgeniePageShell>;
}
