import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSpeakerOptionsForTTSModel,
  getSpeakerOptionsFromPayload,
  normalizeBackingTrackModelFromPayload,
  normalizeInferenceModelFromPayload,
  normalizeInferenceEffortFromPayload,
  normalizeTTSModelFromPayload,
  omitCustomTextToSpeechAdapterForTTSModel,
  resolveEffectiveInferenceModel,
  resolveEffectiveInferenceSettings,
} from './RequestModelOverrides.js';

function buildNarrative() {
  return {
    scenes: [
      { type: 'narration', speaker: 'Narrator' },
      { type: 'character', speaker: 'Marcus' },
    ],
    sounds: [
      {
        type: 'speech',
        subType: 'narration',
        actor: 'Narrator',
        gender: 'F',
        sceneIndex: 0,
        audio: 'Welcome.',
      },
      {
        type: 'speech',
        subType: 'character',
        actor: 'Marcus',
        gender: 'M',
        sceneIndex: 1,
        audio: 'Follow me.',
      },
    ],
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('normalizes request backing track aliases', () => {
  assert.equal(
    normalizeBackingTrackModelFromPayload({ backingtrack_model: 'ElevenLabs music' }),
    'ELEVENLABS_MUSIC',
  );
  assert.equal(
    normalizeBackingTrackModelFromPayload({ backing_track_model: 'elevenlabs_music' }),
    'ELEVENLABS_MUSIC',
  );
  assert.equal(
    normalizeBackingTrackModelFromPayload({ backingTrackModel: 'Lyria 3' }),
    'LYRIA3',
  );
  assert.equal(
    normalizeBackingTrackModelFromPayload({ musicProvider: 'Lyria 2' }),
    'LYRIA3',
  );
  assert.equal(normalizeBackingTrackModelFromPayload({}), null);
});

test('normalizes request TTS model aliases', () => {
  assert.equal(normalizeTTSModelFromPayload({ tts_model: 'OpenAI' }), 'OPENAI');
  assert.equal(normalizeTTSModelFromPayload({ ttsModel: 'eleven labs' }), 'ELEVENLABS');
  assert.equal(normalizeTTSModelFromPayload({ tts_provider: 'Google TTS' }), 'GOOGLE');
  assert.equal(normalizeTTSModelFromPayload({}), null);
});

test('normalizes request inference model aliases', () => {
  assert.equal(normalizeInferenceModelFromPayload({ inference_model: 'GPT 6.2 Astra' }), 'gpt-6.2-astra');
  assert.equal(
    normalizeInferenceModelFromPayload({ inference_model: 'GPT 6.2 Astra High' }),
    'gpt-6.2-astra',
  );
  assert.equal(
    normalizeInferenceModelFromPayload({ inference_model: 'gpt-6.2-astra-high' }),
    'gpt-6.2-astra',
  );
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'gpt-6.2-astra' }), 'gpt-6.2-astra');
  assert.equal(
    normalizeInferenceModelFromPayload({ inferenceModel: 'GPT 6.2 Astra Extra High' }),
    'gpt-6.2-astra-xhigh',
  );
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'gpt-5.6' }), 'gpt-6.2-astra');
  assert.equal(normalizeInferenceModelFromPayload({ inference_model: 'Gemini 4 Carbon' }), 'gemini-4-carbon');
  assert.equal(normalizeInferenceModelFromPayload({ inference_model: 'GEMINI4' }), 'gemini-4-carbon');
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'gemini-4-carbon' }), 'gemini-4-carbon');
  assert.equal(normalizeInferenceModelFromPayload({ inference_model: 'Qwen 3.8' }), 'QWEN3.8');
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'qwen3.8-max' }), 'QWEN3.8');
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'QWEN3.8' }), 'QWEN3.8');
  assert.equal(normalizeInferenceModelFromPayload({ inferenceModel: 'KIMIK3' }), 'kimi-k3');
  assert.equal(normalizeInferenceModelFromPayload({ inference_model: 'Kimi K3' }), 'kimi-k3');
  assert.equal(normalizeInferenceModelFromPayload({}), null);
});

test('rejects unsupported request inference model aliases', () => {
  assert.throws(
    () => normalizeInferenceModelFromPayload({ inference_model: 'gpt-5' }),
    /GPT and Claude models accept high and xhigh effort/,
  );
  assert.throws(
    () => normalizeInferenceModelFromPayload({ inference_model: 'claude' }),
    /GPT and Claude models accept high and xhigh effort/,
  );
});

