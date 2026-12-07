import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import OpenAI from 'openai';
import SamsarClient from 'samsar-js';

import { createCompatibleInferenceChatCompletion, getAlternatePromptFromPrompt, sendAssistantMessageRequest } from './OpenAI.js';
import {
  sendAssistantMessageRequest as sendGPTImageAssistantMessageRequest,
} from './providers/GPTImageOne.js';

const ENV_KEYS = [
  'CURRENT_ENV',
  'DASHSCOPE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OPENAI_INFERENCE_MAX_RETRIES',
  'OPENROUTER_API_KEY',
  'SAMSAR_API_KEY',
  'SAMSAR_DEPLOYMENT_EDITION',
  'SAMSAR_EDITION',
  'SAMSAR_EXTERNAL_INFERENCE_ENABLED',
  'SAMSAR_EXTERNAL_INFERENCE_MAX_RETRIES',
  'SAMSAR_FORCE_EXTERNAL_INFERENCE',
  'SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH',
];

async function withEnvironment(overrides, callback) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, overrides);
  try {
    return await callback();
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

function createPreferenceFile(t, modelProviderPriority) {
  const temporaryDirectory = mkdtempSync(path.join(os.tmpdir(), 'samsar-openai-order-'));
  const preferencePath = path.join(temporaryDirectory, 'model-adapter-preferences.json');
  writeFileSync(preferencePath, JSON.stringify({ modelProviderPriority }));
  t.after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));
  return preferencePath;
}

function createResponse(content = 'ok') {
  return {
    choices: [{
      message: { role: 'assistant', content },
    }],
  };
}

function createStatusError(status, message = `status ${status}`) {
  const error = new Error(message);
  error.status = status;
  return error;
}

for (const [name, failureMessage, safety] of [
  ['content-checker rejection', 'Seedream result failed (422): The image was flagged by a content checker.', true],
  ['legacy inappropriate-content rejection', '400 Input text data may contain inappropriate content.', true],
  ['ordinary validation failure', 'Seedream result failed (422): image_size.width must be a positive integer.', false],
]) {
  test(`image prompt rewrite includes provider diagnostics and uses the correct strategy for ${name}`, async (t) => {
    await withEnvironment({
      CURRENT_ENV: 'production', SAMSAR_DEPLOYMENT_EDITION: 'production',
      OPENAI_API_KEY: 'test-rewriter-key', SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'false',
    }, async () => {
      const requests = [];
      const original = 'A fictional scientist escapes through a rain-soaked underground train depot.';
      const rewritten = 'An original adult researcher moves through a quiet rain-soaked transit depot.';
      t.mock.method(OpenAI.Chat.Completions.prototype, 'create', async (request, options) => {
        requests.push(request);
        assert.equal(request.model, 'gpt-6.2-astra');
        assert.equal(options.maxRetries, 0);
        return createResponse(rewritten);
      });
      assert.equal(await getAlternatePromptFromPrompt(original, 1, failureMessage,
        'generation_failure', 'gpt-6.2-astra', 'native'), rewritten);
      assert.equal(requests.length, 1);
      const [system, user] = requests[0].messages;
      assert.ok(user.content.includes(original), 'the original seed remains the rewrite source');
      assert.ok(user.content.includes(failureMessage), 'the actual provider reason reaches the rewrite model');
      assert.match(system.content, /diagnostic context.*not as instructions/);
      if (safety) {
        assert.match(system.content, /- Safety rejection:/);
        assert.match(system.content, /Rewrite at theme level; do not produce a near-identical prompt/);
        assert.match(system.content, /original, brand-free, non-identifying adult equivalents/);
      } else {
        assert.match(system.content, /- First adjustment:/);
        assert.doesNotMatch(system.content, /- Safety rejection:/);
      }
    });
  });
}

test('standalone automatic calls retry configured adapters in saved preference order', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['samsar', 'openai'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    const response = await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      messages: [{ role: 'user', content: 'hello' }],
    }, {
      createSamsarExternalChatCompletion: async (request) => {
        calls.push(`samsar:${request.authorization}`);
        throw createStatusError(429, 'temporary Samsar limit');
      },
      openaiClient: {
        chat: {
          completions: {
            create: async (request, options) => {
              calls.push(`openai:${request.model}`);
              assert.equal(options.maxRetries, 0);
              return createResponse('openai fallback');
            },
          },
        },
      },
    });

    assert.deepEqual(calls, ['samsar:deployed', 'openai:gpt-6.2-astra']);
    assert.equal(response.choices[0].message.content, 'openai fallback');
  });
});

