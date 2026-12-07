import assert from 'node:assert/strict';
import test from 'node:test';

import { INFERENCE_MODELS } from '../../consts/InferenceModels.js';
import { buildAlibabaQwenChatRequest } from '../../inference/AlibabaQwen.js';
import {
  buildProviderPinnedChatRequest,
  createCompatibleChatCompletion,
  isRetryableInferenceAdapterError,
  runInferenceAdapterFallback,
} from './OpenAICompat.js';

test('a request with no explicit model sends the resolved Fable model to the provider', async () => {
  const request = { messages: [{ role: 'user', content: 'Hello.' }], bypassSamsarExternalInference: true };
  const response = await createCompatibleChatCompletion({}, request, {
    createAnthropicChatCompletion: async (payload) => payload,
  });
  assert.equal(response.model, 'claude-fable-5.2');
  assert.equal(request.model, undefined);
});

test('native Gemini dispatch forwards its deadline and aborts a stalled body without retrying', async () => {
  let dispatches = 0;
  let signal;
  await assert.rejects(createCompatibleChatCompletion({}, {
    model: 'gemini-4-carbon', projectId: 'deadline-test-project',
    messages: [{ role: 'user', content: 'private speech' }],
    timeout: 15, maxRetries: 0, bypassSamsarExternalInference: true,
  }, {
    getAccessToken: async () => 'test-token',
    logger: { info() {}, warn() {}, error() {} },
    fetch: async (_url, request) => {
      dispatches++;
      signal = request.signal;
      return { ok: true, status: 200, text: () => new Promise(() => {}) };
    },
  }), error => error.code === 'ETIMEDOUT' && error.providerOutcomeUncertain === true);
  assert.equal(dispatches, 1);
  assert.equal(signal.aborted, true);
});

for (const model of ['gpt-6.2-astra', 'gpt-6-astra', 'gpt-5.6-sol']) {
  for (const effort of ['high', 'xhigh']) {
    for (const vision of [false, true]) {
      test(`${model} upgrades native ${vision ? 'vision' : 'text'} to Astra 6.2 at ${effort}`, async () => {
        let captured;
        const messages = [{ role: 'user', content: vision
          ? [{ type: 'text', text: 'Describe this.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }]
          : 'Plan this.' }];
        const before = structuredClone(messages);
        await createCompatibleChatCompletion({ post: async (_url, options) => {
          captured = options.body;
          return { model: 'gpt-6.2-astra', output_text: 'ok' };
        } }, { model: `${model}${effort === 'xhigh' ? '-xhigh' : ''}`, messages,
          authorization: 'native', bypassSamsarExternalInference: true });
        assert.equal(captured.model, 'gpt-6.2-astra');
        assert.deepEqual(captured.reasoning, { effort });
        if (vision) assert.ok(JSON.stringify(captured.input).includes('data:image/png;base64,QUJD'));
        assert.deepEqual(messages, before);
      });
    }
  }
}

for (const mediaMode of ['docker-local', 's3-cloudfront']) {
  test(`native Claude preserves the ${mediaMode} media route`, async (t) => {
    const overrides = {
      CURRENT_ENV: 'docker', SAMSAR_RUNTIME: 'docker', SAMSAR_DEPLOYMENT_EDITION: 'standalone',
      SAMSAR_MEDIA_DELIVERY_MODE: mediaMode,
    };
    const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
    Object.assign(process.env, overrides);
    t.after(() => {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });
    const source = '/assets_v2/generations/session/frame.png';
    let resolveCount = 0;
    let captured;
    await createCompatibleChatCompletion({}, {
      model: 'claude-fable-5.2', bypassSamsarExternalInference: true,
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: source } }] }],
    }, {
      resolveMediaUrl: async (value) => {
        assert.equal(value, source);
        resolveCount += 1;
        return 'https://cdn.example/frame.png';
      },
      createAnthropicChatCompletion: async (request) => {
        captured = request;
        return { choices: [{ message: { content: 'seen' } }] };
      },
    });
    assert.equal(resolveCount, mediaMode === 'docker-local' ? 0 : 1);
    assert.equal(captured.messages[0].content[0].image_url.url,
      mediaMode === 'docker-local' ? source : 'https://cdn.example/frame.png');
  });
}

