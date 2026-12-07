import VidgeniePageShell from '../oneshot_editor/VidgeniePageShell.jsx';
import { SkeletonBlock, SkeletonStatus } from '../common/LoadingSkeleton.jsx';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';

export function CreateComposerSkeleton() {
  useUiLanguage();
  return (
    <SkeletonStatus label={uiText('Loading...')} data-loading-page="create" className="mx-auto w-full max-w-4xl">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-3">
          <SkeletonBlock className="h-3 w-32" />
          <SkeletonBlock className="h-8 w-48" />
          <SkeletonBlock className="h-4 w-80 max-w-full" />
        </div>
        <SkeletonBlock className="h-10 w-36" />
      </div>
      <div className="vidgenie-editor-card rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6">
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
  return <VidgeniePageShell><main className="pb-6 pt-4 sm:pt-7"><CreateComposerSkeleton /></main></VidgeniePageShell>;
}