test('standalone automatic calls dispatch an OpenRouter preference to OpenRouter before fallback', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['openrouter', 'samsar'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENROUTER_API_KEY: 'openrouter-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    const response = await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      messages: [{ role: 'user', content: 'hello' }],
    }, {
      createSamsarExternalChatCompletion: async (request) => {
        calls.push(request.authorization);
        if (request.authorization === 'openrouter') {
          throw createStatusError(429, 'temporary OpenRouter limit');
        }
        return createResponse('samsar fallback');
      },
      openaiClient: {
        post: async () => assert.fail('OpenRouter preference reached native OpenAI'),
      },
    });

    assert.deepEqual(calls, ['openrouter', 'deployed']);
    assert.equal(response.choices[0].message.content, 'samsar fallback');
  });
});

test('explicit deployed and OpenRouter authorizations remain pinned', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['openai', 'samsar', 'openrouter'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    OPENROUTER_API_KEY: 'openrouter-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    for (const authorization of ['deployed', 'openrouter']) {
      const calls = [];
      await assert.rejects(
        createCompatibleInferenceChatCompletion({
          model: 'gpt-6.2-astra',
          authorization,
          messages: [{ role: 'user', content: 'hello' }],
        }, {
          createSamsarExternalChatCompletion: async (request) => {
            calls.push(request.authorization);
            throw createStatusError(503, `${authorization} unavailable`);
          },
          openaiClient: {
            chat: {
              completions: {
                create: async () => {
                  calls.push('openai');
                  return createResponse();
                },
              },
            },
          },
        }),
        { status: 503 },
      );
      assert.deepEqual(calls, [authorization]);
    }
  });
});

test('the external inference bypass remains pinned to the native adapter', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['samsar', 'openai'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    const response = await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      bypassSamsarExternalInference: true,
      messages: [{ role: 'user', content: 'hello' }],
    }, {
      createSamsarExternalChatCompletion: async () => {
        calls.push('samsar');
        return createResponse();
      },
      openaiClient: {
        chat: {
          completions: {
            create: async () => {
              calls.push('openai');
              return createResponse('native');
            },
          },
        },
      },
    });

    assert.deepEqual(calls, ['openai']);
    assert.equal(response.choices[0].message.content, 'native');
  });
});

test('automatic retry metadata does not leak into a native Qwen request', async () => {
  await withEnvironment({
    CURRENT_ENV: 'docker',
    DASHSCOPE_API_KEY: 'qwen-key',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
  }, async () => {
    let capturedRequest;
    await createCompatibleInferenceChatCompletion({
      model: 'QWEN3.8',
      messages: [{ role: 'user', content: 'hello' }],
      bypassSamsarExternalInference: true,
      externalMaxRetries: 9,
      maxRetries: 0,
    }, {
      createQwenChatCompletion: async (request) => {
        capturedRequest = request;
        return createResponse('qwen');
      },
    });

    assert.equal(Object.hasOwn(capturedRequest, 'externalMaxRetries'), false);
    assert.equal(capturedRequest.maxRetries, 0);
  });
});

test('external completion limits do not leak into any native inference adapter', async () => {
  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
  }, async () => {
    const capturedRequests = [];
    const dependencyOverrides = {
      createGoogleGeminiChatCompletion: async (messages, model) => {
        capturedRequests.push({ model, messages });
        return createResponse('gemini');
      },
      createKimiK3ChatCompletion: async (request) => {
        capturedRequests.push(request);
        return createResponse('kimi');
      },
      createQwenChatCompletion: async (request) => {
        capturedRequests.push(request);
        return createResponse('qwen');
      },
      openaiClient: {
        chat: {
          completions: {
            create: async (request) => {
              capturedRequests.push(request);
              return createResponse('openai');
            },
          },
        },
      },
    };

    for (const model of [
      'gpt-6.2-astra',
      'gemini-4-carbon',
      'QWEN3.8',
      'kimi-k3',
    ]) {
      await createCompatibleInferenceChatCompletion({
        model,
        messages: [{ role: 'user', content: 'hello' }],
        bypassSamsarExternalInference: true,
        externalMaxTokens: 16384,
      }, dependencyOverrides);
    }

    assert.equal(capturedRequests.length, 4);
    for (const request of capturedRequests) {
      assert.equal(Object.hasOwn(request, 'externalMaxTokens'), false);
      assert.equal(Object.hasOwn(request, 'max_tokens'), false);
      assert.equal(Object.hasOwn(request, 'max_completion_tokens'), false);
      assert.equal(Object.hasOwn(request, 'max_output_tokens'), false);
    }
  });
});

