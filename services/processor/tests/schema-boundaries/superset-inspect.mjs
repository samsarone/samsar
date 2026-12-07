import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serviceDirectory, workspaceRoot } from './harness.mjs';

export const sourceServices = [
  'processor', 'generator', 'express-video-listener', 'ai-video-layer-generator',
  'audio-generator', 'assistant-query-processor', 'frames-processor',
  'video-generator', 'task-processor', 'mail-processor',
];

function normalize(value) {
  if (value === undefined) return { undefined: true };
  if (typeof value === 'function') {
    return { function: value.name, source: Function.prototype.toString.call(value) };
  }
  if (typeof value === 'bigint') return { bigint: String(value) };
  if (value instanceof RegExp) return { pattern: value.source, flags: value.flags };
  if (value instanceof Date) return { date: value.toISOString() };
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, normalize(value[key])]));
  }
  return value;
}

function pathShape(path) {
  const options = normalize(Object.fromEntries(
    Object.entries(path.options || {}).filter(([key]) => key !== 'type' && key !== 'of'),
  ));
  // Child schema options affect casting, _id generation, and retention just as
  // much as the parent path options. Never execute a deployment-aware default.
  if (path.schema) options.embeddedSchema = normalize(path.schema.options);
  if (path.$isMongooseDocumentArray) return { type: 'Array<Embedded>', options };
  if (path.schema) return { type: 'Embedded', options };
  if (path.instance === 'Array' || path.instance === 'Map') {
    const child = path.getEmbeddedSchemaType?.() || path.$__schemaType || path.caster;
    if (!child) throw new Error('No element type for ' + path.instance + ' ' + path.path);
    const element = pathShape(child);
    if (Object.keys(element.options).length) options.element = element.options;
    return { type: path.instance + '<' + element.type + '>', options };
  }
  if (!path.instance) throw new Error('Unrecognized Mongoose SchemaType at ' + path.path);
  return { type: path.instance, options };
}

// Dotted paths omit array indices, as in Mongoose filters. Maps use .$*.
// Record the container as well as all leaves, distinguishing e.g. Mixed[]
// from a document array even when historical children have the same names.
export function inspectSchema(schema) {
  const paths = Object.create(null);
  function visitPath(path, name, ancestors) {
    paths[name] = pathShape(path);
    if (path.schema) {
      if (ancestors.has(path.schema)) {
        paths[name].options.recursiveTarget = ancestors.get(path.schema);
      } else {
        visitSchema(path.schema, name, ancestors);
      }
    } else if (path.instance === 'Map') {
      visitPath(path.$__schemaType, name + '.$*', ancestors);
    } else if (path.instance === 'Array') {
      let element = path;
      while (element.instance === 'Array' && !element.schema) {
        element = element.getEmbeddedSchemaType?.() || element.caster;
      }
      if (element.schema) visitSchema(element.schema, name, ancestors);
      if (element.instance === 'Map') visitPath(element.$__schemaType, name + '.$*', ancestors);
    }
  }
  function visitSchema(current, prefix, parents) {
    const ancestors = new Map(parents).set(current, prefix);
    const fullName = name => prefix ? prefix + '.' + name : name;
    for (const name of Object.keys(current.nested)) {
      paths[fullName(name)] = { type: 'Nested', options: {} };
    }
    for (const [name, field] of Object.entries(current.paths)) {
      // Mongoose also exposes each map's wildcard directly in schema.paths.
      if (name.endsWith('.$*') && current.path(name.slice(0, -3))?.instance === 'Map') continue;
      visitPath(field, fullName(name), ancestors);
    }
  }
  visitSchema(schema, '', new Map());
  return {
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b, 'en'))),
    options: normalize(schema.options),
    // Preserve compound key order. Swapping two keys changes the index.
    indexes: schema.indexes().map(([keys, options]) => [Object.entries(keys), normalize(options)]),
  };
}

function inspectService(service, directory) {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('./superset-service.mjs', import.meta.url)), [service, resolvePath(directory)], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      execArgv: process.execArgv.filter(arg => arg === '--preserve-symlinks'),
      env: {
        ...process.env,
        DOTENV_CONFIG_PATH: process.platform === 'win32' ? 'NUL' : '/dev/null',
        MONGO_URL: 'mongodb://127.0.0.1:1/schema_test_unconnected',
      },
    });
    let errorOutput = '';
    let records;
    child.stderr.on('data', data => { errorOutput = (errorOutput + data.toString()).slice(-8000); });
    child.on('error', reject);
    child.on('message', message => { records = message; });
    child.on('close', code => {
      if (code !== 0 || !Array.isArray(records) || !records.length) {
        reject(new Error('Schema inspection failed in ' + service + ' (exit ' + code + '): ' + errorOutput));
      } else {
        resolve(records);
      }
    });
  });
}

export async function inspectSchemas({ root = workspaceRoot, services } = {}) {
  const standalone = existsSync(join(root, 'deploy/compose/docker-compose.yml')) &&
    !existsSync(join(root, 'services/mail-processor/package.json'));
  const selected = services ?? sourceServices.filter(service => service !== 'mail-processor' || !standalone);
  const groups = await Promise.all(selected.map(service =>
    inspectService(service, serviceDirectory(service, root)),
  ));
  return groups.flat();
}
