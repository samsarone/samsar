import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { getModel, creditWrite, debitDelta, mirrorWrite, requireCredits } from '@samsar/db';

const invalid = { code: 'INVALID_CREDIT_OPERATION' };
test('amount validation preserves fractional costs and distinguishes explicit free usage', () => {
  assert.equal(debitDelta(0.0123), -0.0123);
  assert.equal(requireCredits(0, true), 0);
  for (const v of [null, undefined, true, '1', [], {}, NaN, -1, Infinity, Number.MAX_SAFE_INTEGER + 1, 0]) {
    for (const fn of [debitDelta, creditWrite]) assert.throws(() => fn(v), invalid);
  }
});

for (const name of ['User', 'ExternalUser', 'CustomerSubAccount']) {
  test(name + ' restricts wallet increases to explicit, amount-bound funding', async t => {
    const connection = mongoose.createConnection();
    t.after(() => connection.close());
    const Wallet = getModel(connection, name, { service: 'processor' });
    let calls = 0;
    Wallet.collection.updateOne = async (_filter, _update, options) => {
      assert.ok(!Object.hasOwn(options, 'walletAuthority'));
      calls++;
      return { matchedCount: 1 };
    };
    const inc = { $inc: { generationCredits: 2 } };
    const mirror = { $set: { generationCredits: 7 } };
    const filter = { _id: new mongoose.Types.ObjectId() };
    const update = (fields, opts) => Wallet.updateOne(filter, fields, opts).exec();
    await update({ $inc: { generationCredits: debitDelta(2) } });
    await update(inc, creditWrite(2));
    await assert.rejects(update(inc, creditWrite(3)), invalid);
    await assert.rejects(update(inc, JSON.parse(JSON.stringify(creditWrite(2)))), invalid);
    await assert.rejects(Wallet.updateMany({}, inc, creditWrite(2)).exec(), invalid);
    for (const fields of [inc, mirror, { generationCredits: 4 }, { $inc: { generationCredits: '2' } },
      { $rename: { value: 'generationCredits' } }, { $unset: { generationCredits: 1 } }, [mirror]]) {
      await assert.rejects(update(fields), invalid);
    }
    await assert.rejects(Wallet.findOneAndUpdate(filter, inc).exec(), invalid);
    await assert.rejects(Wallet.bulkWrite([{ updateOne: { filter, update: inc } }]), invalid);
    await assert.rejects(Wallet.insertMany([{ generationCredits: 3 }]), invalid);
    await assert.rejects(new Wallet({ generationCredits: 4 }).save({ validateBeforeSave: false }), invalid);
    const user = Wallet.hydrate({ ...filter, generationCredits: 1 });
    user.generationCredits = 4;
    await assert.rejects(user.save({ validateBeforeSave: false }), invalid);
    assert.equal(calls, 2);
    if (name === 'ExternalUser') await update(mirror, mirrorWrite(7));
    else await assert.rejects(update(mirror, mirrorWrite(7)), invalid);
  });
}
