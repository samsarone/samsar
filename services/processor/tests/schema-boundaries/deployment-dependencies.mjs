import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const json = file => JSON.parse(readFileSync(file, 'utf8'));

// All registry dependencies must match. The schema release itself is taken
// from the selected checkout below, including when comparing old/new releases.
function registryPackages(lock) {
  const packages = structuredClone(lock.packages);
  delete packages['node_modules/@samsar/db'];
  delete packages[''].dependencies['@samsar/db'];
  return packages;
}

function installedDependencies(directory, source, lock) {
  for (const candidate of new Set([directory, source].filter(Boolean))) {
    if (candidate !== directory &&
        !isDeepStrictEqual(registryPackages(json(join(candidate, 'package-lock.json'))), registryPackages(lock))) continue;
    const require = createRequire(join(candidate, 'package.json'));
    for (const modules of require.resolve.paths('mongoose')) {
      const manifest = join(modules, 'mongoose', 'package.json');
      if (existsSync(manifest) && json(manifest).version === lock.packages['node_modules/mongoose'].version) return modules;
    }
  }
  throw new Error('Install the service dependencies matching ' + join(directory, 'package-lock.json'));
}

export function stageSnapshotDependencies(staged, directory, source) {
  const lock = json(join(directory, 'package-lock.json'));
  const modules = installedDependencies(directory, source, lock);
  const destination = join(staged, 'node_modules');
  mkdirSync(join(destination, '@samsar'), { recursive: true });
  for (const entry of readdirSync(modules)) {
    if (entry === '@samsar') {
      for (const installed of readdirSync(join(modules, entry))) {
        if (installed !== 'db') {
          symlinkSync(join(modules, entry, installed), join(destination, entry, installed), 'dir');
        }
      }
    } else if (!entry.startsWith('.')) {
      symlinkSync(join(modules, entry), join(destination, entry), 'dir');
    }
  }
  const spec = json(join(directory, 'package.json')).dependencies['@samsar/db'];
  const locked = lock.packages['node_modules/@samsar/db'];
  assert.equal(locked?.resolved, spec, 'service schema dependency does not match its lockfile');
  if (!spec) return;
  assert.match(spec, /^file:vendor\/samsar-db-[\w.+-]+\.tgz$/);
  const archive = join(directory, spec.slice('file:'.length));
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64');
  assert.equal(integrity, locked.integrity, 'schema release differs from the locked payload');
  const local = join(destination, '@samsar/db');
  mkdirSync(local);
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', local]);
  const installed = json(join(local, 'package.json'));
  assert.equal(installed.name, '@samsar/db');
  assert.equal(installed.version, locked.version);
}
