import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceRoot } from './harness.mjs';

const directory = fileURLToPath(new URL('./', import.meta.url));
const mode = process.argv[2] || 'all';
if (process.argv.length > 3 || !['all', 'offline', 'snapshots', 'mongo', 'images'].includes(mode)) {
  throw new Error('Usage: npm run test:schema-boundaries -- [offline|snapshots|mongo|images|all]');
}
const files = readdirSync(directory).filter(file => file.endsWith('.test.mjs')).sort();
const buildContexts = existsSync(join(workspaceRoot, 'samsar_processor/package.json'));
const groups = {
  offline: ['--test', ...files.filter(file => !file.endsWith('.integration.test.mjs'))],
  snapshots: buildContexts ? ['current-source-images.sh', '--snapshots'] : ['images.mjs', '--snapshots'],
  mongo: ['--test', '--test-concurrency=1', ...files.filter(file => file.endsWith('.integration.test.mjs'))],
  images: ['images.mjs'],
};

// A missing prerequisite in one group must not suppress checks in the others.
for (const [name, args] of Object.entries(groups)) {
  if (mode !== 'all' && mode !== name) continue;
  console.log('\nRunning schema boundaries (' + name + ')');
  // Some product modules load dotenv at import time. Use a disposable fixture
  // URI in DB tests and a deliberately unreachable loopback address elsewhere.
  const command = args[0].endsWith('.sh') ? 'bash' : process.execPath;
  const result = spawnSync(command, args.map(arg => /\.(mjs|sh)$/.test(arg) ? join(directory, arg) : arg), {
    stdio: 'inherit',
    env: { ...process.env, PATH: dirname(process.execPath) + delimiter + process.env.PATH,
      DOTENV_CONFIG_PATH: process.platform === 'win32' ? 'NUL' : '/dev/null',
      MONGO_URL: 'mongodb://127.0.0.1:1/schema_test_unconnected' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
}
