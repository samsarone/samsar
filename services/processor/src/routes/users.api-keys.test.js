import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { hashAPIKey } from '../utils/ApiKeyUtils.js';

test('Settings issues one downloadable secret and returns only masked metadata afterwards', {
  skip: spawnSync('mongod', ['--version'], { stdio: 'ignore' }).status !== 0 && 'requires mongod',
}, async t => {
  const dbPath = await mkdtemp(join(tmpdir(), 'settings-keys-'));
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const mongo = spawn('mongod', ['--dbpath', dbPath, '--bind_ip', '127.0.0.1', '--port', String(port), '--nounixsocket'], { stdio: 'ignore' });
  const stopped = once(mongo, 'exit');
  t.after(async () => { await mongoose.disconnect(); mongo.kill(); await stopped; await rm(dbPath, { recursive: true, force: true }); });
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: '/dev/null', SAMSAR_PROCESSOR_ENV_FILE: '/dev/null', DATABASE_PROVIDER: 'mongo',
    MONGO_URL: 'mongodb://127.0.0.1:' + port + '/api-key-test', TOKEN_SECRET: 'settings-test-session-secret-for-local-fixtures',
    OPENAI_API_KEY: 'fixture-only', STRIPE_SECRET_KEY: 'fixture-only',
  });
  const { default: router } = await import('./users.js');
  const { default: User } = await import('../schema/User.js');
  const { getAPIKeyAuthContextFromAPIKey: authenticate } = await import('../models/User.js');
  await mongoose.connect(process.env.MONGO_URL, { serverSelectionTimeoutMS: 10000 });
  const id = new mongoose.Types.ObjectId();
  const legacy = 'legacy-test-secret-a123';
  await User.collection.insertOne({ _id: id, userApiKeys: [{ apiKey: legacy }] });
  const app = express();
  app.use(express.json());
  app.use('/users', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const token = jwt.sign({ _id: id.toString() }, process.env.TOKEN_SECRET);
  const call = async (method, path = '', data, bearer = token) => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/users/api_keys' + path, {
      method, headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.match(res.headers.get('cache-control'), /no-store/);
    assert.equal(res.status, 200);
    return res.json();
  };
  const { apiKey: metadata, secret } = await call('POST', '', { usageLimitPeriod: 'total', usageLimit: 12 });
  assert.match(secret, /^sk_live_[a-f0-9]{40}$/);
  assert.equal(metadata.maskedKey, 'sk_live_••••••••' + secret.slice(-4));
  const stored = () => User.collection.findOne({ _id: id });
  assert.equal((await stored()).userApiKeys.at(-1).apiKeyHash, hashAPIKey(secret));
  assert.ok(!JSON.stringify(await stored()).includes(secret));
  assert.equal((await authenticate(secret)).apiKeyId, metadata._id);

  const { apiKeys } = await call('GET');
  const previous = apiKeys.find(key => key.maskedKey === '••••••••a123');
  assert.ok(previous._id);
  assert.equal((await authenticate(legacy)).apiKeyId, previous._id);
  assert.ok(!JSON.stringify(await stored()).includes(legacy));
  const updated = await call('PUT', '/' + metadata._id, { usageLimitPeriod: 'monthly', usageLimit: 5 });
  const patched = await call('PATCH', '/' + metadata._id + '/limit', { usageLimitPeriod: 'total', usageLimit: 9 });
  for (const row of [metadata, ...apiKeys, updated.apiKey, patched.apiKey]) {
    assert.deepEqual(Object.keys(row).filter(key => !['_id','maskedKey','createdAt','updatedAt','expiresAt','usageLimit','usageLimitPeriod','usage'].includes(key)), []);
    assert.equal(row.maskedKey.includes('••••'), true);
    for (const value of [secret, legacy, hashAPIKey(secret), hashAPIKey(legacy)]) assert.ok(!JSON.stringify(row).includes(value));
  }
  assert.equal((await authenticate(secret)).apiKeyUsageLimit, 9);
  assert.equal(await authenticate(metadata.maskedKey), null);
  assert.equal(await authenticate(hashAPIKey(secret)), null);
  assert.equal((await User.findById(id).lean()).userApiKeys, undefined);
  const otherToken = jwt.sign({ _id: new mongoose.Types.ObjectId().toString() }, process.env.TOKEN_SECRET);
  assert.deepEqual((await call('GET', '', undefined, otherToken)).apiKeys, []);
  await call('DELETE', '/' + metadata._id);
  assert.equal(await authenticate(secret), null);
  await call('DELETE');
  assert.equal(await authenticate(legacy), null);
  const expired = 'expired-test-secret';
  await User.collection.updateOne({ _id: id }, { $push: { userApiKeys: { apiKey: expired, expiresAt: new Date(0) } } });
  await assert.rejects(authenticate(expired), { code: 'API_KEY_EXPIRED' });
  assert.ok(!JSON.stringify(await stored()).includes(expired));
  const dormant = 'never-used-test-secret';
  await User.collection.updateOne({ _id: id }, { $push: { userApiKeys: { apiKey: dormant } } });
  const script = fileURLToPath(new URL('../../scripts/migrate-user-api-keys.mjs', import.meta.url));
  for (const count of [1, 0]) {
    const output = execFileSync(process.execPath, [script], { encoding: 'utf8' });
    assert.match(output, new RegExp('Processed accounts with legacy API keys: ' + count + '\\b'));
    assert.ok(!output.includes(dormant));
  }
  assert.ok(!JSON.stringify(await stored()).includes(dormant));
  assert.ok(await authenticate(dormant));


});
