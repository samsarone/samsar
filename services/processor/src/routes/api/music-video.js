import { existsSync } from 'node:fs';
import express from 'express';
import { getDeploymentEdition } from '../../utils/EnvironmentUtils.js';

const extension = '@samsar/music-video/sessions';
const router = express.Router();
let handler;

router.use(async (req, res, next) => {
  const unavailable = () => res.status(501).json({ error: 'The music-video creator is unavailable in this deployment.' });
  if (getDeploymentEdition() !== 'production') return unavailable();
  try {
    if (!handler) {
      // A service can install the schemas without installing the creator.
      if (!existsSync(new URL('../../enterprise/music-video/adapters/creator-api.mjs', import.meta.url))) return unavailable();
      try {
        import.meta.resolve(extension);
      } catch (error) {
        if (['ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) return unavailable();
        throw error;
      }
      const { createProcessorMusicVideoRouter } = await import('../../enterprise/MusicVideoCreatorHost.mjs');
      handler = createProcessorMusicVideoRouter(express.Router());
    }
    return handler(req, res, next);
  } catch (error) {
    return next(error);
  }
});

export default router;
