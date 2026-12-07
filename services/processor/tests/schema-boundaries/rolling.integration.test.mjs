import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { withDatabase, workspaceRoot } from './harness.mjs';

const exec = promisify(execFile);
const previous = resolve(process.env.SAMSAR_SCHEMA_PREVIOUS_ROOT || join(workspaceRoot, 'samsar'));
const probe = fileURLToPath(new URL('./rolling-mongo-worker.mjs', import.meta.url));

for (const [name, consumer] of [['AssistantWorkspace', 'assistant-query-processor'], ['VideoSession', 'video-generator']]) {
  test(name + ' can resume work after upgrade and rollback', async t => {
    assert.notEqual(realpathSync(previous), realpathSync(workspaceRoot), 'Select two distinct checkouts.');
    await withDatabase(t, ['processor'], async ({ mongooseByService, uri }) => {
      for (const [writer, reader] of [[previous, workspaceRoot], [workspaceRoot, previous]]) {
        const id = new mongooseByService.processor.Types.ObjectId().toHexString();
        for (const [root, service, action] of [
          [writer, 'processor', 'write'], [reader, consumer, 'edit'], [writer, 'processor', 'read'],
        ]) {
          await exec(process.execPath, [probe, service, name, action, id], {
            env: { ...process.env, MONGO_URL: uri, SAMSAR_SCHEMA_WORKSPACE: root }, timeout: 20000,
          });
        }
      }
    });
  });
}