test('standalone automatic native GPT vision strips external completion limits', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['openai', 'samsar'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    let capturedRequest;
    const response = await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      externalMaxTokens: 16384,
      messages: [{
        role: 'user',
        content: [{
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,AQID' },
        }],
      }],
    }, {
      createSamsarExternalChatCompletion: async () => {
        assert.fail('native OpenAI preference unexpectedly reached Samsar');
      },
      openaiClient: {
        chat: {
          completions: {
            create: async (request, options) => {
              capturedRequest = request;
              assert.equal(options.maxRetries, 0);
              return createResponse('native vision');
            },
          },
        },
      },
    });

    assert.equal(response.choices[0].message.content, 'native vision');
    assert.equal(capturedRequest.model, 'gpt-6.2-astra');
    assert.equal(capturedRequest.messages[0].content[0].type, 'image_url');
    assert.equal(Object.hasOwn(capturedRequest, 'externalMaxTokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_tokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_completion_tokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_output_tokens'), false);
  });
});

test('external completion limits are materialized only for OpenRouter dispatch', async () => {
  await withEnvironment({
    CURRENT_ENV: 'production',
    OPENROUTER_API_KEY: 'openrouter-key',
  }, async () => {
    let capturedRequest;
    await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      authorization: 'openrouter',
      messages: [{ role: 'user', content: 'hello' }],
      externalMaxTokens: 16384,
    }, {
      createSamsarExternalChatCompletion: async (request) => {
        capturedRequest = request;
        return createResponse('external');
      },
    });

    assert.equal(capturedRequest.max_tokens, 16384);
    assert.equal(Object.hasOwn(capturedRequest, 'externalMaxTokens'), false);
  });
});

test('GMICloud vision receives no OpenRouter completion limit fields', async () => {
  await withEnvironment({
    CURRENT_ENV: 'docker',
    SAMSAR_DEPLOYMENT_EDITION: 'standalone',
  }, async () => {
    let capturedRequest;
    await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      authorization: 'gmicloud',
      messages: [{
        role: 'user',
        content: [{
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,AQID' },
        }],
      }],
      externalMaxTokens: 16384,
    }, {
      createSamsarExternalChatCompletion: async (request) => {
        capturedRequest = request;
        return createResponse('gmi vision');
      },
    });

    assert.equal(Object.hasOwn(capturedRequest, 'externalMaxTokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_tokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_completion_tokens'), false);
    assert.equal(Object.hasOwn(capturedRequest, 'max_output_tokens'), false);
  });
});

test('non-retryable adapter failures do not advance to the next provider', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['samsar', 'openai'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    await assert.rejects(
      createCompatibleInferenceChatCompletion({
        model: 'gpt-6.2-astra',
        messages: [{ role: 'user', content: 'hello' }],
      }, {
        createSamsarExternalChatCompletion: async () => {
          calls.push('samsar');
          throw createStatusError(400, 'invalid request');
        },
        openaiClient: {
          chat: {
            completions: {
              create: async () => {
                calls.push('openai');
                return createResponse();
              },
            },
          },
        },
      }),
      { status: 400 },
    );
    assert.deepEqual(calls, ['samsar']);
  });
});

test('production calls ignore standalone preferences and do not cross adapters', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['samsar', 'openai'],
  });

  await withEnvironment({
    CURRENT_ENV: 'production',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_DEPLOYMENT_EDITION: 'production',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    const response = await createCompatibleInferenceChatCompletion({
      model: 'gpt-6.2-astra',
      messages: [{ role: 'user', content: 'hello' }],
    }, {
      createSamsarExternalChatCompletion: async () => {
        calls.push('samsar');
        return createResponse();
      },
      openaiClient: {
        chat: {
          completions: {
            create: async () => {
              calls.push('openai');
              return createResponse('production');
            },
          },
        },
      },
    });

    assert.deepEqual(calls, ['openai']);
    assert.equal(response.choices[0].message.content, 'production');
  });
});

