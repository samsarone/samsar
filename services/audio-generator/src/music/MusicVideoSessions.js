import { existsSync } from 'node:fs';
import path from 'node:path';
import AudioGeneration from '../schema/AudioGeneration.js';
import { getDeploymentEdition } from '../util/environmentUtils.js';
import { getProcessorAssetsV2Path, toAssetsV2RelativePath } from '../utils/AssetPaths.js';
import { getAudioDurationSeconds } from './AudioDuration.js';

function measureMaster({ _id, musicVideoSessionId, localAudioPath }) {
  const parts = ['video', 'audio', String(musicVideoSessionId), String(_id), path.posix.basename(localAudioPath)];
  if (parts.at(-1) === '..' || toAssetsV2RelativePath(...parts) !== localAudioPath) {
    throw new Error('Music master path does not match the audio session.');
  }
  return getAudioDurationSeconds(getProcessorAssetsV2Path(...parts));
}

let storePromise;
export function musicVideoSessions() {
  if (getDeploymentEdition() !== 'production') return null;
  if (!storePromise) {
    if (!existsSync(new URL('../enterprise/music-video/src/session-store.js', import.meta.url))) return null;
    try {
      import.meta.resolve('@samsar/music-video/sessions');
    } catch (error) {
      if (['ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) return null;
      throw error;
    }
    storePromise = import('../enterprise/music-video/src/session-store.js')
      .then(({ createMusicVideoSessionStore }) => createMusicVideoSessionStore(AudioGeneration, measureMaster));
  }
  return storePromise;
}

export async function settleMusicVideoAudio(row, outcome) {
  const sessions = await musicVideoSessions();
  if (!sessions || !await sessions.settle(row, outcome)) throw new Error('Music-video audio session does not match the generation.');
}
