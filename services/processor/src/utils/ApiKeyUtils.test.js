import assert from 'node:assert/strict';
import test from 'node:test';

import {
  API_KEY_PREFIX,
  generateAPIKey,
  generateAPIKeySecret,
  maskedAPIKey, storedAPIKey,
} from './ApiKeyUtils.js';

test('generateAPIKey creates sk_live_ API keys', () => {
  const apiKey = generateAPIKey();

  assert.equal(API_KEY_PREFIX, 'sk_live_');
  assert.match(apiKey, /^sk_live_[a-f0-9]{40}$/);
});

test('generateAPIKeySecret remains available for prefixed internal key types', () => {
  assert.match(generateAPIKeySecret(), /^[a-f0-9]{40}$/);
});

test('saved key fields contain a hash and a mask and fully obscure short legacy keys', () => {
  const secret = generateAPIKey();
  const stored = storedAPIKey(secret);
  assert.deepEqual(Object.keys(stored).sort(), ['apiKeyHash', 'maskedKey']);
  assert.match(stored.apiKeyHash, /^[0-9a-f]{64}$/);
  assert.equal(stored.maskedKey, 'sk_live_••••••••' + secret.slice(-4));
  assert.ok(!JSON.stringify(stored).includes(secret));
  assert.equal(maskedAPIKey('short'), '••••••••');
});
