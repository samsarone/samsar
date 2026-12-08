import { existsSync } from 'node:fs';
import { getDeploymentEdition } from './Environment.js';

const extension = new URL('../enterprise/MusicVideoSceneDelivery.mjs', import.meta.url);
let installed = false;
try {
  import.meta.resolve('@samsar/music-video-core/lip-sync');
  installed = existsSync(extension);
} catch (error) {
  if (!['ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) throw error;
}
export const isMusicVideoScene = row => row?.generationType === 'music_video_scene';
export const isMusicVideoLipSync = row => row?.generationType === 'music_video_lip_sync';
export const isMusicVideoRequest = row => isMusicVideoScene(row) || isMusicVideoLipSync(row);
export const musicVideoGenerationTypes = ['music_video_scene', 'music_video_lip_sync'];
export function musicVideoQueueFilter() {
  return installed && getDeploymentEdition() === 'production' ? {} : { generationType: { $nin: musicVideoGenerationTypes } };
}
let modulePromise;
export function musicVideoSceneDelivery() {
  if (!installed || getDeploymentEdition() !== 'production') throw new Error('Music video scene delivery is unavailable.');
  return modulePromise ??= import(extension);
}
