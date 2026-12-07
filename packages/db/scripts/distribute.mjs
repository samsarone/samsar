// Run in the source workspace, or in a standalone checkout at packages/db.
// --check needs only Node. It runs before either source-to-deployment sync.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const parent = dirname(packageDir);
const deployment = basename(parent) === 'packages';
const root = deployment ? dirname(parent) : parent;
const production = deployment && existsSync(join(root, '.samsar-production-root'));
const consumers = [
  'processor', 'generator', 'audio-generator', 'frames-processor', 'video-generator',
  'ai-video-layer-generator', 'express-video-listener', 'assistant-query-processor', 'task-processor',
];
const args = process.argv.slice(2);
const serviceDirectory = args[0] === '--check-service' && args.length === 2 && args[1];
const releaseArchive = args[0] === '--install-release' && args.length === 2 && args[1];
assert.ok(serviceDirectory || releaseArchive || ['', '--check', '--check --standalone'].includes(args.join(' ')),
  'Usage: node scripts/distribute.mjs [--check [--standalone] | --check-service <directory> | --install-release <archive>]');
const check = Boolean(serviceDirectory) || args.includes('--check');
if ((!deployment || production) && !args.includes('--standalone')) consumers.push('mail-processor');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const pkg = json(join(packageDir, 'package.json'));
const name = '@samsar/db';
assert.equal(pkg.name, name);
const filename = `samsar-db-${pkg.version}.tgz`;
const spec = 'file:vendor/' + filename;
const releaseFile = join(packageDir, 'release.json');
const integrity = data => 'sha512-' + createHash('sha512').update(data).digest('base64');

function sourceDigest() {
  const files = readdirSync(packageDir).filter(file =>
    ['LICENSE', 'README.md', 'package.json', 'package-lock.json', 'src'].includes(file) ||
      /^tsconfig.*\.json$/.test(file));
  files.push('scripts/build.mjs');
  const digest = createHash('sha256');
  function add(path) {
    const absolute = join(packageDir, path);
    if (statSync(absolute).isDirectory()) {
      for (const entry of readdirSync(absolute).sort()) add(path + '/' + entry);
      return;
    }
    const bytes = readFileSync(absolute);
    digest.update(path + '\0' + bytes.length + '\0').update(bytes);
  }
  for (const path of files.sort()) add(path);
  return digest.digest('hex');
}

function write(file, data) {
  const candidate = file + '.tmp-' + process.pid;
  writeFileSync(candidate, data);
  renameSync(candidate, file);
}
function writeJson(file, data) {
  write(file, JSON.stringify(data, null, 2) + '\n');
}

function buildPackage() {
  const staging = mkdtempSync(join(tmpdir(), 'samsar-db-pack-'));
  try {
    // A fresh output directory prevents removed/renamed model files from
    // leaking into the next release through an older local dist directory.
    const candidate = join(staging, 'package');
    mkdirSync(candidate);
    for (const file of ['package.json', 'LICENSE', 'README.md', 'src']) {
      cpSync(join(packageDir, file), join(candidate, file), { recursive: true });
    }
    execFileSync('npm', ['run', 'build', '--', '--outDir', join(candidate, 'dist')], {
      cwd: packageDir, stdio: 'inherit',
    });
    const [result] = JSON.parse(execFileSync('npm', [
      'pack', '--json', '--ignore-scripts', '--pack-destination', staging, '--cache', join(staging, 'npm-cache'),
    ], { cwd: candidate, encoding: 'utf8' }));
    assert.equal(result.filename, filename);
    assert.ok(result.files.some(f => f.path.startsWith('dist/') && f.path.endsWith('.js')),
      'package must include its compiled runtime');
    assert.ok(result.files.some(f => f.path.startsWith('dist/') && f.path.endsWith('.d.ts')),
      'package must include its type declarations');
    const payload = readFileSync(join(staging, filename));
    assert.equal(integrity(payload), result.integrity);
    return payload;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const sourceSha256 = sourceDigest();
const payload = releaseArchive ? readFileSync(releaseArchive) : check ? undefined : buildPackage();
if (!check && !releaseArchive) assert.equal(sourceDigest(), sourceSha256, 'Package sources changed during the build. Retry distribution.');
const release = check || releaseArchive ? json(releaseFile) : {
  version: pkg.version, sourceSha256, integrity: integrity(payload),
};
assert.equal(release.version, pkg.version);
assert.equal(release.sourceSha256, sourceSha256, 'TypeScript package inputs changed. Run the distribution build.');
if (releaseArchive) assert.equal(integrity(payload), release.integrity, 'archive differs from the release');
// The app owns Mongoose. Any new transitive runtime dependencies require npm to
// resolve their trees before this release updater can install them reproducibly.
assert.deepEqual(Object.keys(pkg.dependencies || {}), []);
const lockEntry = { version: pkg.version, resolved: spec, integrity: release.integrity };
for (const key of ['license', 'engines', 'peerDependencies', 'peerDependenciesMeta']) {
  if (pkg[key]) lockEntry[key] = pkg[key];
}

const directories = serviceDirectory ? [serviceDirectory] : consumers.map(service =>
  deployment ? join(root, 'services', service) : join(root, 'samsar_' + service.replaceAll('-', '_')));
for (const directory of directories) {
  const service = basename(directory);
  const manifestFile = join(directory, 'package.json');
  const lockFile = join(directory, 'package-lock.json');
  const manifest = json(manifestFile);
  const lock = json(lockFile);
  const vendor = join(directory, 'vendor');
  const archive = join(vendor, filename);
  const lockKey = 'node_modules/' + name;
  if (check) {
    assert.equal(manifest.dependencies[name], spec, service + ' manifest is stale');
    assert.equal(lock.packages[''].dependencies[name], spec, service + ' lockfile is stale');
    for (const [key, value] of Object.entries(lockEntry)) {
      assert.deepEqual(lock.packages[lockKey]?.[key], value, service + ' invalid lock entry: ' + key);
    }
    assert.equal(integrity(readFileSync(archive)), release.integrity, service + ' archive differs from the release');
    continue;
  }
  const previous = manifest.dependencies[name];
  mkdirSync(vendor, { recursive: true });
  write(archive, payload);
  manifest.dependencies[name] = spec;
  lock.packages[''].dependencies[name] = spec;
  lock.packages[lockKey] = lockEntry;
  writeJson(manifestFile, manifest);
  writeJson(lockFile, lock);
  if (previous && previous !== spec && /^file:vendor\/samsar-db-[\w.+-]+\.tgz$/.test(previous)) {
    const oldArchive = join(vendor, basename(previous));
    if (existsSync(oldArchive)) rmSync(oldArchive);
  }
}
if (!check && !releaseArchive) writeJson(releaseFile, release);
console.log(`${check ? 'Verified' : 'Distributed'} ${name}@${pkg.version} for ${directories.length} service(s).`);
