import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { matchingSnapshotInstall } from './deployment-dependencies.mjs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { serviceDirectory, workspaceRoot } from './harness.mjs';

const commonServices = [
  'processor', 'generator', 'audio-generator', 'frames-processor', 'video-generator',
  'ai-video-layer-generator', 'express-video-listener', 'assistant-query-processor', 'task-processor',
];
const selectedRoot = resolve(workspaceRoot);
const hasSource = root => existsSync(join(root, 'samsar_processor', 'package.json'));
const sourceRoot = [
  selectedRoot, fileURLToPath(new URL('../../../', import.meta.url)),
  dirname(selectedRoot), join(dirname(selectedRoot), 'samsar_one'),
].find(hasSource);
const probe = readFileSync(new URL('./deployment-probe.mjs', import.meta.url), 'utf8');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const layouts = [];

if (hasSource(selectedRoot)) {
  layouts.push(['source', selectedRoot]);
  for (const [edition, root] of [
    ['standalone', join(selectedRoot, 'samsar')],
    ['production', resolve(selectedRoot, '../samsar-production')],
  ]) {
    if (existsSync(root)) layouts.push([edition, root]);
    else test.skip(`${edition} snapshot parity (checkout absent at ${root})`, () => {});
  }
} else if (existsSync(join(selectedRoot, 'compose.production.yml'))) {
  layouts.push(['production', selectedRoot]);
} else {
  assert.ok(existsSync(join(selectedRoot, 'deploy/compose/docker-compose.yml')),
    'Set SAMSAR_SCHEMA_WORKSPACE to a source, standalone, or production checkout.');
  layouts.push(['standalone', selectedRoot]);
}

function checkInstallInputs(directory, checkout) {
  const manifest = readJson(join(directory, 'package.json'));
  const lock = readJson(join(directory, 'package-lock.json'));
  assert.ok(manifest.dependencies.mongoose, 'service must supply its Mongoose runtime');
  assert.ok(lock.packages['node_modules/mongoose']?.version, 'missing locked Mongoose runtime');
  for (const [name, spec] of Object.entries(manifest.dependencies)) {
    assert.equal(lock.packages[''].dependencies[name], spec, `stale lock for ${name}`);
    if (!spec.startsWith('file:')) continue;
    const payload = realpathSync(resolve(directory, spec.slice('file:'.length)));
    const location = relative(realpathSync(checkout), payload);
    assert.ok(location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location),
      `local dependency ${name} must ship in the checkout`);
    if (statSync(payload).isDirectory()) {
      assert.equal(readJson(join(payload, 'package.json')).name, name);
    } else {
      const integrity = lock.packages[`node_modules/${name}`]?.integrity;
      assert.ok(integrity, `missing locked digest for ${name}`);
      const [algorithm, expected] = integrity.split('-');
      assert.equal(createHash(algorithm).update(readFileSync(payload)).digest('base64'), expected,
        `local dependency ${name} differs from its lock`);
    }
  }
  return lock;
}

function runPublicationProbe(service, edition, directory) {
  const modules = matchingSnapshotInstall(directory, sourceRoot && serviceDirectory(service, sourceRoot));
  const staged = mkdtempSync(join(tmpdir(), 'samsar-deployment-schema-'));
  try {
    // Preserve symlinks so relative imports use the snapshot while bare imports
    // use the selected installation. No service shares a model registry here.
    symlinkSync(join(directory, 'src'), join(staged, 'src'), 'dir');
    symlinkSync(join(directory, 'package.json'), join(staged, 'package.json'), 'file');
    symlinkSync(modules, join(staged, 'node_modules'), 'dir');
    const result = spawnSync(process.execPath, ['--preserve-symlinks', '--input-type=module', '-',
      service, edition], { input: probe, cwd: staged, encoding: 'utf8', timeout: 20_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

for (const [edition, root] of layouts) {
  const services = edition === 'standalone' ? commonServices : [...commonServices, 'mail-processor'];
  test(`${edition} schema consumers include their locked runtime and local dependencies`, async t => {
    for (const service of services) {
      await t.test(service, () => checkInstallInputs(serviceDirectory(service, root), root));
    }
  });
  for (const service of ['processor', 'generator']) {
    test(`${edition} ${service} publication entry points retain their ESM and BSON contracts`, () => {
      const directory = serviceDirectory(service, root);
      runPublicationProbe(service, edition, directory);
    });
  }
}
