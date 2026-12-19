import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createLocalServiceFetch } from './localServices.mjs';

const env = { SAMSAR_SETUP_USE_COMPOSE_EXEC: '1' };
const ready = 'http://127.0.0.1:3002/v1/health/ready';
const client = 'http://127.0.0.1:3000';
const admin = new URL('/users/docker_setup_admin', ready);

test('Studio and processor publish only on loopback and retain the optional proxy', () => {
  const compose = readFileSync(new URL('../../deploy/compose/docker-compose.yml', import.meta.url), 'utf8');
  const bindings = compose.match(/^ +-[ ]+"[^"]*:(?:3000|3002)"$/gm).map(s => s.trim());
  assert.deepEqual(bindings.filter(s => !s.includes('GRAFANA_PORT')), [
    '- "127.0.0.1:3002:3002"', '- "127.0.0.1:3000:3000"',
  ]);
  assert.match(compose, /reverse-proxy:\s+profiles: \["reverse-proxy"\]/);
});

test('wizard checks local readiness and supplies bootstrap data only on stdin', async () => {
  const capture = (args, options) => {
    assert.deepEqual(args.slice(0, 6), ['--profile', 'core', 'exec', '-T', 'processor', 'node']);
    assert.doesNotMatch(args.join(' '), /fixture-secret|fixture-password/);
    const mock = `
      globalThis.fetch = async (url, options) => {
        if (url === 'http://client:3000/') return new Response('private', { status: 403 });
        if (url === '${ready}') return new Response('ready');
        if (url === '${admin}' && options.redirect === 'error' && options.method === 'POST'
          && options.headers['x-docker-setup-secret'] === 'fixture-secret'
          && JSON.parse(options.body).password === 'fixture-password')
          return Response.json({ loginUrl: 'fixture-url' });
        throw new Error('Unexpected request');
      };
    `;
    const child = spawnSync(process.execPath, [...args.slice(6, -1), mock + args.at(-1)], {
      encoding: 'utf8', input: options.input, timeout: 5000,
    });
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  };
  const request = createLocalServiceFetch({ capture, env, direct: assert.fail });
  assert.equal((await request(ready)).ok, true);
  const result = await request(client);
  assert.equal(result.status, 403);
  assert.equal(result.body, null);
  const login = await request(admin, {
    method: 'POST', headers: { 'x-docker-setup-secret': 'fixture-secret' },
    body: JSON.stringify({ password: 'fixture-password' }),
  });
  assert.deepEqual(await login.json(), { loginUrl: 'fixture-url' });
});

test('failed bootstrap never falls back to a host request and explicit URLs still work', async () => {
  const request = createLocalServiceFetch({
    env, capture: async () => { throw new Error('offline'); }, direct: assert.fail,
  });
  await assert.rejects(request(admin), /offline/);
  const direct = url => url;
  const host = createLocalServiceFetch({ env: {}, capture: assert.fail, direct });
  assert.equal(await host(ready), ready);
  const custom = createLocalServiceFetch({
    env: { ...env, SAMSAR_SETUP_PROCESSOR_INTERNAL_URL: 'http://processor:3002' },
    capture: assert.fail, direct,
  });
  assert.equal(await custom('http://processor:3002/v1/health/ready'), 'http://processor:3002/v1/health/ready');
  assert.equal(await custom('https://proxy.example.test/'), 'https://proxy.example.test/');
});
