import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { serviceDirectory, workspaceRoot } from './harness.mjs';
import { buildSupersetBaseline, loadSupersetBaseline, schemaIdentity } from './superset-baseline.mjs';
import { auditSupersets, behaviorDifferences, fieldFloor, fieldGaps } from './superset-compare.mjs';
import { inspectSchemas, sourceServices } from './superset-inspect.mjs';

const standalone = existsSync(join(workspaceRoot, 'deploy/compose/docker-compose.yml')) &&
  !existsSync(join(workspaceRoot, 'services/mail-processor/package.json'));
const services = new Set(sourceServices.filter(service => !standalone || service !== 'mail-processor'));
let inventory;
function getInventory() {
  inventory ??= Promise.all([loadSupersetBaseline({ includeLicense: !standalone }), inspectSchemas({ services: [...services] })]);
  return inventory;
}

function summarize(failures) {
  if (!failures.length) return '';
  return failures.map(({ identity, owner, gaps }) => {
    const more = gaps.length > 8 ? ' and ' + (gaps.length - 8) + ' more' : '';
    return identity + ' ' + owner + ': ' + gaps.slice(0, 8).join(', ') + more;
  }).join('\n');
}

function inspectCandidate(service, specifier, exportName, root = workspaceRoot) {
  return new Promise((resolve, reject) => {
    const path = fileURLToPath(new URL('./superset-candidate.mjs', import.meta.url));
    const child = fork(path, [service, specifier, exportName], {
      execArgv: ['--experimental-import-meta-resolve'], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { ...process.env, SAMSAR_SCHEMA_WORKSPACE: root, DOTENV_CONFIG_PATH: process.platform === 'win32' ? 'NUL' : '/dev/null',
        MONGO_URL: 'mongodb://127.0.0.1:1/schema_test_unconnected' },
    });
    let result;
    let diagnostics = '';
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-2500); });
    child.on('message', message => { result = message; });
    child.on('error', reject);
    child.on('close', code => {
      if (code || !result) reject(new Error('Candidate import failed: ' + diagnostics));
      else resolve(result);
    });
  });
}

test('every public service entry point still exports the shared schema for its original collection', async () => {
  const [archive, live] = await getInventory();
  const publicSchemas = live.filter(record => record.modelName !== 'License');
  for (const record of publicSchemas) {
    assert.ok(record.usesSharedSchema, record.service + '/' + record.file + ' must import @samsar/db');
  }
  for (const schema of archive) {
    for (const source of schema.sources.filter(entry => services.has(entry.service))) {
      const record = live.find(entry => entry.service === source.service && entry.file === source.file &&
        entry.modelName === (source.modelName ?? schema.modelName) && schemaIdentity(entry) === schemaIdentity(schema));
      assert.ok(record, 'Missing ' + source.service + '/' + source.file + ' for ' + schema.modelName);
      for (const name of source.exports) assert.ok(record.exports.includes(name), source.file + ' lost export ' + name);
    }
  }
});

test('every persisted or embedded schema retains its historical field floor and each migrated declaration has the full union', async t => {
  const [archive, live] = await getInventory();
  const name = process.env.SAMSAR_SCHEMA_MODEL;
  const database = process.env.SAMSAR_SCHEMA_DATABASE;
  const matches = record => (!name || record.modelName === name || record.sources?.some(source => source.modelName === name)) &&
    (!database || record.database === database);
  const selection = archive.filter(matches);
  assert.ok(selection.length, 'No baseline matches the model and database supplied.');
  const identities = new Set(selection.map(schemaIdentity));
  const variants = !name && !database ? live : live.filter(item => matches(item) || identities.has(schemaIdentity(item)));
  const direct = process.env.SAMSAR_SCHEMA_CANDIDATE;
  if (direct) {
    assert.ok(name && selection.length === 1, 'Select one stored model with SAMSAR_SCHEMA_MODEL and, if necessary, SAMSAR_SCHEMA_DATABASE.');
    const [specifier, exportName = 'default'] = direct.split('#');
    const expected = selection[0];
    const candidate = await inspectCandidate(process.env.SAMSAR_SCHEMA_SERVICE || 'processor', specifier, exportName);
    if (expected.kind === 'model') assert.equal(candidate.collectionName, expected.collectionName);
    if (candidate.kind === 'model') {
      assert.equal(expected.kind, 'model');
      assert.equal(candidate.modelName, name);
    }
    const gaps = fieldGaps(fieldFloor(expected, variants), [candidate]);
    assert.equal(gaps.length, 0, gaps.join(', '));
    return;
  }
  const failures = auditSupersets(selection, variants, {
    requireAll: true, services,
  });
  if (name) {
    const differences = behaviorDifferences(variants);
    if (differences.length) t.diagnostic('Live fields with differing types or defaults (' + differences.length +
      '): ' + differences.slice(0, 15).join(', '));
  }
  assert.equal(failures.length, 0, summarize(failures));
});

