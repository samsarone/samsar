// Each invocation loads one service from one checkout in its own Node process.
// BSON carries real stored types across the process boundary.
import assert from 'node:assert/strict';
import { serviceModel } from './harness.mjs';

const [service, name, input] = process.argv.slice(2);
const Model = await serviceModel(service, 'src/schema/' + name + '.js');
const { BSON } = Model.base.mongo;
const id = new Model.base.Types.ObjectId('650000000000000000000001');
const layerId = new Model.base.Types.ObjectId('650000000000000000000002');
const when = new Date('2025-03-01T12:00:00.000Z');
const previous = input && BSON.deserialize(Buffer.from(input, 'base64'));
let doc;
if (name === 'AssistantWorkspace') {
  doc = Model.hydrate(previous || { _id: id, userId: 'rolling-owner', workspace: 'audio' });
  assert.equal(Model.collection.name, 'assistant_workspaces');
  assert.equal(doc.userId, 'rolling-owner');
  assert.equal(doc.workspace, 'audio');
  if (previous) {
    assert.equal(doc.sessionMessages.length, 1);
    assert.equal(doc.sessionMessages[0].text, 'Keep this reply');
    assert.deepEqual(doc.sessionMessages[0].at, when);
    assert.equal(doc.assistantSessionVersion, 1);
  } else {
    doc.sessionMessages.push({ role: 'assistant', text: 'Keep this reply', at: when });
    doc.assistantSessionVersion = 1;
    assert.equal(doc.getChanges().$set.assistantSessionVersion, 1);
  }
} else if (name === 'VideoSession') {
  doc = Model.hydrate(previous || {
    _id: id, userId: 'rolling-owner', layers: [{ _id: layerId, prompt: 'Original prompt' }],
    videoBillingPolicy: 'adapter', videoBillingDebits: { render: { credits: 12 } },
  });
  assert.equal(Model.collection.name, 'videosessions');
  assert.equal(doc.layers[0]._id.toHexString(), layerId.toHexString());
  assert.equal(doc.videoBillingPolicy, 'adapter');
  assert.deepEqual(doc.videoBillingDebits, { render: { credits: 12 } });
  assert.equal(doc.layers[0].prompt, previous ? 'Retimed scene' : 'Original prompt');
  doc.layers[0].prompt = previous ? 'Resume editing' : 'Retimed scene';
  const delta = doc.getChanges();
  assert.equal(delta.$set['layers.0.prompt'], doc.layers[0].prompt);
  for (const changes of Object.values(delta)) {
    assert.ok(!Object.keys(changes).some(key => key.startsWith('videoBilling')));
  }
} else {
  throw new Error('Unsupported compatibility fixture: ' + name);
}
await doc.validate();
assert.equal(doc._id.toHexString(), id.toHexString());
process.stdout.write(BSON.serialize(doc.toObject()).toString('base64'));
