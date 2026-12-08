// Run with the processor's environment after all API-serving instances support hashed keys.
import '../src/config/loadEnv.js';
import mongoose from 'mongoose';
import { getDBConnectionString } from '../src/models/DBString.js';
import User from '../src/schema/User.js';
import { migrateLegacyAPIKeys } from '../src/utils/ApiKeyUtils.js';

try {
  await getDBConnectionString();
  let accounts = 0;
  const users = User.find({ 'userApiKeys.apiKey': { $type: 'string', $ne: '' } }, '_id userApiKeys').lean().cursor();
  for await (const user of users) {
    if (await migrateLegacyAPIKeys(User, user)) accounts++;
  }
  console.log('Processed accounts with legacy API keys:', accounts);
} catch {
  console.error('API key migration did not finish. It can be safely retried.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