test('forces high reasoning for GPT 6.2 Astra Responses requests', async () => {
  let capturedPath;
  let capturedBody;
  const openaiClient = {
    async post(path, options) {
      capturedPath = path;
      capturedBody = options.body;
      return {
        id: 'resp-test',
        model: 'gpt-6.2-astra',
        output_text: 'ok',
      };
    },
  };

  const response = await createCompatibleChatCompletion(openaiClient, {
    model: 'gpt-6.2-astra',
    messages: [{ role: 'user', content: 'hello' }],
    reasoning: { effort: 'low' },
    temperature: 0.2,
    top_p: 0.9,
  });

  assert.equal(capturedPath, '/responses');
  assert.equal(capturedBody.temperature, undefined);
  assert.equal(capturedBody.top_p, undefined);
  assert.deepEqual(capturedBody.reasoning, { effort: 'high' });
  assert.equal(response.choices[0].message.content, 'ok');
});

test('routes GPT 6.2 Astra Extra High to the Sol provider model with xhigh reasoning', async () => {
  let capturedBody;
  const openaiClient = {
    async post(_path, options) {
      capturedBody = options.body;
      return { id: 'resp-xhigh-test', model: 'gpt-6.2-astra', output_text: 'ok' };
    },
  };

  await createCompatibleChatCompletion(openaiClient, {
    model: 'gpt-6.2-astra-xhigh',
    messages: [{ role: 'user', content: 'hello' }],
  });

  assert.equal(capturedBody.model, 'gpt-6.2-astra');
  assert.deepEqual(capturedBody.reasoning, { effort: 'xhigh' });
});

test('honors explicit xhigh effort on the canonical GPT 6.2 Astra model', async () => {
  let capturedBody;
  const openaiClient = {
    async post(_path, options) {
      capturedBody = options.body;
      return { id: 'resp-explicit-xhigh', model: 'gpt-6.2-astra', output_text: 'ok' };
    },
  };

  await createCompatibleChatCompletion(openaiClient, {
    model: 'gpt-6.2-astra',
    messages: [{ role: 'user', content: 'analyze deeply' }],
    reasoning_effort: 'xhigh',
  });

  assert.equal(capturedBody.model, 'gpt-6.2-astra');
  assert.deepEqual(capturedBody.reasoning, { effort: 'xhigh' });
});

test('preserves explicit xhigh for Sol publication metadata requests', async () => {
  let capturedBody;
  const openaiClient = {
    async post(_path, options) {
      capturedBody = options.body;
      return {
        id: 'resp-metadata-test',
        model: INFERENCE_MODELS.PublicationMetadata,
        output_text: 'metadata',
      };
    },
  };

  await createCompatibleChatCompletion(openaiClient, {
    model: INFERENCE_MODELS.PublicationMetadata,
    messages: [{ role: 'user', content: 'generate metadata' }],
    reasoning: { effort: 'xhigh' },
  });

  assert.equal(capturedBody.model, 'gpt-6.2-astra');
  assert.deepEqual(capturedBody.reasoning, { effort: 'xhigh' });
});

test('resolves multimodal media immediately before a native OpenAI Responses request', async () => {
  let capturedBody;
  let capturedOptions;
  const sourceMessages = [{
    role: 'user',
    content: [{
      type: 'image_url',
      image_url: {
        url: 'http://localhost:3002/assets_v2/generations/session/frame.png',
        detail: 'high',
      },
    }],
  }];
  const originalMessages = JSON.parse(JSON.stringify(sourceMessages));
  const openaiClient = {
    async post(_path, options) {
      capturedOptions = options;
      capturedBody = options.body;
      return { id: 'resp-media-test', model: 'gpt-6.2-astra', output_text: 'seen' };
    },
  };

  await createCompatibleChatCompletion(openaiClient, {
    model: 'gpt-6.2-astra',
    messages: sourceMessages,
  }, {
    resolveMediaUrl: async (source, options) => {
      assert.equal(source, originalMessages[0].content[0].image_url.url);
      assert.deepEqual(options, {
        mediaKind: 'image',
        serviceName: 'samsar_processor_openai_responses',
      });
      return 'https://fresh.example/assets_v2/generations/session/frame.png';
    },
  });

  assert.deepEqual(sourceMessages, originalMessages);
  assert.deepEqual(capturedBody.input[0].content[0], {
    type: 'input_image',
    image_url: 'https://fresh.example/assets_v2/generations/session/frame.png',
    detail: 'high',
  });
  assert.equal(capturedOptions.maxRetries, 0);
});

