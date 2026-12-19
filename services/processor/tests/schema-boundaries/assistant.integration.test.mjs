import { creditWrite } from '@samsar/db';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { serviceDirectory, serviceImport, serviceModel, withDatabase } from './harness.mjs';

const processor = 'samsar_processor';
const worker = 'samsar_assistant_query_processor';

// Boot the real listener in a clean process as it would run after a restart.
// The pending receipt contains its saved provider response before startup.
async function settleSavedReply(uri, isSettled) {
  const directory = serviceDirectory(worker);
  const child = spawn(process.execPath, [join(directory, 'index.js')], {
    cwd: directory,
    env: {
      MONGO_URL: uri,
      DOTENV_CONFIG_PATH: '/dev/null',
      SAMSAR_DEPLOYMENT_EDITION: 'standalone',
      SAMSAR_EXTERNAL_INFERENCE_ENABLED: 'false',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-2500); });
  const closed = once(child, 'close');
  try {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      assert.equal(child.exitCode, null, diagnostics);
      assert.equal(child.signalCode, null, diagnostics);
      if (await isSettled()) return;
      await delay(100);
    }
    assert.fail(`Listener did not finish the queued request. ${diagnostics}`);
  } finally {
    child.kill();
    await closed;
  }
}

test('processor submission survives worker restart, settles exactly one workspace reply, and clears by version', async t => {
  await withDatabase(t, [processor, worker], async ({ uri, db }) => {
    const { openAssistantWorkspace, assertAssistantWorkspaceAccess } = await serviceImport(processor, 'src/models/AssistantWorkspace.js');
    const { createAssistantQueryRequest, getAssistantStreamSnapshot, resetAssistantSessionMessages } = await serviceImport(processor, 'src/models/Assistant.js');
    const { assistantRequestIdentity } = await serviceImport(worker, 'src/AssistantRequestBilling.js');
    const User = await serviceModel(processor, 'src/schema/User.js');
    const Queue = await serviceModel(worker, 'src/schema/AssistantQueryGeneration.js');
    const Receipt = await serviceModel(processor, 'src/schema/AssistantBillingRequest.js');
    const Workspace = await serviceModel(worker, 'src/schema/AssistantWorkspace.js');
    const user = await User.create({ autoRechargeEnabled: false });
    await User.updateOne({ _id: user._id }, { $inc: { generationCredits: 100 } }, creditWrite(100));
    const userId = String(user._id);
    const { id } = await openAssistantWorkspace(userId, { workspace: 'audio' });
    const address = { id, workspace: 'audio' };
    const other = await openAssistantWorkspace(userId, { workspace: 'create' });
    assert.notEqual(other.id, id);
    await assert.rejects(assertAssistantWorkspaceAccess(userId, { id, workspace: 'create' }), { status: 404 });
    await assert.rejects(assertAssistantWorkspaceAccess('different-owner', address), { status: 404 });

    const payload = { ...address, query: 'Suggest a score.', clientRequestId: 'first-turn', stream: true, assistantSessionVersion: 0 };
    const submitted = await createAssistantQueryRequest(userId, payload);
    const queryId = submitted.queryId;
    const queued = await Queue.findById(submitted._id).lean();
    assert.equal(queued.sessionId, id);
    assert.equal(queued.queryId, queryId);
    assert.equal(queued.sessionStore, 'workspace');
    assert.equal(queued.assistantSessionVersion, 0);
    assert.equal(queued.stream, true);
    const pending = await Workspace.findById(id).lean();
    assert.deepEqual(pending.sessionMessages.map(m => [m.role, m.id, m.content]), [['user', queryId, payload.query]]);
    assert.equal(pending.sessionMessageGenerationPending, true);
    assert.equal(pending.assistantStream.status, 'queued');

    const identity = assistantRequestIdentity(userId, 'queued_assistant', {}, String(submitted._id));
    const content = [{ type: 'output_text', text: 'Try a string quartet.' }];
    await Receipt.create({
      _id: identity.id, fingerprint: identity.fingerprint, userId, scope: 'queued_assistant',
      context: { sessionId: id, queryId, sessionStore: 'workspace' },
      status: 'BILLING_PENDING', dispatchStarted: true,
      providerResponse: { id: 'saved-response', model: queued.inferenceModel, assistantOutputContent: content },
    });
    await settleSavedReply(uri, async () => {
      const receipt = await Receipt.exists({ _id: identity.id, status: 'COMPLETED' });
      const job = await Queue.exists({ _id: submitted._id });
      return Boolean(receipt && !job);
    });

    const completed = await getAssistantStreamSnapshot(userId, address);
    assert.equal(completed.sessionMessageGenerationPending, false);
    assert.equal(completed.sessionMessageGenerationError, null);
    assert.equal(completed.assistantSessionVersion, 0);
    assert.equal(completed.assistantStream.queryId, queryId);
    assert.equal(completed.assistantStream.status, 'completed');
    assert.deepEqual(completed.sessionMessages.map(m => [m.role, m.id, m.content]), [
      ['user', queryId, payload.query], ['assistant', queryId, content],
    ]);
    assert.equal(completed.sessionMessages[1].openaiResponseId, 'saved-response');
    assert.equal((await createAssistantQueryRequest(userId, payload)).status, 'COMPLETED');
    assert.equal(await Queue.countDocuments({ sessionId: id }), 0);
    assert.deepEqual((await Workspace.findById(other.id).lean()).sessionMessages, []);

    await resetAssistantSessionMessages(userId, address);
    const cleared = await Workspace.findById(id).lean();
    assert.equal(cleared.assistantSessionVersion, 1);
    assert.equal(cleared.assistantStream, null);
    assert.equal(cleared.sessionMessageGenerationPending, false);
    assert.deepEqual(cleared.sessionMessages, []);
    assert.equal((await db.collection('assistant_workspaces').findOne({ _id: cleared._id })).assistantSessionVersion, 1);
    await assert.rejects(createAssistantQueryRequest(userId, payload), { status: 409 });
  });
});
