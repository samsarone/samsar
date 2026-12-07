import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceModel } from './harness.mjs';

// These persisted keys occur inside Mixed values. Mongoose's list of declared
// schema paths stops at expressGenerationStatus, even though workers exchange
// individual stage flags. Keep its historical keys independently of the models.
const historicalStages = [
  'ai_video_generation', 'audio_generation', 'delete_reflow', 'frame_generation',
  'image_generation', 'music_generation', 'prompt_generation', 'speech_generation',
  'timeline_reflowed', 'video_generation',
];

test('every VideoSession writer preserves the full cross-service status payload in BSON updates', async () => {
  const services = ['processor', 'generator', 'express-video-listener', 'assistant-query-processor',
    'audio-generator', 'ai-video-layer-generator', 'frames-processor', 'video-generator', 'task-processor'];
  const models = await Promise.all(services.map(service => serviceModel(service, 'src/schema/VideoSession.js')));
  const stages = new Set(historicalStages);
  for (const Model of models) {
    const status = new Model().toObject().expressGenerationStatus;
    for (const key of Object.keys(status || {})) stages.add(key);
  }
  const completed = Object.fromEntries([...stages].map(stage => [stage, 'COMPLETED']));

  for (const [index, Model] of models.entries()) {
    const doc = Model.hydrate({ _id: new Model.base.Types.ObjectId(), expressGenerationStatus: {} });
    doc.set('expressGenerationStatus', completed);
    doc.markModified('expressGenerationStatus');
    const { BSON } = Model.base.mongo;
    const { $set } = BSON.deserialize(BSON.serialize(doc.getChanges()));
    assert.deepEqual($set.expressGenerationStatus, completed, services[index]);
  }
});
