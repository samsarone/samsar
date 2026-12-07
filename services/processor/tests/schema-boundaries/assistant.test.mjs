import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceImport, serviceModel } from './harness.mjs';

const processor = 'samsar_processor';
const worker = 'samsar_assistant_query_processor';
const workspaceSchema = 'src/schema/AssistantWorkspace.js';
const queueSchema = 'src/schema/AssistantQueryGeneration.js';

test('both assistant services expose the workspace and queue at their existing model imports', async () => {
  for (const service of [processor, worker]) {
    for (const [path, name, collection] of [
      [workspaceSchema, 'AssistantWorkspace', 'assistant_workspaces'],
      [queueSchema, 'AssistantQueryGeneration', 'assistantquerygenerations'],
    ]) {
      const { default: Model } = await serviceImport(service, path);
      assert.equal(Model.modelName, name);
      assert.equal(Model.collection.name, collection);
      assert.equal(Model.db.models[name], Model);
      assert.equal(await serviceModel(service, path), Model);
    }
  }
});

test('assistant services can hydrate legacy workspaces and track each other’s message and stream updates', async () => {
  const ProcessorWorkspace = await serviceModel(processor, workspaceSchema);
  const WorkerWorkspace = await serviceModel(worker, workspaceSchema);
  const { buildAssistantMessages } = await serviceImport(worker, 'src/AssistantMessageBuilder.js');
  const { BSON } = ProcessorWorkspace.base.mongo;
  const id = new ProcessorWorkspace.base.Types.ObjectId();
  const oldDoc = { _id: id, userId: 'owner', workspace: 'audio' };
  const queuedAt = new Date('2026-01-01T12:00:00Z');
  const content = [{ type: 'input_text', text: 'Suggest a score.' }];
  const message = { id: 'q1', role: 'user', timestamp: queuedAt, content };

  for (const Model of [ProcessorWorkspace, WorkerWorkspace]) {
    const legacy = Model.hydrate(oldDoc);
    assert.deepEqual(legacy.toObject().sessionMessages, []);
    assert.equal(legacy.assistantSessionVersion, 0);
    assert.equal(legacy.sessionMessageGenerationPending, false);
    assert.equal(legacy.sessionMessageGenerationError, null);
    assert.equal(legacy.assistantStream, null);
    assert.equal(new Model({ userId: 'owner', workspace: 'create' }).validateSync(), undefined);
    assert.ok(new Model({ userId: 'owner', workspace: 'video' }).validateSync()?.errors.workspace);
  }

  const outgoing = ProcessorWorkspace.hydrate(oldDoc);
  outgoing.sessionMessages.push(message);
  outgoing.assistantSessionVersion = 2;
  outgoing.sessionMessageGenerationPending = true;
  outgoing.assistantStream = { queryId: message.id, sessionVersion: 2, status: 'queued', sequence: 0, text: '' };
  const received = WorkerWorkspace.hydrate(BSON.deserialize(BSON.serialize(outgoing.toObject())));
  assert.equal(received.sessionMessageGenerationPending, true);
  assert.equal(received.assistantSessionVersion, 2);
  assert.deepEqual(received.assistantStream, outgoing.assistantStream);
  assert.deepEqual(received.toObject().sessionMessages, [message]);
  const prompt = buildAssistantMessages({ request: { queryId: message.id }, user: {}, session: received });
  assert.deepEqual(prompt.at(-1), { role: 'user', content });

  const reply = { role: 'assistant', id: message.id, content: [{ type: 'output_text', text: 'Try strings.' }] };
  received.sessionMessages.push(reply);
  received.sessionMessageGenerationPending = false;
  received.assistantStream = { queryId: message.id, status: 'completed', text: '' };
  for (const path of ['sessionMessages', 'sessionMessageGenerationPending', 'assistantStream']) {
    assert.ok(received.isModified(path), path);
  }
  const returned = ProcessorWorkspace.hydrate(BSON.deserialize(BSON.serialize(received.toObject())));
  assert.equal(String(returned._id), String(id));
  assert.deepEqual(returned.toObject().sessionMessages, [message, reply]);
  assert.equal(returned.assistantSessionVersion, 2);
  assert.equal(returned.sessionMessageGenerationPending, false);
  assert.equal(returned.assistantStream.status, 'completed');
});
