// Every service declares the entire VideoSession document. Scope defaults to
// their original writers so merely hydrating or editing an old session does
// not add charge markers, change media settings, or initialize sparse keys.
export function videoSessionWriter(service = 'processor') {
  return {
    processor: service === 'processor',
    generator: service === 'generator',
    express: service === 'express-video-listener',
    aiVideo: service === 'ai-video-layer-generator',
    audio: service === 'audio-generator',
    assistant: service === 'assistant-query-processor',
    frames: service === 'frames-processor',
    renderer: service === 'video-generator',
    task: service === 'task-processor',
  };
}
