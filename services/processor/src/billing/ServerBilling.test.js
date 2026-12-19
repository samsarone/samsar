import assert from 'node:assert/strict';
import test from 'node:test';
import { paidExternalCredits } from './PaidCredits.js';
import { calculateExternalUserUtilityCharge } from '../models/api/ExternalUserUtilityAPI.js';
import { creditGenerationCredits, deductGenerationCredits, deductGenerationCreditsIdempotently } from '../models/GenerationCredits.js';
import { createCappedRefund } from './CappedRefund.js';

test('direct and idempotent debits and credit awards reject malformed values before connecting', async () => {
  for (const amount of [NaN, -1, Infinity, '3', {}, [], null, false, Number.MAX_SAFE_INTEGER + 1]) {
    for (const fn of [deductGenerationCredits, deductGenerationCreditsIdempotently, creditGenerationCredits]) {
      await assert.rejects(fn('fixture', amount, { source: 'test', idempotencyKey: 'test' }), { code: 'INVALID_CREDIT_OPERATION' });
    }
  }
});

test('utilities price source text and decline usage without verified units', () => {
  const quote = calculateExternalUserUtilityCharge({ utility_type: 'tts', text: 'abc', characters: 500 });
  assert.equal(quote.units.characters, 3);
  assert.throws(() => calculateExternalUserUtilityCharge({ utility_type: 'tts', characters: 500 }), { status: 400 });
  for (const type of ['stt', 'firecrawl']) {
    assert.throws(() => calculateExternalUserUtilityCharge({ type, durationSeconds: 4, creditsUsed: 8 }), { status: 422 });
  }
});

test('external funding requires the credited checkout, USD and an actual payment', () => {
  const payment = { checkoutSessionId: 'purchase', creditsRequested: 500, amountCents: 500, currency: 'USD' };
  const receipt = { checkoutSessionId: 'purchase', mode: 'payment', status: 'succeeded', currency: 'usd',
    paymentStatus: 'paid', amountCents: 450 };
  assert.equal(paidExternalCredits(payment, receipt), 450);
  for (const change of [{ paymentStatus: 'unpaid' }, { amountCents: 0 }, { mode: 'setup' },
    { amountCents: 501 }, { status: 'pending' }, { currency: 'eur' }, { checkoutSessionId: 'other' }]) {
    assert.equal(paidExternalCredits(payment, { ...receipt, ...change }), 0);
  }
});

test('a pending refund must reconcile to the previous funded amount before replay', async () => {
  const state = { revision: 2, ceiling: 5, refunded: 2,
    pendingOperation: { id: 'request-refund:one:2', target: 6, delta: 4 } };
  const settle = createCappedRefund({ Record: { findById: () => ({ lean: async () => ({ refundSettlement: state }) }) },
    applyRefund: () => assert.fail('unbacked refund') });
  await assert.rejects(settle('one', 5), /does not match/);
  state.pendingOperation.target = 4;
  await assert.rejects(settle('one', 4), /does not match/);
});

test('standalone suppresses scheduled recharge and refuses direct checkout and funding before I/O', async t => {
  const previous = process.env.SAMSAR_DEPLOYMENT_EDITION;
  t.after(() => {
    if (previous === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previous;
  });
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  const { maybeTriggerAutoRecharge, checkAndTriggerAutoRecharge, handleAutoRechargeInvoicePayment } =
    await import('../models/AutoRecharge.js');
  const { createAnonymousCreditCheckoutSession, purchaseCreditsForUser } = await import('../models/Payment.js');
  const { applyCreditsOnce } = await import('./PaidCredits.js');
  const skipped = { status: 'skipped', reason: 'standalone' };
  assert.deepEqual(await maybeTriggerAutoRecharge('fixture'), skipped);
  assert.deepEqual(await checkAndTriggerAutoRecharge('fixture', { force: true }), skipped);
  const unavailable = { code: 'HOSTED_BILLING_UNAVAILABLE' };
  await assert.rejects(createAnonymousCreditCheckoutSession({}), unavailable);
  await assert.rejects(purchaseCreditsForUser('fixture'), unavailable);
  await assert.rejects(handleAutoRechargeInvoicePayment({}, {}), unavailable);
  await assert.rejects(applyCreditsOnce({}), unavailable);
});