test('resolves canonical GPT 6.2 Astra plus explicit effort and legacy suffixes', () => {
  assert.equal(normalizeInferenceEffortFromPayload({ effort: 'XHIGH' }), 'xhigh');
  assert.deepEqual(
    resolveEffectiveInferenceSettings({
      inference_model: 'gpt-6.2-astra',
      effort: 'xhigh',
    }),
    { inferenceModel: 'gpt-6.2-astra-xhigh', inferenceEffort: 'xhigh' },
  );
  assert.deepEqual(
    resolveEffectiveInferenceSettings({ inference_model: 'gpt-6.2-astra-high' }),
    { inferenceModel: 'gpt-6.2-astra', inferenceEffort: 'high' },
  );
  assert.deepEqual(
    resolveEffectiveInferenceSettings({
      inference_model: 'gpt-6.2-astra-xhigh',
      effort: 'high',
    }),
    { inferenceModel: 'gpt-6.2-astra', inferenceEffort: 'high' },
  );
  assert.deepEqual(
    resolveEffectiveInferenceSettings({}, 'gpt-6.2-astra', 'xhigh'),
    { inferenceModel: 'gpt-6.2-astra-xhigh', inferenceEffort: 'xhigh' },
  );
  assert.throws(
    () => resolveEffectiveInferenceSettings({
      inference_model: 'gemini-4-carbon',
      effort: 'xhigh',
    }),
    /effort is only supported for GPT Astra, GPT Sol, Claude Opus, and Claude Fable/,
  );
});

test('resolves effective inference model from request override or account setting', () => {
  assert.equal(
    resolveEffectiveInferenceModel({ inference_model: 'GPT 6.2 Astra' }, 'gemini-4-carbon'),
    'gpt-6.2-astra',
  );
  assert.equal(
    resolveEffectiveInferenceModel({}, 'gemini-4-carbon'),
    'gemini-4-carbon',
  );
  assert.equal(resolveEffectiveInferenceModel({}, null), 'claude-fable-5.2');
});

test('reads request speaker options aliases', () => {
  const speakerOptions = { googleSpeakers: ['en-US-Standard-F'] };

  assert.equal(getSpeakerOptionsFromPayload({ speakerOptions }), speakerOptions);
  assert.equal(getSpeakerOptionsFromPayload({ speaker_options: speakerOptions }), speakerOptions);
  assert.equal(getSpeakerOptionsFromPayload({}), null);
});

test('request TTS provider limits speaker assignment to ElevenLabs', async () => {
  process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
  const { assignSpeakersToScenes } = await import('../movie_session/MovieGeneratorUtils.js');

  const speakerOptions = buildSpeakerOptionsForTTSModel('ELEVENLABS', {
    allowOpenAI: true,
    openAISpeakers: ['nova'],
  });
  const result = assignSpeakersToScenes(clone(buildNarrative()), {
    language: 'en',
    speakerOptions,
  });

  const speechSounds = result.sounds.filter((sound) => sound.type === 'speech');
  assert.equal(speechSounds.length, 2);
  assert.ok(speechSounds.every((sound) => sound.provider === 'ELEVENLABS'));
});

test('request Google TTS requires user Google speaker details', () => {
  assert.throws(
    () => buildSpeakerOptionsForTTSModel('GOOGLE', null),
    /requires configured Google TTS speaker details/,
  );
});

test('request Google TTS accepts payload Google speaker details without user settings', () => {
  const speakerOptions = buildSpeakerOptionsForTTSModel('GOOGLE', {
    googleSpeakers: ['en-US-Standard-F', 'en-US-Standard-D'],
    googleSpeakerDetails: [
      {
        value: 'en-US-Standard-F',
        languageCode: 'en-US',
        languageCodes: ['en-US'],
        ssmlGender: 'SSML_VOICE_GENDER_FEMALE',
      },
      {
        value: 'en-US-Standard-D',
        languageCode: 'en-US',
        languageCodes: ['en-US'],
        ssmlGender: 'SSML_VOICE_GENDER_MALE',
      },
    ],
  });

  assert.equal(speakerOptions.allowGoogle, true);
  assert.equal(speakerOptions.allowOpenAI, false);
  assert.equal(speakerOptions.allowElevenLabs, false);
  assert.deepEqual(speakerOptions.googleSpeakers, ['en-US-Standard-F', 'en-US-Standard-D']);
  assert.equal(speakerOptions.googleSpeakerDetails.length, 2);
  assert.equal(speakerOptions.googleSpeakerDetails[0].provider, 'GOOGLE');
  assert.equal(speakerOptions.googleSpeakerDetails[0].voiceId, 'en-US-Standard-F');
  assert.equal(speakerOptions.googleSpeakerDetails[0].languageCode, 'en-US');
  assert.deepEqual(speakerOptions.googleSpeakerDetails[0].languageCodes, ['en-US']);
  assert.equal(speakerOptions.googleSpeakerDetails[0].Gender, 'F');
  assert.equal(speakerOptions.googleSpeakerDetails[1].Gender, 'M');
});

