import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { getModel, getSchema } from '@samsar/db';

test('a strict TypeScript consumer sees BSON field types, nested fields and valid collection names', async () => {
  const require = createRequire(import.meta.url);
  const compiler = require.resolve('typescript/bin/tsc');
  const consumer = fileURLToPath(new URL('./consumer.types.mts', import.meta.url));
  try {
    await promisify(execFile)(process.execPath, [compiler, '--noEmit', '--strict',
      '--module', 'NodeNext', '--target', 'ES2022', '--types', 'node', consumer], { cwd: dirname(consumer) });
  } catch (error) {
    assert.fail(error.stdout || error.message);
  }
});

test('models register lazily on each supplied connection and preserve physical collection names', () => {
  const primary = mongoose.createConnection();
  const gallery = mongoose.createConnection();
  const questions = getModel(primary, 'AssistantWorkspace');
  assert.equal(questions.modelName, 'AssistantWorkspace');
  assert.equal(questions.collection.name, 'assistant_workspaces');
  assert.equal(getModel(primary, 'AssistantWorkspace'), questions);
  assert.deepEqual(primary.modelNames(), ['AssistantWorkspace']);
  assert.deepEqual(gallery.modelNames(), []);

  const otherQuestions = getModel(gallery, 'AssistantWorkspace');
  assert.notEqual(otherQuestions, questions);
  assert.equal(otherQuestions.db, gallery);
  const publications = getSchema(gallery, 'GalleryPublication');
  assert.equal(publications.options.collection, 'gallery_publications');
  assert.ok(publications.indexes().some(([keys, options]) => keys.publicationId === 1 && options.unique));
  assert.deepEqual(primary.modelNames(), ['AssistantWorkspace']);
  assert.equal(primary.readyState, 0);
  assert.equal(gallery.readyState, 0);
});

