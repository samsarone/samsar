import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const publicFixture = new URL('./superset-fixtures/fields.json', import.meta.url);
// Standalone source sync already excludes this directory with the licensed implementation.
const privateFixture = new URL('../../src/models/license/schema-superset.test-fixture.json', import.meta.url);
const processorDirectory = fileURLToPath(new URL('../../', import.meta.url));
const servicesDirectory = dirname(processorDirectory);
const standaloneCheckout = basename(servicesDirectory) === 'services' &&
  existsSync(join(dirname(servicesDirectory), 'deploy/compose/docker-compose.yml'));

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const compareEntries = (a, b) => compare(a[0], b[0]);
const isLicense = record => record.kind === 'model' &&
  (record.modelName === 'License' || record.sources.some(source => source.modelName === 'License'));

export function schemaIdentity({ kind, database, collectionName, modelName }) {
  // Different registry names can write to the same collection. Embedded schemas
  // have no collection and are identified by their exported schema name.
  return JSON.stringify(kind === 'model'
    ? [kind, database, collectionName]
    : [kind, database, collectionName, modelName]);
}

export function buildSupersetBaseline(records) {
  const groups = new Map();
  for (const record of records) {
    const identity = schemaIdentity(record);
    if (!groups.has(identity)) groups.set(identity, []);
    groups.get(identity).push(record);
  }
  return [...groups].sort(compareEntries).map(([, variants]) => {
    variants.sort((a, b) =>
      compare(a.service, b.service) || compare(a.file, b.file) || compare(a.modelName, b.modelName));
    const { kind, database, collectionName, modelName } = variants[0];
    const fields = new Map();
    const sources = variants.map((variant, index) => {
      for (const [path, descriptor] of Object.entries(variant.paths)) {
        if (!descriptor.type) throw new Error('Missing path type for ' + variant.file + ' ' + path);
        if (!fields.has(path)) fields.set(path, new Map());
        const types = fields.get(path);
        if (!types.has(descriptor.type)) types.set(descriptor.type, []);
        types.get(descriptor.type).push(index);
      }
      return {
        service: variant.service, file: variant.file, exports: [...variant.exports].sort(compare),
        ...(variant.modelName !== modelName ? { modelName: variant.modelName } : {}),
      };
    });
    const paths = Object.fromEntries([...fields].sort(compareEntries).map(([path, types]) =>
      [path, Object.fromEntries([...types].sort(compareEntries))]));
    return { kind, database, collectionName, modelName, sources, paths };
  });
}

async function readFixture(url) {
  const fixture = JSON.parse(await readFile(url, 'utf8'));
  if (fixture.version !== 1 || !Array.isArray(fixture.schemas) || !fixture.schemas.length) {
    throw new Error('Missing or unrecognized schema field baseline in ' + fileURLToPath(url));
  }
  return fixture.schemas;
}

export async function loadSupersetBaseline({ includeLicense = !standaloneCheckout } = {}) {
  const schemas = await readFixture(publicFixture);
  if (schemas.some(isLicense)) throw new Error('License fields belong in the edition-specific fixture.');
  if (includeLicense) {
    const licensed = await readFixture(privateFixture);
    if (licensed.length !== 1 || !isLicense(licensed[0])) throw new Error('Missing License field baseline.');
    schemas.push(...licensed);
  }
  return schemas.sort((a, b) => compare(schemaIdentity(a), schemaIdentity(b)));
}

// Keep one line per field so additions, representation conflicts and originating files are
// reviewable in a normal diff. Numbers identify rows of that model's sorted source list.
function formatFixture(entries) {
  const schemas = entries.map(({ sources, paths, ...identity }) => {
    const metadata = Object.entries(identity).map(([key, value]) =>
      '      ' + JSON.stringify(key) + ': ' + JSON.stringify(value));
    const sourceRows = sources.map(source => '        ' + JSON.stringify(source));
    const fieldRows = Object.entries(paths).map(([path, types]) =>
      '        ' + JSON.stringify(path) + ': ' + JSON.stringify(types));
    return '    {\n' + metadata.join(',\n') + ',\n      "sources": [\n' + sourceRows.join(',\n') +
      '\n      ],\n      "paths": {\n' + fieldRows.join(',\n') + '\n      }\n    }';
  });
  return '{\n  "version": 1,\n  "schemas": [\n' + schemas.join(',\n') + '\n  ]\n}\n';
}

// Run explicitly against the full source workspace to propose an update. A key present in
// only one service must survive even if a later source inspection has already lost it.
async function refresh(root) {
  const { inspectSchemas, sourceServices } = await import('./superset-inspect.mjs');
  for (const service of sourceServices) {
    const manifest = join(root, 'samsar_' + service.replaceAll('-', '_'), 'package.json');
    if (!existsSync(manifest)) throw new Error('Baseline refresh requires the full source workspace: ' + manifest);
  }
  const records = await inspectSchemas({ root, services: sourceServices });
  const inspected = new Set(records.map(record => record.service));
  for (const service of sourceServices) {
    if (!inspected.has(service)) throw new Error('No schemas inspected for ' + service);
  }
  const schemas = buildSupersetBaseline(records);
  const licensed = schemas.filter(isLicense);
  if (licensed.length !== 1) throw new Error('The full source workspace must include the License schema.');

  const current = new Map(schemas.map(schema => [schemaIdentity(schema), schema]));
  for (const url of [publicFixture, privateFixture]) {
    if (!existsSync(url)) continue;
    for (const previous of await readFixture(url)) {
      const paths = current.get(schemaIdentity(previous))?.paths;
      for (const path of Object.keys(previous.paths)) {
        if (!paths || !Object.hasOwn(paths, path)) {
          throw new Error('Would lose reviewed field ' + previous.modelName + '.' + path);
        }
      }
    }
  }

  await mkdir(new URL('./superset-fixtures/', import.meta.url), { recursive: true });
  await writeFile(publicFixture, formatFixture(schemas.filter(schema => !isLicense(schema))));
  await writeFile(privateFixture, formatFixture(licensed));
  const fields = schemas.reduce((count, schema) => count + Object.keys(schema.paths).length, 0);
  console.log(`Recorded ${fields} field paths in ${schemas.length} schema identities across ${records.length} declarations.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] !== '--write' || process.argv.length > 4) {
    throw new Error('Run superset-baseline.mjs --write [source-workspace] to regenerate the reviewed test fixtures.');
  }
  await refresh(process.argv[3] ? resolve(process.argv[3]) : servicesDirectory);
}