test('request TTS speaker options override user speaker settings', () => {
  const userSpeakerOptions = {
    googleSpeakers: ['en-US-Standard-D'],
    googleSpeakerDetails: [
      {
        value: 'en-US-Standard-D',
        languageCode: 'en-US',
        ssmlGender: 'SSML_VOICE_GENDER_MALE',
      },
    ],
  };

  const speakerOptions = buildSpeakerOptionsForTTSModel(
    'GOOGLE',
    {
      googleSpeakers: ['en-US-Standard-F'],
      googleSpeakerDetails: [
        {
          value: 'en-US-Standard-F',
          languageCode: 'en-US',
          ssmlGender: 'SSML_VOICE_GENDER_FEMALE',
        },
      ],
    },
    userSpeakerOptions,
  );

  assert.deepEqual(speakerOptions.googleSpeakers, ['en-US-Standard-F']);
  assert.equal(speakerOptions.googleSpeakerDetails[0].value, 'en-US-Standard-F');
  assert.equal(speakerOptions.googleSpeakerDetails[0].Gender, 'F');
});

test('request TTS model falls back to user speaker settings when payload speakers are omitted', () => {
  const speakerOptions = buildSpeakerOptionsForTTSModel(
    'GOOGLE',
    null,
    {
      googleSpeakers: ['en-US-Standard-D'],
      googleSpeakerDetails: [
        {
          value: 'en-US-Standard-D',
          languageCode: 'en-US',
          ssmlGender: 'SSML_VOICE_GENDER_MALE',
        },
      ],
    },
  );

  assert.deepEqual(speakerOptions.googleSpeakers, ['en-US-Standard-D']);
  assert.equal(speakerOptions.googleSpeakerDetails[0].value, 'en-US-Standard-D');
  assert.equal(speakerOptions.googleSpeakerDetails[0].Gender, 'M');
});

test('request Google TTS payload speaker options drive speaker assignment', async () => {
  process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
  const { assignSpeakersToScenes } = await import('../movie_session/MovieGeneratorUtils.js');
  const speakerOptions = buildSpeakerOptionsForTTSModel('GOOGLE', {
    googleSpeakers: ['en-US-Standard-F', 'en-US-Standard-D'],
    googleSpeakerDetails: [
      {
        value: 'en-US-Standard-F',
        languageCode: 'en-US',
        ssmlGender: 'SSML_VOICE_GENDER_FEMALE',
      },
      {
        value: 'en-US-Standard-D',
        languageCode: 'en-US',
        ssmlGender: 'SSML_VOICE_GENDER_MALE',
      },
    ],
  });

  const result = assignSpeakersToScenes(clone(buildNarrative()), {
    language: 'en',
    speakerOptions,
  });

  const narration = result.sounds.find((sound) => sound.subType === 'narration');
  const character = result.sounds.find((sound) => sound.subType === 'character');
  assert.equal(narration.provider, 'GOOGLE');
  assert.equal(narration.speaker, 'en-US-Standard-F');
  assert.equal(narration.speakerDetails.Gender, 'F');
  assert.equal(character.provider, 'GOOGLE');
  assert.equal(character.speaker, 'en-US-Standard-D');
  assert.equal(character.speakerDetails.Gender, 'M');
});

test('request TTS model suppresses custom text-to-speech adapter only', () => {
  assert.deepEqual(
    omitCustomTextToSpeechAdapterForTTSModel({
      base_url: 'https://example.test',
      text_to_speech: '/speech',
      text_to_music: '/music',
    }, 'OPENAI'),
    {
      base_url: 'https://example.test',
      text_to_music: '/music',
    },
  );
  assert.equal(
    omitCustomTextToSpeechAdapterForTTSModel({
      base_url: 'https://example.test',
      text_to_speech: '/speech',
    }, 'OPENAI'),
    null,
  );
});

for (const model of ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2']) {
  test(`${model} supports both effort levels at request ingestion`, () => {
    for (const effort of ['high', 'xhigh']) {
      assert.deepEqual(resolveEffectiveInferenceSettings({ inference_model: model, effort }), {
        inferenceModel: model + (effort === 'xhigh' ? '-xhigh' : ''), inferenceEffort: effort,
      });
    }
  });
}