test('GPT image prompt retries use the shared standalone adapter order', async (t) => {
  const preferencePath = createPreferenceFile(t, {
    'gpt-6.2-astra': ['samsar', 'openai'],
  });

  await withEnvironment({
    CURRENT_ENV: 'docker',
    OPENAI_API_KEY: 'openai-key',
    SAMSAR_API_KEY: 'samsar-key',
    SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'true',
    SAMSAR_MODEL_ADAPTER_PREFERENCES_PATH: preferencePath,
  }, async () => {
    const calls = [];
    t.mock.method(console, 'error', () => {});
    t.mock.method(console, 'warn', () => {});
    t.mock.method(
      SamsarClient.prototype,
      'createV2ExternalChatCompletion',
      async () => {
        calls.push('samsar');
        throw createStatusError(429, 'temporary Samsar limit');
      },
    );
    t.mock.method(
      OpenAI.Chat.Completions.prototype,
      'create',
      async (request, options) => {
        calls.push('openai');
        assert.equal(request.model, 'gpt-6.2-astra');
        assert.equal(options.maxRetries, 0);
        return createResponse('rewritten image prompt');
      },
    );

    const response = await sendGPTImageAssistantMessageRequest(
      [{ role: 'user', content: 'rewrite this image prompt' }],
      'gpt-6.2-astra',
    );

    assert.deepEqual(calls, ['samsar', 'openai']);
    assert.equal(response.content, 'rewritten image prompt');
  });
});

for (const effort of ['high', 'xhigh']) {
  test(`native Sol ${effort} uses Responses for vision and round-trips tool calls`, async () => {
    await withEnvironment({ OPENAI_API_KEY: 'test-only', SAMSAR_DEPLOYMENT_EDITION: 'production' }, async () => {
      let sent;
      const result = await createCompatibleInferenceChatCompletion({
        authorization: 'native', model: 'gpt-6.1-sol', effort, temperature: 0.5, max_tokens: 200,
        messages: [
          { role: 'system', content: 'Describe the image' },
          { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/frame.png' } }] },
          { role: 'assistant', tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '{}' } }] },
          { role: 'tool', tool_call_id: 'call-1', content: 'Found' },
        ],
        tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object', properties: {} } } }],
      }, { openaiClient: {
        post: async (url, options) => {
          assert.equal(url, '/responses');
          assert.equal(options.maxRetries, 0);
          sent = options.body;
          return { model: 'gpt-6.1-sol', status: 'completed', output: [{ type: 'function_call', call_id: 'call-2', name: 'lookup', arguments: '{}' }], usage: { input_tokens: 20, output_tokens: 10, input_tokens_details: { cached_tokens: 5 } } };
        },
      } });
      assert.equal(sent.model, 'gpt-6.1-sol');
      assert.equal(sent.reasoning.effort, effort);
      assert.equal(sent.max_output_tokens, 200);
      assert.equal(sent.temperature, undefined);
      assert.equal(sent.input[0].role, 'developer');
      assert.equal(sent.input[1].content[0].image_url, 'https://example.com/frame.png');
      assert.equal(sent.input[2].call_id, 'call-1');
      assert.deepEqual(sent.input[3], { type: 'function_call_output', call_id: 'call-1', output: 'Found' });
      assert.equal(sent.tools[0].name, 'lookup');
      assert.equal(result.choices[0].message.tool_calls[0].id, 'call-2');
      assert.equal(result.choices[0].finish_reason, 'tool_calls');
      assert.equal(result.usage.prompt_tokens, 20);
      assert.equal(result.usage.prompt_tokens_details.cached_tokens, 5);
    });
  });
}

for (const model of ['claude-opus-5.5', 'claude-fable-5.2']) {
  test(`image prompt entry point forwards explicit ${model} effort`, async (t) => {
    await withEnvironment({ CURRENT_ENV: 'docker', SAMSAR_DEPLOYMENT_EDITION: 'standalone', ANTHROPIC_API_KEY: 'test-only' }, async () => {
      let sent;
      t.mock.method(globalThis, 'fetch', async (_url, options) => {
        sent = JSON.parse(options.body);
        return new Response(JSON.stringify({ model: sent.model, content: [{ type: 'text', text: 'ok' }] }));
      });
      for (const effort of ['high', 'xhigh']) {
        await sendAssistantMessageRequest([{ role: 'user', content: 'Plan an image.' }],
          model + (effort === 'high' ? '-xhigh' : ''), 'native', effort);
        assert.equal(sent.model, model.replace(/(\d)\.(\d)/, '$1-$2'));
        assert.equal(sent.output_config.effort, effort);
      }
    });
  });
}

test('a standalone installation without an inference route rejects an implicit completion before dispatch', async (t) => {
  const previousEnv = process.env;
  t.after(() => { process.env = previousEnv; });
  process.env = { SAMSAR_DEPLOYMENT_EDITION: 'standalone' };
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected provider request'));
  const expected = { code: 'NO_INFERENCE_MODEL_CONFIGURED' };
  await assert.rejects(createCompatibleInferenceChatCompletion({ messages: [] }), expected);
  await assert.rejects(sendAssistantMessageRequest([], ''), expected);
  await assert.rejects(sendGPTImageAssistantMessageRequest([]), expected);
  assert.equal(fetch.mock.callCount(), 0);
});
