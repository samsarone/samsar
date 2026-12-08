import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import router from './music-video.js';

test('community music-video routes return 501 before authentication or generation', async t => {
  const previous = process.env.SAMSAR_DEPLOYMENT_EDITION;
  process.env.SAMSAR_DEPLOYMENT_EDITION = 'standalone';
  t.after(() => {
    if (previous === undefined) delete process.env.SAMSAR_DEPLOYMENT_EDITION;
    else process.env.SAMSAR_DEPLOYMENT_EDITION = previous;
  });
  const app = express();
  app.use('/v1/music-video', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  for (const [method, path] of [['POST', ''], ['POST', '/quote'], ['GET', '/models']]) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/v1/music-video' + path, { method });
    assert.equal(response.status, 501);
  }
});
