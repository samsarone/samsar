// Run on stdin from the service's working directory so even bare ESM imports
// resolve inside the actual image, without mounting the host's node_modules.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';

const [edition, service] = process.argv.slice(2);
// DBString validates this setting when the ownership module is imported.
// No Mongo service is present in the image gate.
process.env.MONGO_URL = 'mongodb://127.0.0.1:1/schema_boundaries';
mongoose.Connection.prototype.openUri = () => assert.fail('model imports must not open Mongo connections');
const lock = JSON.parse(await readFile('./package-lock.json', 'utf8'));
assert.equal(mongoose.version, lock.packages['node_modules/mongoose'].version,
  'the Mongoose runtime must match the application lockfile');
assert.match(lock.packages['node_modules/@samsar/db']?.resolved ?? '', /^file:vendor\/samsar-db-.*\.tgz$/,
  'the service image must include the locked shared schema release');
const { getModel } = await import('@samsar/db');
const isolated = mongoose.createConnection();

const isMailer = service === 'mail-processor';
const schemaDir = isMailer ? './schema' : './src/schema';

async function loadModel(name, collection, exportName = 'default') {
  const exported = await import(`${schemaDir}/${name}.js`);
  const model = exported[exportName];
  assert.ok(model, `${name} must preserve the ${exportName} export`);
  assert.equal(model.modelName, name);
  assert.equal(model.collection.name, collection);
  assert.equal(model.db, mongoose.connection, `${name} must use the service connection`);
  assert.equal(mongoose.model(name), model);
  const shared = getModel(isolated, name, { service });
  assert.deepEqual(Object.keys(model.schema.paths).sort(), Object.keys(shared.schema.paths).sort(),
    `${name} must expose the shared field set through the service entry point`);
  return model;
}

const user = await loadModel('User', 'users', service === 'generator' ? 'User' : 'default');
const id = new mongoose.Types.ObjectId();
assert.equal(user.hydrate({ _id: id }).id, id.toHexString());

if (isMailer) {
  const notification = await loadModel('NotificationMailer', 'notificationmailers');
  assert.equal(new notification({ status: 'PENDING' }).status, 'PENDING');
} else {
  const session = await loadModel('VideoSession', 'videosessions');
  assert.equal(session.schema.path('userId').instance, 'String');
  assert.ok(session.schema.path('layers').schema, 'layers must contain embedded documents');
  const restored = session.hydrate({ _id: id, userId: id.toHexString(), layers: [{ _id: id }] });
  assert.equal(restored.userId, id.toHexString());
  assert.equal(restored.layers[0]._id.toHexString(), id.toHexString());
}

if (service === 'processor') {
  await loadModel('Session', 'sessions');
  await loadModel('GlobalSession', 'globalsessions');
  const ownership = await import('./src/models/PrivateAssetOwnership.js');
  assert.equal(typeof ownership.canAccessPrivateAsset, 'function');
  if (edition === 'production') {
    // The overlay installs this file for both the native and fallback paths.
    // Its entry point creates real DB records, so check its imports without running it.
    const overlay = new URL('./src/enterprise/ProductionAssetAccess.smoke.js', import.meta.url);
    const contents = await readFile(overlay, 'utf8');
    const imports = [...contents.matchAll(/^import\s+[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm)];
    assert.ok(imports.length, 'expected the installed smoke entry point to import application modules');
    for (const [, specifier] of imports) {
      await import(specifier.startsWith('.') ? new URL(specifier, overlay) : specifier);
    }
  }
}

assert.equal(mongoose.connection.readyState, 0, 'loading models must leave Mongo disconnected');
if (service === 'processor' || service === 'assistant-query-processor') {
  const Workspace = await loadModel('AssistantWorkspace', 'assistant_workspaces');
  for (const workspace of ['audio', 'create']) {
    const document = new Workspace({ userId: id.toHexString(), workspace });
    const error = document.validateSync();
    assert.ok(!error, `${edition}/${service} must accept AssistantWorkspace workspace='${workspace}': ${error?.message}`);
  }
}
console.log(`Verified @samsar/db imports and BSON for ${edition}/${service} using Node ${process.version}, Mongoose ${mongoose.version}`);
