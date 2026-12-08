import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import catalog from '../docs/model-catalog.mjs';
import { DOCKER_MODEL_PROVIDER_PRIORITY_BY_MODEL } from '../apps/setup-wizard/src/constants/dockerModelAvailability.js';
import { EXPRESS_VIDEO_IMAGE_MODEL_KEYS, EXPRESS_VIDEO_VIDEO_MODEL_KEYS } from '../services/processor/src/consts/ExpressVideoModelOptions.js';
import { BRANCHED_IMAGE_MODEL_KEYS, BRANCHED_VIDEO_MODEL_KEYS } from '../services/processor/src/consts/BranchedModelOptions.js';

test('documentation covers every deployment model exactly once without adding unsupported adapters', () => {
  const rows = catalog.models.filter(row => row.setupKey);
  assert.deepEqual(rows.map(row => row.setupKey).sort(), Object.keys(DOCKER_MODEL_PROVIDER_PRIORITY_BY_MODEL).sort());
  assert.equal(new Set(catalog.models.map(row => row.key)).size, catalog.models.length);
  for (const row of rows) {
    assert.deepEqual(row.runtimePriority, DOCKER_MODEL_PROVIDER_PRIORITY_BY_MODEL[row.setupKey], row.key);
    assert.ok(row.adapters.every(key => row.runtimePriority.includes(key)), row.key);
    if (row.scope === 'alias') assert.deepEqual(row.adapters, ['samsar', 'fal']);
    assert.ok(catalog.modalities.some(modality => modality.id === row.modality), row.key);
  }
});

test('workflow badges preserve the exact Express and branching allowlists', () => {
  for (const [modality, express, branching] of [
    ['image', EXPRESS_VIDEO_IMAGE_MODEL_KEYS, BRANCHED_IMAGE_MODEL_KEYS],
    ['video', EXPRESS_VIDEO_VIDEO_MODEL_KEYS, BRANCHED_VIDEO_MODEL_KEYS],
  ]) {
    const rows = catalog.models.filter(row => row.modality === modality);
    assert.deepEqual(rows.filter(row => row.express).map(row => row.key).sort(), [...express].sort());
    assert.deepEqual(rows.filter(row => row.branching).map(row => row.key).sort(), [...branching].sort());
  }
});

test('media documentation starts with Samsar while native inference may lead', () => {
  for (const row of catalog.models) {
    if (row.adapters.includes('samsar')) assert.equal(row.adapters[0], row.nativeAdapter || 'samsar', row.key);
    if (row.scope === 'studio') assert.equal(row.hosted, false, row.key);
  }
  assert.equal(catalog.models.find(row => row.key === 'QWENIMAGE3PRO').hosted, true);
  assert.equal(catalog.models.find(row => row.key === 'SEEDANCE2.0I2V').hosted, true);
  assert.ok(!catalog.models.find(row => row.key === 'SEEDANCE2.0I2V').adapters.includes('samsar'));
  assert.equal(catalog.models.find(row => row.key === 'gemini-4-neon').modality, 'inference');
  assert.equal(catalog.models.find(row => row.key === 'GPTIMAGE2.5').requestKey, 'GPTIMAGE2.6');
  assert.equal(catalog.models.find(row => row.key === 'FLITE').scope, 'byok');
  assert.equal(catalog.models.find(row => row.key === 'FLUX1DEV').scope, 'session');
  assert.equal(catalog.models.find(row => row.key === 'GPTIMAGE2.5EDIT').hosted, false);
  assert.equal(catalog.models.find(row => row.key === 'NANOBANANA2EDIT').hosted, true);
  assert.equal(catalog.models.find(row => row.key === 'SORA2').scope, 'studio');
  assert.equal(catalog.models.find(row => row.key === 'OPENAI_TTS').requestKey, 'OPENAI');
  assert.equal(catalog.models.find(row => row.key === 'KIMIK3').requestKey, 'kimi-k3');
});

test('the matrix covers priced fal video workers and separates gated requests', async () => {
  // Keep the documentation check usable before worker dependencies are installed.
  const tariffSource = await fs.readFile(new URL(
    '../services/ai-video-layer-generator/src/billing/FalVideoTariffs.js', import.meta.url,
  ), 'utf8');
  const pricedKeys = new Set(Array.from(
    tariffSource.matchAll(/^\s*['"]?([A-Z0-9.]+)['"]?: entry\(/gm), match => match[1],
  ));
  assert.ok(pricedKeys.has('WANI2V') && pricedKeys.has('PIKA2.2I2V'));
  const video = new Map(catalog.models.filter(row => row.modality === 'video').map(row => [row.key, row]));
  for (const key of pricedKeys) assert.ok(video.has(key), key);
  for (const row of video.values()) {
    if (row.accessLabel === 'Direct image-to-video') {
      assert.ok(row.hosted && row.adapters.includes('fal'), row.key);
      assert.ok(pricedKeys.has(row.key), row.key);
    }
  }
  assert.equal(video.get('HAIPER2.0').accessLabel, 'Tariff unavailable');
  assert.equal(pricedKeys.has('HAIPER2.0'), false);
  assert.equal(video.get('VEO').hosted, false);
  assert.equal(video.get('VEO3.1FLIV').accessLabel, 'Studio session');
});

test('the generated Markdown preserves every model key and provider reference', async () => {
  const markdown = await fs.readFile(new URL('../pages/model-matrix.md', import.meta.url), 'utf8');
  for (const row of catalog.models) assert.ok(markdown.includes(row.key), `Missing ${row.key}`);
  for (const provider of Object.values(catalog.providers)) assert.ok(markdown.includes(provider.url), `Missing ${provider.label}`);
});
