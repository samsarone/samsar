import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveRequestInferenceAuthorization,
  resolveRequestInferenceModel,
  resolveRequestInferenceSettings,
  withInferenceAuthorization,
} from './RequestInferenceModel.js';

test('request model wins over session and saved user model', () => {
  assert.equal(resolveRequestInferenceModel({
    request: { inferenceModel: 'QWEN3.8' },
    session: { expressGenerationInferenceModel: 'gemini-4-carbon' },
    user: { selectedInferenceModel: 'gpt-6.2-astra' },
  }), 'QWEN3.8');
});

test('queued payload fallback wins when the refreshed retry row has no model', () => {
  assert.equal(resolveRequestInferenceModel({
    request: {},
    fallbackRequest: { expressGenerationInferenceModel: 'QWEN3.8' },
    session: { expressGenerationInferenceModel: 'gemini-4-carbon' },
  }), 'QWEN3.8');
});

test('session generation override wins over saved user setting', () => {
  assert.equal(resolveRequestInferenceModel({
    session: {
      expressGenerationInferenceModel: 'QWEN3.8',
      inferenceModel: 'gemini-4-carbon',
    },
    user: { selectedInferenceModel: 'gpt-6.2-astra' },
  }), 'QWEN3.8');
});

test('falls back to saved user setting and normalizes aliases', () => {
  assert.equal(resolveRequestInferenceModel({
    user: { selectedInferenceModel: 'Qwen 3.8 Max' },
  }), 'QWEN3.8');
});

test('keeps Kimi K3 as the express-generation inference override', () => {
  assert.equal(resolveRequestInferenceModel({
    request: { expressGenerationInferenceModel: 'Kimi K3' },
    session: { expressGenerationInferenceModel: 'gpt-6.2-astra' },
  }), 'kimi-k3');
});

test('inference authorization follows request, queued fallback, session, then user precedence', () => {
  assert.equal(resolveRequestInferenceAuthorization({
    request: { selectedInferenceModelAuthorization: 'native' },
    fallbackRequest: { selectedInferenceModelAuthorization: 'deployed' },
    session: { selectedInferenceModelAuthorization: 'deployed' },
    user: { selectedInferenceModelAuthorization: 'deployed' },
  }), 'native');
  assert.equal(resolveRequestInferenceAuthorization({
    fallbackRequest: { inference_model_authorization: 'deployed' },
    session: { selectedInferenceModelAuthorization: 'native' },
    user: { selectedInferenceModelAuthorization: 'native' },
  }), 'deployed');
  assert.equal(resolveRequestInferenceAuthorization({
    session: { expressGenerationInferenceModelAuthorization: 'native' },
    user: { selectedInferenceModelAuthorization: 'deployed' },
  }), 'native');
  assert.equal(resolveRequestInferenceAuthorization({
    user: { selectedInferenceModelAuthorization: 'deployed' },
  }), 'deployed');
});

test('inference settings keep authorization absent for automatic provider fallback', () => {
  assert.deepEqual(resolveRequestInferenceSettings({
    request: { inferenceModel: 'QWEN3.8' },
  }), {
    model: 'QWEN3.8',
    authorization: undefined,
  });

  const payload = { model: 'QWEN3.8', messages: [] };
  assert.equal(withInferenceAuthorization(payload), payload);
  assert.deepEqual(withInferenceAuthorization(payload, 'Samsar API Key'), {
    ...payload,
    authorization: 'deployed',
  });
});

test('inference settings preserve saved effort and explicit legacy override precedence', () => {
  assert.deepEqual(resolveRequestInferenceSettings({
    session: { inferenceModel: 'gpt-6.2-astra', inferenceEffort: 'xhigh' },
  }), {
    model: 'gpt-6.2-astra-xhigh',
    effort: 'xhigh',
    authorization: undefined,
  });
  assert.deepEqual(resolveRequestInferenceSettings({
    request: { inferenceModel: 'gpt-6.2-astra-xhigh', effort: 'high' },
  }), {
    model: 'gpt-6.2-astra',
    effort: 'high',
    authorization: undefined,
  });
});

for (const model of ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2']) {
  test(`${model} retains queued model and effort ahead of changed user preferences`, () => {
    assert.deepEqual(resolveRequestInferenceSettings({
      fallbackRequest: { inferenceModel: model, inferenceEffort: 'xhigh' },
      user: { selectedInferenceModel: 'gpt-6.2-astra', selectedInferenceEffort: 'high' },
    }), { model: `${model}-xhigh`, effort: 'xhigh', authorization: undefined });
    assert.deepEqual(resolveRequestInferenceSettings({
      request: { inferenceModel: `${model}-xhigh`, effort: 'high' },
    }), { model, effort: 'high', authorization: undefined });
  });
}

test('an unavailable default leaves settings empty and preserves a saved model', () => {
  assert.deepEqual(resolveRequestInferenceSettings({ fallback: '' }), { model: '', authorization: undefined });
  assert.equal(resolveRequestInferenceModel({
    user: { selectedInferenceModel: 'claude-opus-5.5' }, fallback: '',
  }), 'claude-opus-5.5');
});
