import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { stageSnapshotDependencies } from './deployment-dependencies.mjs';

test('staged snapshots use their own locked package even when the host has another release', t => {
  const root = mkdtempSync(join(tmpdir(), 'samsar-schema-snapshot-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, data) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  };
  const source = join(root, 'source');
  const snapshot = join(root, 'snapshot');
  const spec = 'file:vendor/samsar-db-1.0.0.tgz';
  const archive = join(snapshot, spec.slice(5));
  const mongoose = { version: '8.24.2' };
  const manifest = { name: 'example-worker', dependencies: { mongoose: '^8.0.0' } };
  const schema = { name: '@samsar/db', version: '1.0.0' };
  const makeLock = deps => ({ packages: { '': { dependencies: deps }, 'node_modules/mongoose': mongoose } });
  write(join(source, 'node_modules/mongoose/package.json'), mongoose);
  write(join(source, 'node_modules/@samsar/db/package.json'), { ...schema, version: '0.9.0' });
  write(join(source, 'package.json'), manifest);
  write(join(source, 'package-lock.json'), makeLock(manifest.dependencies));

  write(join(snapshot, 'package.json'), manifest);
  write(join(snapshot, 'package-lock.json'), makeLock(manifest.dependencies));
  stageSnapshotDependencies(join(root, 'old-service'), snapshot, source);
  assert.equal(existsSync(join(root, 'old-service/node_modules/@samsar/db')), false);

  mkdirSync(dirname(archive), { recursive: true });
  write(join(root, 'package/package.json'), schema);
  execFileSync('tar', ['-czf', archive, '-C', root, 'package']);
  const dependencies = { ...manifest.dependencies, '@samsar/db': spec };
  const current = makeLock(dependencies);
  current.packages['node_modules/@samsar/db'] = {
    version: schema.version, resolved: spec,
    integrity: 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64'),
  };
  write(join(snapshot, 'package.json'), { ...manifest, dependencies });
  write(join(snapshot, 'package-lock.json'), current);
  stageSnapshotDependencies(join(root, 'current-service'), snapshot, source);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'current-service/node_modules/@samsar/db/package.json'))), schema);

  write(archive, 'damaged payload');
  assert.throws(() => stageSnapshotDependencies(join(root, 'damaged'), snapshot, source), /locked payload/);
  current.packages['node_modules/mongoose'] = { version: '8.9.0' };
  write(join(snapshot, 'package-lock.json'), current);
  assert.throws(() => stageSnapshotDependencies(join(root, 'incompatible'), snapshot, source), /Install the service dependencies/);
});
