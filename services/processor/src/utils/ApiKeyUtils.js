
import crypto from 'crypto';

export const API_KEY_PREFIX = 'sk_live_';

export function generateAPIKeySecret() {
  return crypto.randomBytes(20).toString('hex');
}

export function generateAPIKey() {
  return `${API_KEY_PREFIX}${generateAPIKeySecret()}`;
}

export function hashAPIKey(secret) {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function maskedAPIKey(secret) {
  const prefix = secret.startsWith(API_KEY_PREFIX) ? API_KEY_PREFIX : '';
  return prefix + '••••••••' + (secret.length >= prefix.length + 12 ? secret.slice(-4) : '');
}

export function storedAPIKey(secret) {
  return { apiKeyHash: hashAPIKey(secret), maskedKey: maskedAPIKey(secret) };
}

// Match the original value so a retry or concurrent revocation cannot restore a key.
// Array filters also cover historical subdocuments without an _id.
export async function migrateLegacyAPIKeys(User, user) {
  const legacy = (user.userApiKeys || []).filter(key => typeof key.apiKey === 'string' && key.apiKey);
  for (const key of legacy) {
    const { apiKeyHash, maskedKey } = storedAPIKey(key.apiKey);
    const set = { 'userApiKeys.$[key].apiKeyHash': apiKeyHash, 'userApiKeys.$[key].maskedKey': maskedKey };
    if (!key._id) set['userApiKeys.$[key]._id'] = new User.base.Types.ObjectId();
    await User.updateOne({ _id: user._id, 'userApiKeys.apiKey': key.apiKey }, {
      $set: set, $unset: { 'userApiKeys.$[key].apiKey': 1 },
    }, { arrayFilters: [{ 'key.apiKey': key.apiKey, 'key._id': key._id ?? null }], timestamps: false });
  }
  return legacy.length > 0;
}
