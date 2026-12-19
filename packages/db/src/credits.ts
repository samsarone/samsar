import type { Schema } from 'mongoose';

function invalid(): never {
  throw Object.assign(new Error('Invalid credit amount or wallet operation.'), {
    code: 'INVALID_CREDIT_OPERATION', status: 400,
  });
}

function balance(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) invalid();
  return value;
}

// Fractional usage is valid. Costs must be checked before applying a sign.
export function requireCredits(value: unknown, allowZero = false): number {
  const amount = balance(value);
  if (amount < 0 || (!allowZero && amount === 0)) invalid();
  return amount;
}

export function debitDelta(cost: unknown): number {
  return -requireCredits(cost);
}

// A JSON request cannot supply these capabilities. Bind them to the exact
// operation and amount, then remove them before mongoose calls the driver.
const credit = Symbol('credit');
const mirror = Symbol('mirror');
export function creditWrite(amount: unknown) {
  return { walletAuthority: { kind: credit, amount: requireCredits(amount) } };
}
export function mirrorWrite(amount: unknown) {
  return { walletAuthority: { kind: mirror, amount: balance(amount) } };
}

const bootstrap = new WeakMap<object, number>();
export function initializeLocalAdminCredits(user: { generationCredits?: number | null }) {
  const amount = Math.max(balance(user.generationCredits ?? 0), 100000);
  bootstrap.set(user, amount);
  user.generationCredits = amount;
}

type Wallet = 'User' | 'ExternalUser' | 'CustomerSubAccount';
type Authority = { kind: symbol; amount: number };
const isWallet = (key: string) => key === 'generationCredits' || key.startsWith('generationCredits.');

function validateUpdate(wallet: Wallet, update: Record<string, unknown>, authority?: Authority) {
  if (Array.isArray(update)) invalid();
  for (const [operator, fields] of Object.entries(update)) {
    if (isWallet(operator)) invalid();
    if (!fields || typeof fields !== 'object') continue;
    for (const [key, amount] of Object.entries(fields)) {
      if (operator === '$rename' && typeof amount === 'string' && isWallet(amount)) invalid();
      if (!isWallet(key)) continue;
      if (key !== 'generationCredits') invalid();
      if (operator === '$inc') {
        if (balance(amount) < 0 && !authority) continue;
        if (authority?.kind === credit && requireCredits(amount) === authority.amount) continue;
      }
      if (operator === '$set' && wallet === 'ExternalUser' &&
          authority?.kind === mirror && balance(amount) === authority.amount) continue;
      if (operator === '$setOnInsert' && (amount === 0 ||
          (wallet === 'CustomerSubAccount' && (amount === null || requireCredits(amount) > 0)))) continue;
      invalid();
    }
  }
}

export function guardWallet(schema: Schema, wallet: Wallet) {
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
    const options = this.getOptions();
    const authority = options.walletAuthority;
    delete options.walletAuthority;
    if (authority && 'op' in this && this.op === 'updateMany') invalid();
    if (options.upsert && Object.keys(this.getFilter()).some(isWallet)) invalid();
    validateUpdate(wallet, this.getUpdate() as Record<string, unknown>, authority);
  });
  schema.pre(['replaceOne', 'findOneAndReplace'], function () { invalid(); });
  schema.pre('save', function () {
    const amount = this.get('generationCredits');
    if (this.isNew && (amount == null || amount === 0)) return;
    if (!this.isNew && !this.isModified('generationCredits')) return;
    if (wallet !== 'User' || !bootstrap.has(this) || bootstrap.get(this) !== amount) invalid();
    bootstrap.delete(this);
  });
  // Bulk operations skip query/save middleware. Allow ordinary profile
  // maintenance while enforcing the same rules on wallet fields.
  schema.pre('insertMany', function (next, docs: Array<{ generationCredits?: unknown }>) {
    for (const doc of docs) if (doc.generationCredits != null && doc.generationCredits !== 0) invalid();
    next();
  });
  schema.pre('bulkWrite', function (next, ops) {
    for (const op of ops) {
      if ('replaceOne' in op) invalid();
      if ('insertOne' in op) {
        const amount = op.insertOne.document.generationCredits;
        if (amount != null && amount !== 0) invalid();
      }
      const change = 'updateOne' in op ? op.updateOne : 'updateMany' in op ? op.updateMany : null;
      if (change) {
        if (change.upsert && Object.keys(change.filter).some(isWallet)) invalid();
        validateUpdate(wallet, change.update as Record<string, unknown>);
      }
    }
    next();
  });
}
