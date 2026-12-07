import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, extname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspectSchema } from './superset-inspect.mjs';
import { trackSharedSchemaImports } from './superset-imports.mjs';

const [service, directory] = process.argv.slice(2);
const require = createRequire(join(directory, 'package.json'));
const mongoose = require('mongoose');
const tracker = trackSharedSchemaImports();
const knownSchemaRoots = ['src/schema/', 'schema/'];
const galleryRegistrar = 'src/models/gallery/GalleryDatabase.js';
const registeredElsewhere = new Map();
const records = [];

// Imports must be safe on a developer machine even when a local database is
// running. This probe only constructs schemas and disconnected models.
mongoose.Connection.prototype.openUri = () => { throw new Error('Unexpected database connection during schema inspection'); };
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);

const toUrl = file => pathToFileURL(join(directory, file)).href;
async function emit(file, schema, kind, modelName, database, collectionName, exported) {
  records.push({
    service, file, kind, database, modelName, collectionName, exports: exported.sort(),
    usesSharedSchema: await tracker.ownsSchema(join(directory, file), schema),
    ...inspectSchema(schema),
  });
}

const ignoredDirectories = new Set(['node_modules', 'dist', 'build', 'coverage', 'test', 'tests', '__tests__']);
async function* codeFiles(dir, parents = new Set()) {
  const actual = await realpath(dir);
  if (parents.has(actual)) throw new Error('Directory cycle while inspecting ' + dir);
  const ancestors = new Set(parents).add(actual);
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (entry.name.startsWith('.') || ignoredDirectories.has(entry.name)) continue;
    const path = join(dir, entry.name);
    const type = entry.isSymbolicLink() ? await stat(path) : entry;
    if (type.isDirectory()) {
      yield* codeFiles(path, ancestors);
    } else if (/\.[cm]?[jt]s$/.test(entry.name) && !/\.(test|spec|d)\.[cm]?[jt]s$/.test(entry.name)) {
      yield relative(directory, path).split(sep).join('/');
    }
  }
}

async function modulesToInspect() {
  const files = [];
  for await (const file of codeFiles(directory)) {
    if (knownSchemaRoots.some(root => file.startsWith(root))) {
      files.push(file);
      continue;
    }
    if (service === 'processor' && file === galleryRegistrar) continue;
    // Discover inline schemas outside the conventional folders as well. An
    // uninvoked factory trips the no-output check below and needs an adapter.
    const source = await readFile(join(directory, file), 'utf8');
    if (/\bmongoose\b/.test(source) && /\bnew\s+(?:mongoose\.)?Schema\s*\(|\bmodel\s*\(\s*['"`][^'"`]+['"`]\s*,/.test(source)) {
      files.push(file);
    }
  }
  if (!files.length) throw new Error('No schema modules under ' + directory);
  return files;
}

async function registerGallery() {
  const root = mongoose.connection;
  const alternate = mongoose.createConnection();
  const { getGalleryModels } = await import(toUrl(galleryRegistrar));
  let database;
  // Run the actual registration so a model rename or database change is
  // visible even when its raw schema still lives under the old filename.
  Object.defineProperty(root, 'readyState', { configurable: true, get: () => 1 });
  root.useDb = name => { database = name; return alternate; };
  try {
    const models = await getGalleryModels();
    if (!database || !Object.keys(models).length) throw new Error('Missing gallery registration');
    for (const model of Object.values(models)) {
      if (model.db !== alternate) throw new Error('Unrecognized gallery connection: ' + model.modelName);
      registeredElsewhere.set(model.schema, { model, database });
    }
  } finally {
    delete root.readyState;
    delete root.useDb;
  }
}

async function inspectModule(file) {
  // Separate definitions of Session and NotificationMailer live in a single
  // service. Each module must see an empty default registry to expose its own
  // schema, including registrations it forgot to export.
  mongoose.deleteModel(/.*/);
  const module = await import(toUrl(file));
  const byValue = new Map();
  const entries = Object.entries(module).filter(([name]) => name !== 'module.exports');
  // A CommonJS module that builds its exports object dynamically has no
  // synthetic named ESM exports. Record its actual property accessors too.
  if (Object.hasOwn(module, 'module.exports') && module.default &&
      !module.default.instanceOfSchema && !module.default.modelName) {
    for (const [key, value] of Object.entries(module.default)) entries.push(['default.' + key, value]);
  }
  for (const [name, value] of entries) {
    if (!byValue.has(value)) byValue.set(value, []);
    byValue.get(value).push(name);
  }
  const models = new Set(Object.values(mongoose.models));
  for (const value of byValue.keys()) if (value?.modelName && value.schema) models.add(value);
  const before = records.length;
  for (const model of models) {
    const database = model.db === mongoose.connection ? 'default' : model.db?.name;
    if (!database) throw new Error('Unidentified connection for ' + model.modelName);
    await emit(file, model.schema, 'model', model.modelName, database, model.collection.name, byValue.get(model) || []);
  }
  for (const [value, names] of byValue) {
    if (!value?.instanceOfSchema) continue;
    const gallery = registeredElsewhere.get(value);
    if (gallery) {
      await emit(file, value, 'model', gallery.model.modelName, gallery.database, gallery.model.collection.name, names);
      registeredElsewhere.delete(value);
    } else {
      const name = names.find(name => name !== 'default')?.replace(/^default\./, '') || basename(file, extname(file));
      await emit(file, value, 'embedded', name, null, null, names);
    }
  }
  // The mail repository currently contains an empty CustomNotificationMailer
  // placeholder. Recognize it by contents, so later definitions get inspected.
  if (records.length === before && (await readFile(join(directory, file), 'utf8')).trim()) {
    throw new Error('No model, schema export, or registration found');
  }
}

try {
  if (service === 'processor') await registerGallery();
  for (const file of await modulesToInspect()) {
    try { await inspectModule(file); }
    catch (cause) { throw new Error('Unable to inspect ' + service + '/' + file, { cause }); }
  }
  if (registeredElsewhere.size) throw new Error('Gallery registered models without an inventoried schema file');
  tracker.stop();
  process.send(records, error => {
    if (error) console.error(error);
    process.exit(error ? 1 : 0);
  });
} catch (error) {
  console.error(error);
  process.exit(1);
}
