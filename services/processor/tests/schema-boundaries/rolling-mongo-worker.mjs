import assert from 'node:assert/strict';
import { serviceModel } from './harness.mjs';

const [service, name, action, id] = process.argv.slice(2);
const uri = new URL(process.env.MONGO_URL);
assert.equal(uri.hostname, '127.0.0.1');
assert.match(uri.pathname, /^\/schema_[a-f0-9]{32}$/);
const Model = await serviceModel(service, 'src/schema/' + name + '.js');
const workspace = name === 'AssistantWorkspace';
await Model.db.openUri(uri.href, { serverSelectionTimeoutMS: 5000 });
try {
  if (action === 'write') {
    const fields = workspace
      ? { workspace: 'audio', sessionMessages: [{ role: 'user', text: 'Hello' }] }
      : { layers: [{ prompt: 'original' }], videoBillingPolicy: 'adapter', videoBillingDebits: { clip: 12 } };
    const record = await Model.create({ _id: id, userId: 'rolling-owner', ...fields });
    await Model.collection.updateOne({ _id: record._id }, { $set: { olderWorkerMetadata: { revision: 3 } } });
  } else if (action === 'edit') {
    const doc = await Model.findById(id).orFail();
    if (workspace) {
      assert.equal(doc.sessionMessages[0].text, 'Hello');
      doc.sessionMessages.push({ role: 'assistant', text: 'Received' });
    } else {
      assert.equal(doc.layers[0].prompt, 'original');
      doc.layers[0].prompt = 'edited';
    }
    await doc.save();
  } else {
    assert.equal(action, 'read');
    const doc = await Model.findById(id).lean().orFail();
    assert.equal(doc.userId, 'rolling-owner');
    assert.deepEqual(doc.olderWorkerMetadata, { revision: 3 });
    if (workspace) {
      assert.deepEqual(doc.sessionMessages.map(message => message.text), ['Hello', 'Received']);
    } else {
      assert.equal(doc.layers[0].prompt, 'edited');
      assert.deepEqual(doc.videoBillingDebits, { clip: 12 });
      assert.equal(doc.videoBillingPolicy, 'adapter');
      assert.equal(Object.hasOwn(doc, 'videoRemainingCredits'), false);
    }
  }
} finally {
  await Model.db.close();
}
