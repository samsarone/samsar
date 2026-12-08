import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('./AssistantWorkspace.js', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?;[^\n]*$/gm, '').replace(/export /g, '');
function harness() {
  const rows = new Map();
  const context = vm.createContext({ createHash, getDBConnectionString: async () => {},
    AssistantWorkspace: {
      updateOne: async (filter, update) => { if (!rows.has(filter._id)) rows.set(filter._id, { _id: filter._id, ...update.$setOnInsert }); },
      findOne: async filter => { const row = rows.get(filter._id); return row?.userId === filter.userId && row?.workspace === filter.workspace ? row : null; },
    },
  });
  vm.runInContext(source, context);
  return { rows, context };
}
test('audio conversations are owner-scoped and concurrent opens reuse one record', async () => {
  const { rows, context } = harness();
  const [first, second] = await Promise.all([context.openAssistantWorkspace('owner', { workspace: 'audio' }), context.openAssistantWorkspace('owner', { workspace: 'audio' })]);
  assert.equal(first.id, second.id); assert.equal(rows.size, 1);
  await assert.rejects(context.assertAssistantWorkspaceAccess('other', { id: first.id, workspace: 'audio' }), { status: 404 });
  const other = await context.openAssistantWorkspace('other', { workspace: 'audio' });
  assert.notEqual(first.id, other.id);
});
test('Create conversations reopen for the same account and stay separate from its audio history', async () => {
  const { rows, context } = harness();
  const open = (user, workspace) => context.openAssistantWorkspace(user, { workspace });
  const [audio, create, sameCreate, other] = await Promise.all([
    open('owner', 'audio'), open('owner', 'create'), open('owner', 'create'), open('other', 'create'),
  ]);
  assert.equal(audio.id, createHash('sha256').update('assistant-workspace:audio:owner').digest('hex').slice(0, 24));
  assert.equal(create.id, sameCreate.id);
  assert.equal(new Set([audio.id, create.id, other.id]).size, 3);
  assert.equal(rows.size, 3);
  await assert.rejects(context.assertAssistantWorkspaceAccess('owner', { id: audio.id, workspace: 'create' }), { status: 404 });
  await assert.rejects(context.assertAssistantWorkspaceAccess('other', { id: create.id, workspace: 'create' }), { status: 404 });
  await assert.rejects(open('', 'create'), { status: 400 });
});
test('workspace API rejects arbitrary stores and IDs before touching conversation data', async () => {
  const { rows, context } = harness();
  await assert.rejects(context.openAssistantWorkspace('owner', { workspace: 'video' }), { status: 400 });
  await assert.rejects(context.assertAssistantWorkspaceAccess('owner', { id: '../secret', workspace: 'audio' }), { status: 400 });
  assert.equal(rows.size, 0);
});

test('Create drafts reopen their own conversation and never inherit another draft or the legacy workspace', async () => {
  const { context } = harness();
  const draftId = '1234567890abcdef12345678';
  const open = (owner, key) => context.openAssistantWorkspace(owner, { workspace: 'create', draftId: key });
  const first = await open('owner', draftId);
  assert.equal(first.draftId, draftId);
  const access = id => context.assertAssistantWorkspaceAccess('owner', { id, workspace: 'create' });
  (await access(first.id)).sessionMessages.push({ content: 'First idea' });
  assert.equal((await open('owner', draftId)).id, first.id);
  const second = await open('owner', '2234567890abcdef12345678');
  assert.equal((await access(second.id)).sessionMessages.length, 0);
  assert.notEqual((await open('other', draftId)).id, first.id);
  assert.notEqual((await open('owner', undefined)).id, first.id);
  await assert.rejects(open('owner', ''), { status: 400 });
});
