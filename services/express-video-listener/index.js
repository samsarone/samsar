import { listenToPendingGenerations } from './src/ExpressListener.js';
import { installStructuredLogger } from './src/utils/StructuredLogger.js';
import { existsSync } from 'node:fs';
import { getDeploymentEdition } from './src/utils/EnvironmentUtils.js';

installStructuredLogger({
  serviceName: process.env.SERVICE_NAME || 'samsar_express_video_listener',
  component: 'express_listener_entry',
});

listenToPendingGenerations().catch((error) => {
  console.error('Express video listener failed to start', error);
  process.exit(1);
});

const musicVideoListener = new URL('./src/enterprise/MusicVideoListener.mjs', import.meta.url);
if (getDeploymentEdition() === 'production' && existsSync(musicVideoListener)) {
  import(musicVideoListener)
    .then(({ listenToMusicVideoSessions }) => listenToMusicVideoSessions())
    .catch(error => console.error('Music-video listener failed to start', error));
}
