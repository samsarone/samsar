import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { workspaceRoot } from './harness.mjs';

const standalone = existsSync(join(workspaceRoot, 'deploy/compose/docker-compose.yml'));
const hasMail = existsSync(join(workspaceRoot, 'services/mail-processor/package.json'));
export const mailTestOptions = {
  skip: standalone && !hasMail && 'The standalone distribution excludes the production mail worker.',
};

export const galleryCollections = {
  GalleryPublication: 'gallery_publications',
  GalleryRecommendationCache: 'gallery_recommendation_cache',
  GalleryTaxonomyEntry: 'gallery_taxonomy_entries',
  GalleryWatchHistory: 'gallery_watch_history',
  GallerySyncState: 'gallery_sync_state',
};
