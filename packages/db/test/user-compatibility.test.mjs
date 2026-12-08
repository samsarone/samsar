import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { getModel } from '@samsar/db';

function users(t, service) {
  const connection = mongoose.createConnection();
  t.after(() => connection.close());
  return getModel(connection, 'User', { service });
}

const bson = value => mongoose.mongo.BSON.deserialize(mongoose.mongo.BSON.serialize(value));

test('an audio worker preserves legacy API-key identities and can edit a user with incomplete Create preferences', async t => {
  const User = users(t, 'audio-generator');
  const keyId = new mongoose.Types.ObjectId();
  const original = bson({
    _id: new mongoose.Types.ObjectId(),
    userApiKeys: [{ apiKey: 'legacy' }, { _id: keyId, apiKey: 'keyed' }],
    createDefaults: { duration: 17, futureOption: 'retained' },
  });
  const user = User.hydrate(original);
  user.displayName = 'Edited name';
  await user.validate();

  const saved = bson(user.toObject());
  assert.deepEqual(saved.userApiKeys, original.userApiKeys);
  assert.deepEqual(saved.createDefaults, original.createDefaults);
  const update = bson(user.getChanges());
  assert.equal(update.$set.displayName, 'Edited name');
  for (const fields of Object.values(update)) {
    assert.ok(Object.keys(fields).every(path => !/^(userApiKeys|createDefaults)(\.|$)/.test(path)));
  }
});

test('the processor assigns identities to new API keys and validates incomplete or unknown Create options', t => {
  const User = users(t, 'processor');
  const invalid = new User({ userApiKeys: [{ apiKey: 'new' }], createDefaults: { duration: 17 } });
  assert.ok(bson(invalid.toObject()).userApiKeys[0]._id instanceof mongoose.Types.ObjectId);
  const { errors } = invalid.validateSync();
  assert.equal(errors['createDefaults.imageModel'].kind, 'required');
  assert.equal(errors['createDefaults.duration'].kind, 'enum');
  const unknown = new User({ createDefaults: { futureOption: 'x' } });
  assert.equal(unknown.validateSync().errors.createDefaults.reason.name, 'StrictModeError');
});

test('ordinary User queries exclude API keys and preserve each service’s wallet projection', async t => {
  const hiddenHostedWallet = { creditOperationMarkers: 0, hostedAgentCreditMutations: 0 };
  const hiddenUsageWallet = { generationCreditDebitReservations: 0 };
  for (const [service, expected] of [
    ['processor', { ...hiddenHostedWallet, ...hiddenUsageWallet }], ['express-video-listener', hiddenHostedWallet],
    ['assistant-query-processor', hiddenUsageWallet], ['ai-video-layer-generator', {}], ['generator', {}],
    ['audio-generator', {}], ['frames-processor', {}], ['video-generator', {}], ['task-processor', {}], ['mail-processor', {}],
  ]) {
    const User = users(t, service);
    t.mock.method(User.collection, 'findOne', async (_filter, options) => {
      assert.deepEqual(options.projection ?? {}, { ...expected, userApiKeys: 0 }, service);
      return null;
    });
    t.mock.method(User.collection, 'find', (_filter, options) => {
      assert.deepEqual(options.projection ?? {}, { ...expected, userApiKeys: 0 }, service);
      return { toArray: async () => [] };
    });
    await User.findOne({ email: 'test@example.invalid' }).lean();
    await User.find({}).lean();
  }
});

test('image and video settlements explicitly load the individual debit marker after a retry', async t => {
  const userId = new mongoose.Types.ObjectId();
  const path = 'generationCreditDebitReservations.retryHash';
  const projection = { generationCredits: 1, [path]: 1 };
  const record = bson({ _id: userId, generationCredits: 93, generationCreditDebitReservations: {
    retryHash: { amount: 7, idempotencyKey: 'settlement-1' },
  } });
  for (const service of ['generator', 'ai-video-layer-generator']) {
    const User = users(t, service);
    t.mock.method(User.collection, 'findOne', async (_filter, opts) => {
      assert.deepEqual(opts.projection, projection);
      return record;
    });
    t.mock.method(User.collection, 'findOneAndUpdate', async (_filter, _update, opts) => {
      assert.deepEqual(opts.projection, projection);
      return record;
    });
    const hydrated = await User.findOneAndUpdate({ _id: userId, [path]: { $exists: false } },
      { $set: { [path]: record.generationCreditDebitReservations.retryHash } }, { new: true, projection });
    const replay = await User.findOne({ _id: userId }, projection).lean();
    assert.deepEqual(hydrated.generationCreditDebitReservations, replay.generationCreditDebitReservations);
    assert.equal(replay.generationCreditDebitReservations.retryHash.amount, 7);
  }
});

test('a processor account serializes without credentials even after an explicit key selection', t => {
  const User = users(t, 'processor');
  const user = new User({ password: 'pass', authenticationKey: 'bot-secret', verificationCode: 'code',
    custom_adapters: { api_key: 'provider-secret' }, oauthRefreshTokens: [{ tokenHash: 'token-hash' }],
    userApiKeys: [{ apiKey: 'legacy-secret', apiKeyHash: 'digest', maskedKey: '••••1234' }] });
  const result = JSON.parse(JSON.stringify(user));
  for (const field of ['userApiKeys', 'custom_adapters', 'password', 'authenticationKey', 'oauthRefreshTokens', 'verificationCode']) {
    assert.equal(Object.hasOwn(result, field), false, field);
  }
});
