import { translateText as uiText } from '../../utils/localization.js';
import PublicationMosaic, { usePublicationLayout } from './PublicationMosaic.jsx';
import './CreatePublishedGallery.css';

const placeholders = [16 / 9, 9 / 16, 1].map((aspectRatio, id) => ({ id, aspectRatio }));

export default function CreatePublishedGallerySkeleton({ compact = false }) {
  const layout = usePublicationLayout();
  return (
    <div role="status" aria-label={uiText('Loading videos...')} aria-busy="true" className={compact ? 'py-4' : 'mt-9 pb-8 sm:mt-12'}>
      <span className="sr-only">{uiText('Loading videos...')}</span>
      {compact ? <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {placeholders.map(({ id }) => <div key={id} className="create-gallery-skeleton-block aspect-video rounded-xl bg-surface-muted last:hidden sm:last:block" />)}
      </div>
        : <div aria-hidden="true">
          <div className="mb-4 space-y-2">
            <div className="create-gallery-skeleton-block h-7 w-48 rounded-md bg-surface-muted" />
            <div className="create-gallery-skeleton-block h-3 w-56 max-w-full rounded-md bg-surface-muted" />
          </div>
          <PublicationMosaic items={placeholders} layout={layout} renderTile={(item) => (
            <div className="create-gallery-skeleton-block w-full rounded-xl bg-surface-muted" style={{ aspectRatio: item.aspectRatio }} />
          )} />
        </div>}
    </div>
  );
}
