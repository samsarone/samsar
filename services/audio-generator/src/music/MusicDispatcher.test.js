import assert from 'node:assert/strict';
import test from 'node:test';

process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';
process.env.CURRENT_ENV = 'docker';
process.env.FAL_API_KEY = 'fal-test-key';
process.env.ELEVENLABS_API_KEY = 'elevenlabs-test-key';
delete process.env.SAMSAR_FORCE_EXTERNAL_AUDIO;
delete process.env.SAMSAR_DOCKER_AUDIO_PROVIDER_ROUTING_ENABLED;

const { resolveMusicProvider } = await import('./MusicProviderResolver.js');

test('production uses native ElevenLabs for new music and retains the adapter for submitted jobs', t => {
  const previous = process.env.SAMSAR_DEPLOYMENT_EDITION;
  t.after(() => { if (previous === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION; else process.env.SAMSAR_DEPLOYMENT_EDITION = previous; });
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  const music = { model: 'ELEVENLABS_MUSIC', pipelineType: 'T2MV' };
  assert.equal(resolveMusicProvider({ ...music, status: 'INIT' }), 'elevenlabs');
  assert.equal(resolveMusicProvider({ ...music, status: 'INIT', externalAudioApiRequest: true }), 'elevenlabs');
  assert.equal(resolveMusicProvider({ ...music, status: 'PENDING', generationId: 'issued', submittedAdapter: 'fal' }), 'fal');
});

test('keeps Docker ELEVENLABS_MUSIC routing ElevenLabs-first for external installs', () => {
  assert.equal(
    resolveMusicProvider({
      model: 'ELEVENLABS_MUSIC',
      status: 'INIT',
    }),
    'elevenlabs'
  );
});

test('routes internal Samsar external audio ELEVENLABS_MUSIC requests to Fal', () => {
  assert.equal(
    resolveMusicProvider({
      model: 'ELEVENLABS_MUSIC',
      status: 'INIT',
      generationMeta: {
        externalAudioApiRequest: true,
        externalAudioRoute: 'text_to_music',
      },
    }),
    'fal'
  );
});
