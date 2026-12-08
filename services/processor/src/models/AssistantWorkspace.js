import { createHash } from 'node:crypto';
import AssistantWorkspace from '../schema/AssistantWorkspace.js';
import { getDBConnectionString } from './DBString.js';

const workspaces = new Set(['audio', 'create']);

export async function openAssistantWorkspace(userId, { workspace, draftId } = {}) {
  if (!userId || !workspaces.has(workspace)) throw Object.assign(new Error('Invalid assistant workspace.'), { status: 400 });
  if (draftId !== undefined && (workspace !== 'create' || typeof draftId !== 'string' || !/^[a-f0-9]{24}$/.test(draftId))) {
    throw Object.assign(new Error('Invalid assistant draft.'), { status: 400 });
  }
  await getDBConnectionString();
  // Older clients and Audio use the existing workspace ID. Each Create draft gets its own ID.
  const identity = draftId ? JSON.stringify(['create-draft', userId, draftId]) : `assistant-workspace:${workspace}:${userId}`;
  const id = createHash('sha256').update(identity).digest('hex').slice(0, 24);
  try {
    await AssistantWorkspace.updateOne({ _id: id, userId: String(userId), workspace }, {
      $setOnInsert: { userId: String(userId), workspace, sessionMessages: [], assistantSessionVersion: 0 },
    }, { upsert: true });
  } catch (error) { if (error.code !== 11000) throw error; }
  const session = await assertAssistantWorkspaceAccess(userId, { id, workspace });
  return { id: String(session._id), ...(draftId ? { draftId } : {}), assistantSessionVersion: session.assistantSessionVersion || 0 };
}

export async function assertAssistantWorkspaceAccess(userId, { id, workspace } = {}) {
  if (!userId || !workspaces.has(workspace) || typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) throw Object.assign(new Error('Invalid assistant workspace.'), { status: 400 });
  await getDBConnectionString();
  const session = await AssistantWorkspace.findOne({ _id: id, userId: String(userId), workspace });
  if (!session) throw Object.assign(new Error('Assistant conversation not found.'), { status: 404 });
  return session;
}
