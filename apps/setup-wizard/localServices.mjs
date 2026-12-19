// The wizard is outside the Compose network. Loopback ports on the Docker host
// are deliberately unreachable from that container. Run only these fixed probes
// inside the processor and keep admin credentials out of command arguments.
const probe = `
  import { json } from 'node:stream/consumers';
  const { action, headers, body } = await json(process.stdin);
  const admin = action === 'admin';
  const url = {
    ready: 'http://127.0.0.1:3002/v1/health/ready',
    client: 'http://client:3000/',
    admin: 'http://127.0.0.1:3002/users/docker_setup_admin',
  }[action];
  const response = await fetch(url, {
    method: admin ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    ...(admin ? { headers, body } : {}),
  });
  const result = admin ? await response.text() : null;
  if (!admin) await response.body?.cancel();
  process.stdout.write(JSON.stringify({ status: response.status, result }));
`;

export function createLocalServiceFetch({ capture, env = process.env, direct = fetch }) {
  const operations = new Map();
  if (env.SAMSAR_SETUP_USE_COMPOSE_EXEC === '1') {
    if (!env.SAMSAR_SETUP_PROCESSOR_INTERNAL_URL) {
      operations.set('http://127.0.0.1:3002/v1/health/ready', 'ready');
      operations.set('http://127.0.0.1:3002/users/docker_setup_admin', 'admin');
    }
    if (!env.SAMSAR_SETUP_CLIENT_INTERNAL_URL) operations.set('http://127.0.0.1:3000', 'client');
  }
  return async (url, options = {}) => {
    const action = operations.get(String(url));
    if (!action) return direct(url, options);
    const input = action === 'admin' ? { action, headers: options.headers, body: options.body } : { action };
    const output = await capture(
      ['--profile', 'core', 'exec', '-T', 'processor', 'node', '--input-type=module', '-e', probe],
      { signal: options.signal, input: JSON.stringify(input) },
    );
    const { status, result } = JSON.parse(output);
    return new Response(result, { status });
  };
}
