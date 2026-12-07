import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { workspaceRoot } from './harness.mjs';

const previous = resolve(process.env.SAMSAR_SCHEMA_PREVIOUS_ROOT || join(workspaceRoot, 'samsar'));
const probe = fileURLToPath(new URL('./rolling-probe.mjs', import.meta.url));

function exchange(root, service, model, serialized) {
  return execFileSync(process.execPath, [probe, service, model, ...(serialized ? [serialized] : [])], {
    env: { ...process.env, SAMSAR_SCHEMA_WORKSPACE: root },
    encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

for (const [model, consumer] of [
  ['AssistantWorkspace', 'assistant-query-processor'],
  ['VideoSession', 'video-generator'],
]) {
  for (const [direction, writer, reader] of [
    ['previous writer to current reader', previous, workspaceRoot],
    ['current writer to previous reader', workspaceRoot, previous],
  ]) {
    test(model + ' BSON compatibility, ' + direction, () => {
      assert.ok(existsSync(previous), 'Set SAMSAR_SCHEMA_PREVIOUS_ROOT to an installed comparison checkout.');
      assert.notEqual(realpathSync(writer), realpathSync(reader), 'Compatibility requires two distinct checkouts.');
      const document = exchange(writer, 'processor', model);
      exchange(reader, consumer, model, document);
    });
  }
}