test('removing a sole-origin VideoSession leaf fails even if the original declaration was already replaced', async () => {
  const [archive, current] = await getInventory();
  const video = archive.find(record => record.modelName === 'VideoSession');
  const variants = current.filter(record => schemaIdentity(record) === schemaIdentity(video));
  const path = 'branchRenderPaths.audioTimeline.connectedLayerIndex';
  assert.ok(variants.some(record => Object.hasOwn(record.paths, path)));
  // Use one real archived origin. The case still exercises a last-owner
  // migration if later fixture reviews add additional declarations of this path.
  const [type, owners] = Object.entries(video.paths[path])[0];
  const historical = { ...video, paths: { ...video.paths, [path]: { [type]: [owners[0]] } } };

  // Rebuild neither the floor nor the fixture from the mutilated declarations.
  const removed = variants.map(record => {
    const paths = { ...record.paths };
    delete paths[path];
    return { ...record, paths, usesSharedSchema: false };
  });
  const group = auditSupersets([historical], removed);
  assert.ok(group.some(row => row.owner === 'union of current declarations' && row.gaps.includes(path + ' (missing)')));
  // A legacy peer still carries the leaf, but a single migrated service loses it.
  const incomplete = { ...removed[0], usesSharedSchema: true, file: 'migrated-schema.js' };
  const partial = auditSupersets([video], [...variants.map(record => ({ ...record, usesSharedSchema: false })), incomplete]);
  assert.ok(partial.some(row => row.owner.endsWith('/migrated-schema.js') && row.gaps.includes(path + ' (missing)')));
  assert.ok(partial.every(row => row.owner.endsWith('/migrated-schema.js')));
  assert.equal(auditSupersets([video], [])[0].gaps[0], 'schema missing');
});

test('explicit descendants and typed fields survive opaque containers while type and default conflicts remain distinct', () => {
  const paths = { score: { type: 'Number', options: { default: 0 } },
    items: { type: 'Array<Embedded>', options: {} }, 'items.label': { type: 'String', options: {} },
    metadata: { type: 'Mixed', options: {} } };
  const variant = { paths };
  const floor = fieldFloor(null, [variant]);
  const loose = { paths: { score: { type: 'Mixed' }, items: { type: 'Array<Mixed>' }, metadata: { type: 'Mixed' } } };
  assert.deepEqual(fieldGaps(floor, [loose]), ['score (only Mixed remains)', 'items (only Mixed remains)', 'items.label (missing)']);
  for (const definition of [{ type: 'String', options: { default: 0 } }, { type: 'Number', options: { default: 9 } }]) {
    const changed = { paths: { ...paths, score: definition } };
    assert.deepEqual(fieldGaps(floor, [changed]), []);
    assert.deepEqual(behaviorDifferences([variant, changed]), ['score']);
  }
});