test('factories and embedded definitions use the Mongoose peer of the consuming service', async t => {
  const require = createRequire(import.meta.url);
  const installed = dirname(require.resolve('mongoose/package.json'));
  const directory = await mkdtemp(join(tmpdir(), 'samsar-db-peer-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  // Resolve a second physical copy as happens with separate service installs.
  // The drivers can share their normal locked dependencies.
  const peerPackage = join(directory, 'peer');
  await cp(installed, peerPackage, { recursive: true, filter: path =>
    path !== join(installed, 'node_modules') && path !== join(installed, 'dist') });
  if (existsSync(join(installed, 'node_modules'))) {
    await symlink(join(installed, 'node_modules'), join(peerPackage, 'node_modules'), 'junction');
  }
  await symlink(dirname(installed), join(directory, 'node_modules'), 'junction');
  const peer = require(peerPackage);
  const connection = peer.createConnection();
  assert.notEqual(peer.Schema, mongoose.Schema);
  const itemSchema = getSchema(connection, 'ActiveSessionItem');
  assert.ok(itemSchema instanceof peer.Schema);
  assert.deepEqual(connection.modelNames(), []);
  const owner = connection.model('EmbeddedFixture', new peer.Schema({ items: [itemSchema] }));
  const item = new owner({ items: [{ type: 'text', id: 'layer-text', legacyStyle: { color: 'amber' } }] }).items[0];
  assert.ok(item._id instanceof peer.Types.ObjectId);
  assert.deepEqual(item.toObject().legacyStyle, { color: 'amber' });
  const queued = getModel(connection, 'ImageGeneration');
  assert.equal(queued.db, connection);
  assert.ok(queued.schema instanceof peer.Schema);
  // The first supported Mongoose 8 releases expose the array caster directly.
  delete peer.SchemaType.prototype.getEmbeddedSchemaType;
  const Session = getModel(connection, 'VideoSession', { service: 'processor' });
  const legacy = Session.hydrate({ branchRenderPaths: ['old-format'] });
  assert.deepEqual(legacy.toObject().branchRenderPaths, ['old-format']);
});

test('queue factories preserve writer defaults, TTL policy, and fields owned by another service', () => {
  const from = (service, name) => getModel(mongoose.createConnection(), name, { service });
  for (const service of ['processor', 'audio-generator', 'express-video-listener']) {
    const Audio = from(service, 'AudioGeneration');
    assert.equal(Audio.hydrate({}).pipelineType, undefined);
    assert.equal(Audio.hydrate({}).requestDuration, undefined);
    assert.equal(Audio.hydrate({ requestDuration: '60', duration: 59.8715 }).requestDuration, 60);
    assert.equal(Audio.hydrate({ pipelineType: 'T2MV' }).pipelineType, 'T2MV');
    assert.ok(new Audio({ pipelineType: 'unknown' }).validateSync()?.errors.pipelineType);
  }
  for (const service of ['processor', 'generator', 'express-video-listener']) {
    const Image = from(service, 'ImageGeneration');
    const id = new mongoose.Types.ObjectId();
    assert.equal(Image.hydrate({}).pipelineType, undefined);
    const scene = new Image({ pipelineType: 'T2MV', musicVideoSessionId: String(id), sceneIndex: 0 });
    assert.equal(scene.musicVideoSessionId.equals(id), true);
    assert.equal(scene.validateSync(), undefined);
    assert.ok(new Image({ pipelineType: 'unknown', sceneIndex: -1 }).validateSync()?.errors.sceneIndex);
  }
  const processorImage = from('processor', 'ImageGeneration');
  const expressImage = from('express-video-listener', 'ImageGeneration');
  assert.ok(new processorImage().expireAt instanceof Date);
  assert.equal(new processorImage().rowLocked, undefined);
  assert.equal(new expressImage().expireAt, undefined);
  assert.equal(new expressImage().rowLocked, false);
  for (const name of ['ImageGeneration', 'ImageBatchGeneration', 'AudioGeneration']) {
    const isTtl = ([keys, options]) => keys.expireAt === 1 && options.expireAfterSeconds === 3600;
    assert.ok(from('processor', name).schema.indexes().some(isTtl), name);
    assert.equal(from('express-video-listener', name).schema.indexes().some(isTtl), false, name);
  }
  const uniqueKeyIndex = ([keys, options]) => keys.uniqueKey === 1 && options.sparse && options.unique;
  assert.ok(from('processor', 'ExternalUser').schema.indexes().some(uniqueKeyIndex));
  assert.equal(from('express-video-listener', 'ExternalUser').schema.indexes().some(uniqueKeyIndex), false);
  const pending = processorImage.hydrate({ imageSubmissionAttempt: { token: 'queue-lease', attempt: 2 } });
  pending.imageSubmissionAttempt = { token: 'retry', attempt: 3 };
  assert.ok(pending.isModified('imageSubmissionAttempt'));
  assert.deepEqual(pending.toObject().imageSubmissionAttempt, { token: 'retry', attempt: 3 });
  for (const [service, tone] of [
    ['processor', 'cinematic'], ['ai-video-layer-generator', 'grounded'], ['express-video-listener', undefined],
  ]) {
    const VideoJob = from(service, 'AIVideoLayerGeneration');
    assert.equal(new VideoJob().videoTone, tone, service);
  }
});

test('video sessions preserve frame rates when another service validates its update', async () => {
  const sessionFor = service => getModel(mongoose.createConnection(), 'VideoSession', { service });
  const Writer = sessionFor('processor');
  assert.equal(new Writer().framesPerSecond, 24);
  assert.ok(new Writer({ framesPerSecond: 25 }).validateSync()?.errors.framesPerSecond);
  for (const service of ['assistant-query-processor', 'audio-generator', 'generator', 'task-processor']) {
    const Reader = sessionFor(service);
    const session = Reader.hydrate({ framesPerSecond: 25 });
    session.frameGenerationPending = true;
    await session.validate();
    assert.equal(session.framesPerSecond, 25, service);
  }
});

test('legacy BSON and callback-driven defaults survive model creation and hydration', () => {
  const connection = mongoose.createConnection();
  let inferenceModel = 'first-model';
  const AssistantQuery = getModel(connection, 'AssistantQueryGeneration', {
    service: 'assistant-query-processor', getDefaultUserInferenceModel: () => inferenceModel,
  });
  assert.equal(new AssistantQuery().inferenceModel, 'first-model');
  inferenceModel = 'new-default';
  assert.equal(new AssistantQuery().inferenceModel, 'new-default');
  assert.equal(AssistantQuery.hydrate({ inferenceModel: 'previous-model' }).inferenceModel, 'previous-model');

  const GlobalSession = getModel(connection, 'GlobalSession', { service: 'generator' });
  assert.equal(new GlobalSession({ sessionId: 'audio-project', sessionType: 'audio' }).validateSync(), undefined);
  assert.ok(new GlobalSession({ sessionId: 'bad', sessionType: 'missing-type' }).validateSync()?.errors.sessionType);
  const Request = getModel(connection, 'ExternalUserRequest', { service: 'express-video-listener' });
  const externalUserId = new mongoose.Types.ObjectId();
  const legacy = { externalRequestId: 'order-07', externalUserId, metadata: { source: 'v1' }, receiptToken: 'keep-me' };
  const raw = mongoose.mongo.BSON.deserialize(mongoose.mongo.BSON.serialize(legacy));
  const restored = Request.hydrate(raw).toObject();
  assert.ok(restored.externalUserId.equals(externalUserId));
  assert.equal(restored.externalRequestId, 'order-07');
  assert.deepEqual(restored.metadata, legacy.metadata);
  assert.equal(restored.receiptToken, 'keep-me');
});
