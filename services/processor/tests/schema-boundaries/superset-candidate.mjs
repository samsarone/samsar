import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serviceDirectory } from './harness.mjs';
import { inspectSchema } from './superset-inspect.mjs';

// Fresh process: the service's legacy model cannot mask an incomplete factory
// through connection.models. Resolve the ESM import from the consuming service.
const [service, specifier, exportName] = process.argv.slice(2);
const consumer = pathToFileURL(join(serviceDirectory(service), 'package.json'));
const mongoose = createRequire(consumer)('mongoose');
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);
const dependency = await import(import.meta.resolve(specifier, consumer.href));
const entry = dependency[exportName];
if (!entry) throw new Error('Missing ' + exportName + ' export from ' + specifier);
const connection = mongoose.createConnection();
try {
  const value = typeof entry === 'function' && !entry.modelName ? await entry(connection) : entry;
  if (value?.modelName && value.schema?.paths) {
    if (value !== entry && value.db !== connection) throw new Error('Model factory ignored the supplied connection');
    process.send({ kind: 'model', modelName: value.modelName, collectionName: value.collection.name,
      paths: inspectSchema(value.schema).paths });
  } else if (value?.paths && typeof value.eachPath === 'function') {
    process.send({ kind: 'embedded', collectionName: value.options.collection ?? null, paths: inspectSchema(value).paths });
  } else {
    throw new Error('The selected export must be a Mongoose model, schema or connection-based factory.');
  }
} finally {
  await connection.close();
}