test('normal inventory gates an unmarked shared getter without migrating locally defined siblings or embedded-only users', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'samsar-schema-origin-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const service = join(dir, 'samsar_generator');
  const dependency = join(service, 'node_modules/@samsar/db');
  const wrappers = join(service, 'src/schema');
  await mkdir(dependency, { recursive: true });
  await mkdir(wrappers, { recursive: true });
  const require = createRequire(join(serviceDirectory('generator'), 'package.json'));
  const installedModules = dirname(dirname(require.resolve('mongoose/package.json')));
  await symlink(installedModules, join(dir, 'node_modules'), 'junction');
  await writeFile(join(service, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@samsar/db': 'file:./vendor' } }));
  await writeFile(join(dependency, 'package.json'), JSON.stringify({ type: 'module', exports: { './model': './model.js', './child': './child.js' } }));
  await writeFile(join(dependency, 'model.js'), `
    import mongoose from 'mongoose';
    export function getEvent(connection) {
      return connection.models.Event || connection.model('Event', new mongoose.Schema({ common: String }), 'events');
    }
  `);
  await writeFile(join(dependency, 'child.js'), "import mongoose from 'mongoose'; export const child = new mongoose.Schema({ label: String });");
  await writeFile(join(service, 'src/helper.js'), "export { getEvent } from '@samsar/db/model';");
  await writeFile(join(wrappers, 'Event.js'), `
    import mongoose from 'mongoose';
    import { getEvent } from '../helper.js';
    export default getEvent(mongoose.connection);
  `);
  await writeFile(join(wrappers, 'Legacy.js'), `
    import mongoose from 'mongoose';
    export default mongoose.model('Legacy', new mongoose.Schema({ rare: Number }), 'events');
  `);
  await writeFile(join(wrappers, 'LocalParent.js'), `
    import mongoose from 'mongoose';
    import { child } from '@samsar/db/child';
    export default mongoose.model('LocalParent', new mongoose.Schema({ part: child }));
  `);
  const variants = await inspectSchemas({ root: dir, services: ['generator'] });
  assert.deepEqual(Object.fromEntries(variants.map(record => [record.modelName, record.usesSharedSchema])), {
    Event: true, Legacy: false, LocalParent: false,
  });
  const failures = auditSupersets(buildSupersetBaseline(variants), variants);
  assert.deepEqual(failures.map(row => [row.owner, row.gaps]), [['generator/src/schema/Event.js', ['rare (missing)']]]);
  const factoryResult = await inspectCandidate('generator', '@samsar/db/model', 'getEvent', dir);
  assert.equal(factoryResult.modelName, 'Event');
  assert.equal(factoryResult.collectionName, 'events');
  assert.deepEqual(fieldGaps(fieldFloor(null, variants.filter(item => item.collectionName === 'events')), [factoryResult]), ['rare (missing)']);
});

test('shared physical collections combine aliases and distinct databases keep separate fields', () => {
  function declaration(modelName, database, path) {
    return { kind: 'model', database, modelName, collectionName: 'events', service: 'processor',
      file: modelName + '.js', exports: ['default'], paths: { [path]: { type: 'String', options: {} } } };
  }
  const variants = [declaration('Event', 'default', 'primary'), declaration('EventAlias', 'default', 'legacy'),
    declaration('Event', 'SamsarGallery', 'gallery')];
  const archive = buildSupersetBaseline(variants);
  assert.equal(archive.length, 2);
  const failures = auditSupersets(archive, variants.map((record, i) => ({ ...record, usesSharedSchema: i === 0 })));
  assert.deepEqual(failures.map(item => item.gaps), [['legacy (missing)']]);
});

test('a field introduced by a worker after the baseline is immediately required in the shared schema', () => {
  const existing = { kind: 'model', database: 'default', collectionName: 'jobs', modelName: 'Job',
    file: 'src/schema/Job.js', service: 'processor', exports: ['default'],
    paths: { status: { type: 'String', options: {} } } };
  const archived = buildSupersetBaseline([existing]);
  const worker = { ...existing, service: 'generator', paths: { ...existing.paths,
    provider: { type: 'Nested', options: {} }, 'provider.attemptId': { type: 'String', options: {} } } };
  const partial = { ...existing, usesSharedSchema: true };
  const gaps = auditSupersets(archived, [worker, partial]);
  assert.deepEqual(gaps.map(row => [row.owner, row.gaps]), [
    ['processor/src/schema/Job.js', ['provider (missing)', 'provider.attemptId (missing)']],
  ]);
  const complete = { ...partial, paths: { ...worker.paths, extra: { type: 'Boolean', options: {} } } };
  assert.deepEqual(auditSupersets(archived, [worker, complete]), []);
});
