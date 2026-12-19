import assert from 'node:assert/strict';
import test from 'node:test';
import { getCreditsRequiredForQuickVideo as quote } from './GenerationCreditUtils.js';

const script = { lineItems: ['A summer day.', 'On the beach.'], aspectRatio: '16:9',
  imageModel: 'GPTIMAGE2.5', speechRequired: true, subtitlesTranslationRequired: true,
  speechLanguage: 'en', subtitlesLanguage: 'es' };

test('the same script has the same positive quote regardless of client estimates', () => {
  const charge = quote(script);
  assert.ok(Number.isFinite(charge) && charge > 0);
  assert.equal(quote({ ...script, wordsCount: 4000, translationLinesCount: 200 }), charge);
});

test('malformed scripts cannot reach a wallet operation', () => {
  for (const lineItems of [undefined, null, [], ['  '], [null], 'text']) {
    assert.throws(() => quote({ ...script, lineItems }), { code: 'INVALID_QUICK_SCRIPT' });
  }
});
