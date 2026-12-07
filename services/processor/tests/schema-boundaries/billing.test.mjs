import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceModel } from './harness.mjs';

const processor = 'samsar_processor';
const listener = 'samsar_express_video_listener';
const aiVideo = 'samsar_ai_video_layer_generator';
const sessionId = '507f191e810c19729de860e1';
const layerId = '507f191e810c19729de860e2';
const userId = '507f191e810c19729de860e3';

const completionFields = [
  'videoBillingPolicy', 'videoBillingAPIKeyUsage', 'videoBillingDebits',
  'videoCreditsCharged', 'videoRemainingCredits',
];

for (const service of [processor, listener, aiVideo]) {
  test(`${service} keeps completion billing opt-in when a historical session is edited`, async () => {
    const Model = await serviceModel(service, 'src/schema/VideoSession.js');
    const original = { _id: sessionId, userId, layers: [{ _id: layerId, prompt: 'old prompt' }] };
    const existingReceipt = { videoBillingPolicy: 'adapter', videoBillingAPIKeyUsage: { apiKeyId: 'old' },
      videoBillingDebits: { clip: { credits: 19 } }, videoCreditsCharged: 19, videoRemainingCredits: 81 };

    for (const receipt of [{}, existingReceipt]) {
      const doc = Model.hydrate({ ...original, ...receipt });
      doc.layers[0].prompt = 'edited prompt';
      const serialized = doc.toObject({ minimize: false });
      const changes = doc.getChanges();
      assert.equal(changes.$set['layers.0.prompt'], 'edited prompt');
      for (const field of completionFields) {
        assert.equal(Object.hasOwn(serialized, field), Object.hasOwn(receipt, field), field);
        assert.deepEqual(serialized[field], receipt[field], field);
        for (const operator of Object.values(changes)) {
          assert.ok(!Object.keys(operator).some(path => path === field || path.startsWith(field + '.')), field);
        }
      }
    }
  });
}

for (const [service, fields] of [
  [processor, ['creditOperationMarkers', 'hostedAgentCreditMutations', 'generationCreditDebitReservations']],
  [listener, ['creditOperationMarkers', 'hostedAgentCreditMutations']],
  ['samsar_assistant_query_processor', ['generationCreditDebitReservations']],
]) {
  test(`${service} excludes private wallet markers from ordinary user reads`, async t => {
    const User = await serviceModel(service, 'src/schema/User.js');
    const projections = [];
    t.mock.method(User.collection, 'findOne', async (_filter, { projection }) => {
      projections.push(projection || {});
      return null;
    });
    await User.findById(userId).lean();
    await User.findById(userId).select('generationCredits ' + fields.map(field => '+' + field).join(' ')).lean();
    assert.equal(projections.length, 2);
    for (const field of fields) {
      assert.equal(projections[0][field], 0, field);
      assert.equal(projections[1][field], 1, field);
      assert.equal(User.schema.path(field).getDefault(null), undefined, field);
    }
  });
}
