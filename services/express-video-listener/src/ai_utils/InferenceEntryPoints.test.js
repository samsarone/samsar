import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import OpenAI from 'openai';

import { getDescriptionForImage } from './Vision.js';
import {
  sendAssistantMessageRequest,
} from '../ai_video/assistant/OpenAi.js';

const ENV_KEYS = [
  'CURRENT_ENV',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'SAMSAR_API_KEY',
  'SAMSAR_DEPLOYMENT_EDITION',
  'SAMSAR_EDITION',
  'SAMSAR_EXTERNAL_INFERENCE_MAX_RETRIES',
  'SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH',
  'SAMSAR_PROVIDER_USAGE_AUDIT_ENABLED',
  'SAMSAR_RUNTIME',
];
const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

function resetEnv() {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
}

function configurePreferences(t, {
  edition = 'standalone',
  providers = ['openrouter', 'openai'],
} = {}) {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'samsar-express-entry-'));
  const preferencePath = path.join(temporaryDirectory, 'model-adapter-preferences.json');
  t.after(() => fs.rmSync(temporaryDirectory, { recursive: true, force: true }));
  fs.writeFileSync(preferencePath, JSON.stringify({
    modelProviderPriority: {
      'gpt-6.2-astra': providers,
    },
  }));
  Object.assign(process.env, {
    CURRENT_ENV: edition === 'standalone' ? 'docker' : edition,
    OPENAI_API_KEY: `openai-${edition}-key`,
    OPENROUTER_API_KEY: `openrouter-${edition}-key`,
    SAMSAR_DEPLOYMENT_EDITION: edition,
    SAMSAR_EXTERNAL_INFERENCE_MAX_RETRIES: '0',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
    SAMSAR_PROVIDER_USAGE_AUDIT_ENABLED: 'false',
  });
  delete process.env.SAMSAR_API_KEY;
}

test.afterEach(resetEnv);

test('assistant forwards a caller-supplied JSON schema to the configured inference transport', async t => {
  ENV_KEYS.forEach(key => delete process.env[key]);
  configurePreferences(t, { providers: ['openai'] });
  const schema = { type: 'object', properties: { concept: { type: 'string' } }, required: ['concept'], additionalProperties: false };
  const format = { type: 'json_schema', json_schema: { name: 'example', strict: true, schema } };
  const post = t.mock.method(OpenAI.prototype, 'post', async (path, options) => {
    assert.equal(path, '/responses');
    assert.deepEqual(options.body.text.format, { type: 'json_schema', ...format.json_schema });
    return { id: 'structured-response', model: 'gpt-6.2-astra', output_text: '{"concept":"fixture"}' };
  });
  const message = await sendAssistantMessageRequest([{ role: 'user', content: 'Fixture' }], 'gpt-6.2-astra', undefined, {}, format);
  assert.equal(post.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(message.content), { concept: 'fixture' });
});

test('assistant entry point advances from reordered OpenRouter to native OpenAI', async (t) => {
  ENV_KEYS.forEach((key) => delete process.env[key]);
  configurePreferences(t);
  const attempts = [];

  t.mock.method(OpenAI.Chat.Completions.prototype, 'create', async () => {
    attempts.push('openrouter');
    const error = new Error('OpenRouter rate limited');
    error.status = 429;
    throw error;
  });
  t.mock.method(OpenAI.prototype, 'post', async () => {
    attempts.push('openai');
    return {
      id: 'native-response',
      model: 'gpt-6.2-astra',
      output_text: 'native assistant response',
    };
  });

  const response = await sendAssistantMessageRequest(
    [{ role: 'user', content: 'Generate a prompt.' }],
    'gpt-6.2-astra',
  );

  assert.equal(response.content, 'native assistant response');
  assert.deepEqual(attempts, ['openrouter', 'openai']);
});

test('vision entry point advances through the saved standalone adapter order', async (t) => {
  ENV_KEYS.forEach((key) => delete process.env[key]);
  configurePreferences(t);
  const attempts = [];

  t.mock.method(OpenAI.Chat.Completions.prototype, 'create', async () => {
    attempts.push('openrouter');
    const error = new Error('OpenRouter connection refused');
    error.code = 'ECONNREFUSED';
    throw error;
  });
  t.mock.method(OpenAI.prototype, 'post', async () => {
    attempts.push('openai');
    return {
      id: 'native-vision-response',
      model: 'gpt-6.2-astra',
      output_text: 'native vision description',
    };
  });

  const response = await getDescriptionForImage(
    'data:image/png;base64,aW1hZ2U=',
    'gpt-6.2-astra',
  );

  assert.equal(response, 'native vision description');
  assert.deepEqual(attempts, ['openrouter', 'openai']);
});

test('assistant and vision entry points ignore standalone preferences in production and staging', async (t) => {
  ENV_KEYS.forEach((key) => delete process.env[key]);
  const attempts = [];

  t.mock.method(OpenAI.Chat.Completions.prototype, 'create', async () => {
    attempts.push('openrouter');
    throw new Error('production must not select saved OpenRouter preference');
  });
  t.mock.method(OpenAI.prototype, 'post', async () => {
    attempts.push('openai');
    return {
      id: `native-${attempts.length}`,
      model: 'gpt-6.2-astra',
      output_text: 'production native response',
    };
  });

  for (const edition of ['production', 'staging']) {
    configurePreferences(t, { edition });
    const assistantResponse = await sendAssistantMessageRequest(
      [{ role: 'user', content: 'Generate a prompt.' }],
      'gpt-6.2-astra',
    );
    const visionResponse = await getDescriptionForImage(
      'data:image/png;base64,aW1hZ2U=',
      'gpt-6.2-astra',
    );

    assert.equal(assistantResponse.content, 'production native response');
    assert.equal(visionResponse, 'production native response');
  }
  assert.deepEqual(attempts, ['openai', 'openai', 'openai', 'openai']);
});