test('/external native GPT vision preserves the existing max_tokens Responses translation', async () => {
  let capturedBody;
  const openaiClient = {
    async post(path, options) {
      assert.equal(path, '/responses');
      capturedBody = options.body;
      return {
        id: 'resp-external-vision',
        model: 'gpt-6.2-astra',
        output_text: 'described',
      };
    },
  };
  const messages = [{
    role: 'user',
    content: [{
      type: 'image_url',
      image_url: {
        url: 'http://localhost:3002/assets_v2/generations/session/external.png',
      },
    }],
  }];

  await createCompatibleChatCompletion(openaiClient, {
    model: 'gpt-6.2-astra',
    messages,
    bypassSamsarExternalInference: true,
    max_tokens: 16384,
  }, {
    resolveMediaUrl: async () => 'https://fresh.example/external.png',
  });

  assert.equal(capturedBody.max_output_tokens, 16384);
  assert.equal(capturedBody.input[0].content[0].type, 'input_image');
  assert.equal(Object.hasOwn(capturedBody, 'max_tokens'), false);
  assert.equal(Object.hasOwn(capturedBody, 'max_completion_tokens'), false);
});

test('routes Kimi K3 through its native high-reasoning chat adapter', async () => {
  let capturedPayload;
  const kimiClient = {
    chat: {
      completions: {
        create: async (payload) => {
          capturedPayload = payload;
          return {
            model: 'kimi-k3',
            choices: [{ message: { role: 'assistant', content: '{"ok":true}' } }],
          };
        },
      },
    },
    files: {
      create: async () => assert.fail('unexpected upload'),
      delete: async () => {},
    },
  };

  const response = await createCompatibleChatCompletion({}, {
    model: 'KIMIK3',
    messages: [{ role: 'developer', content: 'Return JSON.' }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'result',
        schema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
      },
    },
  }, { client: kimiClient });

  assert.equal(capturedPayload.model, 'kimi-k3');
  assert.equal(capturedPayload.reasoning_effort, 'high');
  assert.equal(capturedPayload.messages[0].role, 'system');
  assert.equal(capturedPayload.response_format.json_schema.strict, true);
  assert.equal(response.choices[0].message.content, '{"ok":true}');
});

test('adapter fallback follows preference order after a retryable provider failure', async () => {
  const attempts = [];
  const response = await runInferenceAdapterFallback(
    ['openrouter', 'samsar'],
    async (provider) => {
      attempts.push(provider);
      if (provider === 'openrouter') {
        const error = new Error('rate limited');
        error.status = 429;
        throw error;
      }
      return { provider };
    },
  );

  assert.deepEqual(attempts, ['openrouter', 'samsar']);
  assert.deepEqual(response, { provider: 'samsar' });
});

test('adapter fallback does not hide a non-retryable request error', async () => {
  const attempts = [];
  await assert.rejects(
    runInferenceAdapterFallback(
      ['openai', 'samsar'],
      async (provider) => {
        attempts.push(provider);
        const error = new Error('invalid schema');
        error.status = 400;
        throw error;
      },
    ),
    /invalid schema/,
  );

  assert.deepEqual(attempts, ['openai']);
  assert.equal(isRetryableInferenceAdapterError({ status: 503 }), false);
  assert.equal(isRetryableInferenceAdapterError({ status: 400 }), false);
});

test('automatic adapter attempts disable provider-local retries and preserve provider pins', () => {
  assert.deepEqual(
    buildProviderPinnedChatRequest(
      { model: 'gpt-6.2-astra', maxRetries: 4, externalMaxRetries: 4 },
      'openrouter',
    ),
    {
      model: 'gpt-6.2-astra',
      maxRetries: 0,
      externalMaxRetries: 0,
      authorization: 'openrouter',
      bypassSamsarExternalInference: false,
      samsarExternalInference: true,
    },
  );
});

test('automatic retry metadata does not leak into native Qwen payloads', () => {
  const { payload, requestOptions } = buildAlibabaQwenChatRequest({
    model: 'QWEN3.8',
    messages: [{ role: 'user', content: 'hello' }],
    authorization: 'native',
    bypassSamsarExternalInference: true,
    externalMaxRetries: 9,
    maxRetries: 0,
  });

  assert.equal(Object.hasOwn(payload, 'externalMaxRetries'), false);
  assert.equal(requestOptions.maxRetries, 0);
});
