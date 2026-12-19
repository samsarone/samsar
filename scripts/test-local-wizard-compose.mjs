// Exercise the wizard's real stdin/Compose transport using disposable HTTP
// responders. No host ports, Docker socket mounts, accounts or API keys.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalServiceFetch } from '../apps/setup-wizard/localServices.mjs';

const directory = mkdtempSync(join(tmpdir(), 'samsar-wizard-test-'));
const file = join(directory, 'compose.json');
const image = 'node:24-bookworm-slim';
const ready = 'http://127.0.0.1:3002/v1/health/ready';
const client = 'http://127.0.0.1:3000';
function responder(port) {
  return {
    image, profiles: ['core'],
    command: ['node', '-e', `
      require('node:http').createServer(async (req, res) => {
        if (req.url === '/users/docker_setup_admin') {
          const data = await require('node:stream/consumers').json(req);
          if (req.method !== 'POST' || req.headers['x-docker-setup-secret'] !== 'fixture' ||
              data.password !== 'test-value') res.statusCode = 400;
          res.end(JSON.stringify({ loginUrl: 'fixture-login' }));
        } else {
          res.end('ready');
        }
      }).listen(${port});
    `],
    healthcheck: {
      test: ['CMD', 'node', '-e', `fetch('http://127.0.0.1:${port}/').catch(() => process.exit(1))`],
      interval: '1s', timeout: '3s', retries: 25,
    },
  };
}

function compose(args, options = {}) {
  return execFileSync('docker', ['compose', '-p', 'wizard-test-' + process.pid, '-f', file, ...args],
    { encoding: 'utf8', timeout: 120000, ...options });
}
try {
  writeFileSync(file, JSON.stringify({ services: { processor: responder(3002), client: responder(3000) } }));
  compose(['--profile', 'core', 'up', '--wait']);
  const request = createLocalServiceFetch({
    capture: compose, env: { SAMSAR_SETUP_USE_COMPOSE_EXEC: '1' }, direct: assert.fail,
  });
  assert.ok((await request(ready)).ok);
  assert.ok((await request(client)).ok);
  const login = await request(new URL('/users/docker_setup_admin', ready), {
    method: 'POST', headers: { 'x-docker-setup-secret': 'fixture' },
    body: JSON.stringify({ password: 'test-value' }),
  });
  assert.ok(login.ok);
  assert.deepEqual(await login.json(), { loginUrl: 'fixture-login' });
} finally {
  try { compose(['--profile', 'core', 'down', '-v']); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}
