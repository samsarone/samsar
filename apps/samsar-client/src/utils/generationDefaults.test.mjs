import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveGenerationModelDefaults,
  resolveCreateDefaults,
  resolveDefaultTextModel,
  resolvePreferredGenerationModelOption,
} from './generationDefaults.mjs';

test('Create preferences are independent, normalized and fall back for older accounts', () => {
  assert.deepEqual(resolveCreateDefaults(), {
    inferenceModel: 'claude-fable-5.2', imageModel: 'GPTIMAGE2.5', videoModel: 'HAPPYWANI2V',
    inferenceEffort: 'high', duration: 60, aspectRatio: '16:9', enableSubtitles: false, subtitleLanguage: '',
  });
  const user = { selectedInferenceModel: 'gpt-6.1-sol-xhigh', agentImageModel: 'SEEDREAM', createDefaults: {
    imageModel: 'GPTIMAGE2.6', videoModel: 'VEO3.1I2VFAST', duration: 90, aspectRatio: '9:16', enableSubtitles: true, subtitleLanguage: 'ja',
  } };
  assert.deepEqual(resolveCreateDefaults(user), {
    inferenceModel: 'gpt-6.1-sol', imageModel: 'GPTIMAGE2.5', videoModel: 'VEO3.1I2VFAST',
    inferenceEffort: 'xhigh', duration: 90, aspectRatio: '9:16', enableSubtitles: true, subtitleLanguage: 'ja',
  });
  assert.equal(user.agentImageModel, 'SEEDREAM');
  assert.equal(resolveCreateDefaults({ createDefaults: { duration: 999, aspectRatio: 'bogus' } }).duration, 60);
  assert.equal(resolveCreateDefaults({ createDefaults: { duration: 30 } }).duration, 30);
});

test('new users get Claude Fable 5.2, GPT Image 2.6 and HappyWan', () => {
  assert.deepEqual(resolveGenerationModelDefaults(), {
    inferenceModel: 'claude-fable-5.2', assistantModel: 'claude-fable-5.2',
    imageModel: 'GPTIMAGE2.5', videoModel: 'HAPPYWANI2V',
  });
});

test('saved model choices and reasoning effort remain explicit', () => {
  assert.deepEqual(resolveGenerationModelDefaults({
    selectedInferenceModel: 'gpt-6.2-astra', selectedAssistantModel: 'claude-fable-5.2-xhigh',
    agentImageModel: 'SEEDREAM', agentVideoModel: 'VEO3.1I2VFAST',
  }), {
    inferenceModel: 'gpt-6.2-astra', assistantModel: 'claude-fable-5.2-xhigh',
    imageModel: 'SEEDREAM', videoModel: 'VEO3.1I2VFAST',
  });
});

test('standalone defaults prefer configured Fable and otherwise use an available model', () => {
  const available = ['gemini-4-carbon', 'claude-fable-5.2'];
  assert.equal(resolveDefaultTextModel(available), 'claude-fable-5.2');
  const fallback = resolveDefaultTextModel(['gemini-4-neon']);
  assert.equal(resolveGenerationModelDefaults({}, fallback).assistantModel, 'gemini-4-neon');
  assert.equal(resolveCreateDefaults({}, fallback).inferenceModel, 'gemini-4-neon');
  assert.equal(resolveCreateDefaults({ createDefaults: { inferenceModel: 'claude-opus-5.5' } }, fallback).inferenceModel, 'claude-opus-5.5');
});

test('current image request names and saved Kling aliases use canonical routing keys', () => {
  const defaults = resolveGenerationModelDefaults({ agentImageModel: 'gptimage2.6', agentVideoModel: 'KLINGIMGTOVID3PRO' });
  assert.equal(defaults.imageModel, 'GPTIMAGE2.5');
  assert.equal(defaults.videoModel, 'KLINGIMGTOVID4');
});

test('available model selection honors browser then account preferences and defaults', () => {
  const options = ['VEO3.1I2VFAST', 'KLINGIMGTOVID4', 'VEO3.1I2V'].map((value) => ({ value }));
  const preference = { savedValue: 'VEO3.1I2V', userValue: 'VEO3.1I2VFAST', defaultValue: 'KLINGIMGTOVID4' };
  assert.equal(resolvePreferredGenerationModelOption(options, preference).value, 'VEO3.1I2V');
  assert.equal(resolvePreferredGenerationModelOption(options, { ...preference, savedValue: '' }).value, 'VEO3.1I2VFAST');
  assert.equal(resolvePreferredGenerationModelOption(options, { defaultValue: 'KLINGIMGTOVID4' }).value, 'KLINGIMGTOVID4');
  assert.equal(resolvePreferredGenerationModelOption([options[0]], { defaultValue: 'KLINGIMGTOVID4' }).value, 'VEO3.1I2VFAST');
  assert.equal(resolvePreferredGenerationModelOption([], preference), null);
});
