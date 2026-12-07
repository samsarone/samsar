import axios from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { isWalletShortfall, subscribeToCreditRejections } from '../../src/components/guidedHelp/creditEvents.js';

const deployment = vi.hoisted(() => ({ standalone: false }));
vi.mock('../../src/utils/environment.jsx', () => ({
  get IS_STANDALONE_DEPLOYMENT() { return deployment.standalone; },
}));

afterEach(() => {
  deployment.standalone = false;
  vi.unstubAllEnvs();
});

it.each([
  [{ code: 'insufficient_credits' }, true],
  [{ requiredCredits: 40, availableCredits: 10 }, true],
  [{ error: 'Insufficient generation credits' }, true],
  ['Insufficient credits for Image Generation. Estimated required credits: 90; available credits: 30.', true],
  ['Insufficient credits while charging image generation.', true],
  [{ code: 'API_KEY_USAGE_LIMIT_EXCEEDED', message: 'Insufficient credits' }, false],
  ['OpenRouter account has insufficient credits', false],
  ['Insufficient credits on your provider account.', false],
  ['Payment Required', false],
  [undefined, false],
])('recognizes the processor wallet response %j', (body, shortfall) => {
  expect(isWalletShortfall(body)).toBe(shortfall);
});

it('ignores wallet guidance for standalone deployments', () => {
  deployment.standalone = true;
  expect(isWalletShortfall({ code: 'INSUFFICIENT_CREDITS' })).toBe(false);
});

it('observes processor failures for the current view and preserves the original rejection', async () => {
  vi.stubEnv('VITE_PROCESSOR_API', 'https://api.example.test/proxy');
  const onRejected = vi.fn();
  const unsubscribe = subscribeToCreditRejections(onRejected);
  const url = 'https://api.example.test/proxy/audio/studio/generate';
  const failure = { response: { status: 402, data: { message: 'Insufficient credits.' } } };
  const adapter = (config) => Promise.reject(Object.assign(failure, { config }));
  try {
    await expect(axios.post(url, {}, { adapter })).rejects.toBe(failure);
    expect(onRejected).toHaveBeenCalledTimes(1);
    await expect(axios.get(url, { adapter })).rejects.toBe(failure);
    await expect(axios.post('https://api.example.test/proxy/users/purchase_credits', {}, { adapter })).rejects.toBe(failure);
    await expect(axios.post('https://provider.example.test/generate', {}, { adapter })).rejects.toBe(failure);
    await expect(axios.post('https://api.example.test/another-app', {}, { adapter })).rejects.toBe(failure);
    await expect(axios.post(url, {}, { adapter: config => Promise.reject({
      config, response: { status: 402, data: { message: 'API key spending limit exceeded' } },
    }) })).rejects.toBeDefined();
    const staleRequest = axios.post(url, {}, { adapter });
    unsubscribe();
    await expect(staleRequest).rejects.toBe(failure);
    expect(onRejected).toHaveBeenCalledTimes(1);
  } finally {
    unsubscribe();
  }
});
