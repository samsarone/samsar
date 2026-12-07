// Explicit image gate. Build the selected edition's processor and worker images
// with its ordinary Compose build first. This runner only uses locally tagged
// images. Run "node tests/schema-boundaries/images.mjs [standalone|production]".
// Pass --snapshots before the edition to validate its source tree on the host.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchingSnapshotInstall } from './deployment-dependencies.mjs';
import { serviceDirectory, workspaceRoot } from './harness.mjs';

const requested = process.argv.slice(2);
const snapshots = requested[0] === '--snapshots';
if (snapshots) requested.shift();
if (requested.length > 1 || requested.some(value => !['standalone', 'production'].includes(value))) {
  throw new Error('Usage: node tests/schema-boundaries/images.mjs [--snapshots] [standalone|production]');
}
const root = resolve(workspaceRoot);
const standaloneCheckout = existsSync(join(root, 'deploy/compose/docker-compose.yml'));
const productionCheckout = existsSync(join(root, 'compose.production.yml'));
const availableEditions = snapshots && (standaloneCheckout || productionCheckout)
  ? [standaloneCheckout ? 'standalone' : 'production'] : ['standalone', 'production'];
const editions = requested.length ? requested : availableEditions;
if (editions.some(edition => !availableEditions.includes(edition))) {
  throw new Error(`The selected checkout at ${root} only contains ${availableEditions.join(', ')}`);
}
const sourceRoot = [root, fileURLToPath(new URL('../../../', import.meta.url)), join(dirname(root), 'samsar_one')]
  .find(candidate => existsSync(join(candidate, 'samsar_processor/package.json')));
const commonServices = [
  'processor', 'generator', 'audio-generator', 'frames-processor', 'video-generator',
  'ai-video-layer-generator', 'express-video-listener', 'assistant-query-processor', 'task-processor',
];
const probe = readFileSync(new URL('./images-probe.mjs', import.meta.url), 'utf8');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error([result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n') ||
      `${command} exited with ${result.status}`);
  }
  return result.stdout.trim();
}

// Host-only snapshot smoke, explicitly selected. Each test imports the
// snapshot's source with its own service's locked dependencies. Apply the real
// processor overlay in a temporary tree so the deployment checkout is untouched.
function runSnapshot(edition, service) {
  const checkout = standaloneCheckout || productionCheckout ? root :
    resolve(root, edition === 'standalone' ? 'samsar' : '../samsar-production');
  const directory = serviceDirectory(service, checkout);
  const modules = matchingSnapshotInstall(directory, sourceRoot && serviceDirectory(service, sourceRoot));
  const staged = mkdtempSync(join(tmpdir(), 'samsar-image-schema-'));
  const options = {
    cwd: staged,
    env: {
      PATH: process.env.PATH, CURRENT_ENV: edition, SAMSAR_DEPLOYMENT_EDITION: edition,
      SAMSAR_RUNTIME: 'docker', DOTENV_CONFIG_PATH: process.platform === 'win32' ? 'NUL' : '/dev/null',
    },
  };
  try {
    for (const path of ['package.json', 'package-lock.json', service === 'mail-processor' ? 'schema' : 'src']) {
      cpSync(join(directory, path), join(staged, path), { recursive: true });
    }
    symlinkSync(modules, join(staged, 'node_modules'), 'dir');
    if (edition === 'production' && service === 'processor') {
      cpSync(join(directory, 'app.js'), join(staged, 'app.js'));
      const overlay = join(checkout, 'docker/overlays/production-assets');
      run(process.execPath, [join(overlay, 'apply-overlay.mjs'), 'services/processor'], {
        ...options, env: { ...options.env, SAMSAR_ASSET_OVERLAY_ROOT: overlay, SAMSAR_ASSET_OVERLAY_APP_ROOT: staged },
      });
    }
    return run(process.execPath, ['--input-type=module', '-', edition, service], { ...options, input: probe });
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

if (!snapshots) run('docker', ['version', '--format', '{{.Server.Version}}']);
const failures = [];
let total = 0;
for (const edition of editions) {
  const standalone = edition === 'standalone';
  const services = standalone ? commonServices : [...commonServices, 'mail-processor'];
  for (const service of services) {
    total++;
    const image = standalone
      ? `${process.env.COMPOSE_PROJECT_NAME || 'samsar'}-${service}:latest`
      : `${process.env.IMAGE_REGISTRY || 'samsar-production'}/${service}:${process.env.IMAGE_TAG || 'local'}`;
    try {
      if (snapshots) {
        console.log(`Host snapshot: ${runSnapshot(edition, service)}`);
        continue;
      }
      const imageId = run('docker', ['image', 'inspect', '--format', '{{.Id}}', image]);
      const result = run('docker', [
        'run', '--rm', '--pull=never', '--network=none', '--read-only', '--cap-drop=ALL',
        '--security-opt=no-new-privileges', '--entrypoint=node', '--env', `CURRENT_ENV=${edition}`,
        '--env', `SAMSAR_DEPLOYMENT_EDITION=${edition}`, '--env', 'SAMSAR_RUNTIME=docker',
        '-i', imageId, '--input-type=module', '-', edition, service,
      ], { input: probe });
      console.log(`${image} (${imageId}): ${result}`);
    } catch (error) {
      failures.push(`${edition}/${service} [${snapshots ? 'host snapshot' : image}]: ${error.message}`);
    }
  }
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
console.log(`${snapshots ? 'Host snapshots' : 'Docker images'}: ${total - failures.length}/${total} passed`);
