import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const processorRoot = fileURLToPath(new URL('../../', import.meta.url));
const parent = resolve(processorRoot, '..');
export const workspaceRoot = process.env.SAMSAR_SCHEMA_WORKSPACE ||
  (existsSync(join(parent, 'samsar_processor')) ? parent : dirname(parent));

export function serviceDirectory(service, root = workspaceRoot) {
  const shortName = service.replace(/^samsar_/, '').replaceAll('_', '-');
  const source = join(root, 'samsar_' + shortName.replaceAll('-', '_'));
  if (existsSync(join(source, 'package.json'))) return source;
  const snapshot = join(root, 'services', shortName);
  if (existsSync(join(snapshot, 'package.json'))) return snapshot;
  throw new Error('Missing service ' + shortName + ' under ' + root +
    '. Point SAMSAR_SCHEMA_WORKSPACE at the source workspace or a deployment checkout.');
}

export function serviceImport(service, relativePath) {
  return import(pathToFileURL(join(serviceDirectory(service), relativePath)).href);
}

export async function serviceModel(service, relativePath) {
  const module = await serviceImport(service, relativePath);
  return module.default;
}

function mongooseFor(service) {
  const require = createRequire(join(serviceDirectory(service), 'package.json'));
  return require('mongoose');
}

async function availablePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
  return port;
}

// The fixture owns this daemon and its temporary data directory. Never use an
// application URI, existing database, or running development stack for these tests.
export async function withDatabase(t, services, run) {
  const port = await availablePort().catch(error => {
    throw new Error('Disposable MongoDB requires a loopback listener (' + error.code + ').', { cause: error });
  });
  const directory = await mkdtemp(join(tmpdir(), 'samsar-schema-'));
  const database = 'schema_' + randomUUID().replaceAll('-', '');
  const uri = 'mongodb://127.0.0.1:' + port + '/' + database + '?directConnection=true';
  const args = ['--bind_ip', '127.0.0.1', '--port', String(port), '--dbpath', directory,
    '--wiredTigerCacheSizeGB', '0.25'];
  if (process.platform !== 'win32') args.push('--nounixsocket');
  const child = spawn(process.env.SAMSAR_TEST_MONGOD || 'mongod', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let spawnError;
  const capture = chunk => { output = (output + chunk.toString()).slice(-2000); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('error', error => { spawnError = error; });
  const stopped = new Promise(done => child.once('close', done));
  const mongooseByService = {};
  const connected = new Set();
  const originalUri = process.env.MONGO_URL;
  try {
    const first = mongooseFor(services[0]);
    const probe = new first.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
    try {
      await Promise.race([
        probe.db().command({ ping: 1 }),
        stopped.then(code => { throw new Error('Test mongod exited before becoming ready: ' +
          (spawnError?.message || ('exit ' + code + ' ' + output))); }),
      ]);
      // The captured port can be reused between reservation and startup. Only
      // attach service connections after identifying the daemon we launched.
      const { pid } = await probe.db('admin').command({ serverStatus: 1 });
      if (Number(pid) !== child.pid) throw new Error('Unexpected mongod on the disposable test port.');
    } finally {
      await probe.close();
    }
    process.env.MONGO_URL = uri;
    for (const service of services) {
      const mongoose = mongooseFor(service);
      if (connected.has(mongoose)) {
        throw new Error('Install dependencies independently in each source service to isolate Mongoose model registries.');
      }
      if (mongoose.connection.readyState !== 0) throw new Error('Expected a fresh service connection: ' + service);
      connected.add(mongoose);
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
      mongooseByService[service] = mongoose;
    }
    return await run({ db: first.connection.db, mongooseByService, uri });
  } finally {
    if (originalUri === undefined) delete process.env.MONGO_URL;
    else process.env.MONGO_URL = originalUri;
    try {
      await Promise.all([...connected].map(mongoose => mongoose.disconnect()));
    } finally {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await stopped;
      await rm(directory, { recursive: true, force: true });
    }
  }
}
