import { existsSync } from 'node:fs';
import { getDeploymentEdition } from './src/utils/DeploymentEnvironment.js';
import { getPendingVideoRequestsAndProcess } from './src/GenerationProcessor.js';
import { installStructuredLogger } from './src/utils/StructuredLogger.js';

installStructuredLogger({
  serviceName: process.env.SERVICE_NAME || 'samsar_video_generator',
  component: 'generation_processor_entry',
});

export async function processPendingVideoGenerations() 
{
  await getPendingVideoRequestsAndProcess();    
}

processPendingVideoGenerations().catch((error) => {
  console.error('Video generator failed to start', error);
  process.exit(1);
});

const musicVideoRender = new URL('./src/enterprise/MusicVideoRender.mjs', import.meta.url);
if (getDeploymentEdition() === 'production' && existsSync(musicVideoRender)) {
  import(musicVideoRender)
    .then(({ listenToMusicVideoRenders }) => listenToMusicVideoRenders())
    .catch(error => console.error('Music-video final renderer failed to start', error.name));
}
