export const HAPPY_WAN_MODEL = 'HAPPYWANI2V';
export const HAPPY_WAN_FAL_ENDPOINT = 'alibaba/happy-wan/image-to-video';

export function happyWanDuration(value = 5) {
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 2 || seconds > 45) {
    throw new Error('HappyWan requires a whole duration from 2 to 45 seconds.');
  }
  return seconds;
}

export function buildHappyWanInput(payload) {
  const image = payload.startImage || payload.start_image_url || payload.imageUrl || payload.imageURL || payload.image_url;
  if (!image || !payload.prompt?.trim()) throw new Error('HappyWan requires an opening frame and a prompt.');
  return {
    prompt: payload.prompt.trim(),
    start_image_url: image,
    duration: happyWanDuration(payload.duration),
    resolution: '720p',
    aspect_ratio: 'adaptive',
    audio: (payload.generateAudio ?? payload.generate_audio ?? payload.isAudioVideoGeneration) === true,
  };
}
