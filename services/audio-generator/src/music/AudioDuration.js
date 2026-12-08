import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffprobeStatic from 'ffprobe-static';
import { AUDIO_FFPROBE_THREAD_OPTIONS } from '../utils/FfmpegResources.js';
import { isDockerRuntime } from '../util/environmentUtils.js';

const run = promisify(execFile);

function getAudioDurationFromMetadata(audioMetadata) {
  const audioStream = audioMetadata.streams?.find(stream => stream.codec_type === 'audio');
  if (!audioStream) return null;
  const metadataDuration = Number(audioMetadata?.format?.duration);
  if (Number.isFinite(metadataDuration) && metadataDuration > 0) {
    return metadataDuration;
  }

  const streamDuration = Number(audioStream.duration);
  if (Number.isFinite(streamDuration) && streamDuration > 0) {
    return streamDuration;
  }

  return null;
}

export async function getAudioDurationSeconds(localAudioPath) {
  // Other audio adapters change fluent-ffmpeg's global binary path. Resolve the
  // worker's own binary so the final master can also be probed on native macOS.
  const binary = process.env.FFPROBE_PATH || (isDockerRuntime() ? '/usr/bin/ffprobe' : ffprobeStatic.path || 'ffprobe');
  const { stdout } = await run(binary, [
    '-v', 'error', ...AUDIO_FFPROBE_THREAD_OPTIONS, '-show_entries', 'format=duration:stream=codec_type,duration',
    '-of', 'json', '-i', localAudioPath,
  ], { timeout: 30_000 });
  const audioDuration = getAudioDurationFromMetadata(JSON.parse(stdout));
  if (!Number.isFinite(audioDuration) || audioDuration <= 0) {
    throw new Error(`Unable to determine audio duration for ${localAudioPath}`);
  }

  return audioDuration;
}
