import assert from 'node:assert/strict';
import test from 'node:test';
import { discardClientBilling, standaloneFundingPolicy } from './ClientBillingInput.js';

function processRequest(path, body, query = {}) {
  const res = { status: code => ({ json: () => code }) };
  return discardClientBilling({ path, body, query }, res, () => body);
}

test('every processor route discards billing state before persisting, delegating or quoting input', () => {
  for (const route of ['/quick_session', '/video_sessions', '/v1/image', '/api/v2', '/external', '/audio', '/users']) {
    const work = { text: '4 credits', duration: 10, model: 'test', lineItems: ['one', 'two'] };
    const input = { ...work, wordsCount: 5, billing_duration_seconds: 30, pricing_rate_class: 'agent',
      generationCredits: 4, billing: { credits: 4 }, credits_charged: 4, skipAdmission: true };
    assert.deepEqual(processRequest(route, { input, rows: [{ ...input }], hostedAgentBilling: {} }),
      { input: work, rows: [work] });
    assert.equal(processRequest(route, {}, { 'input[estimatedCredits]': '1' }), 400);
  }
});

test('purchase quantities, administrative grants, subaccount budgets and signed webhook bytes survive parsing', () => {
  for (const path of ['/v2/credits/grant', '/v1/external_users/credits/recharge', '/users/purchase_credits']) {
    assert.deepEqual(processRequest(path, { input: { credits: 8, creditsApplied: 99 } }), { input: { credits: 8 } });
  }
  const budget = { generation_credits: 10 };
  assert.deepEqual(processRequest('/v1/customer_sub_accounts/session', { ...budget }), budget);
  const bytes = Buffer.from('fixture');
  assert.equal(processRequest('/webhooks/stripe_payment_webhook', bytes), bytes);
});

test('standalone leaves provider configuration and generation available without hosted funding', t => {
  const old = process.env.SAMSAR_DEPLOYMENT_EDITION;
  t.after(() => old === undefined ? delete process.env.SAMSAR_DEPLOYMENT_EDITION : (process.env.SAMSAR_DEPLOYMENT_EDITION = old));
  const check = path => standaloneFundingPolicy({ path }, { status: code => ({ json: () => code }) }, () => 200);
  const hosted = ['/users/upgrade_plan', '/users/start_free_trial', '/users/cancel_membership',
    '/payments/anonymous_credit_checkout', '/payments/purchase_credits_for_user', '/users/auto_recharge/trigger', '/users/apply_credits_coupon',
    '/webhooks/stripe_payment_webhook', '/api/v1/external_users/credits/grant', '/v2/user/recharge_credits',
    '/v1/payment_status', '/api/v2/credits/recharge', '/v2/utils/usage_charge'];
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  for (const path of hosted) assert.equal(check(path), 404, path);
  for (const path of ['/quick_session/create', '/v1/video/supported_models', '/users/docker_setup_admin',
    '/users/model_adapter_preferences', '/v2/status']) assert.equal(check(path), 200, path);
  const settings = { custom_adapters: { text_to_video: 'custom' }, modelProviderPriority: { model: ['a', 'b'] } };
  assert.deepEqual(processRequest('/users/model_adapter_preferences', structuredClone(settings)), settings);
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'production';
  for (const path of hosted) assert.equal(check(path), 200, path);
});
