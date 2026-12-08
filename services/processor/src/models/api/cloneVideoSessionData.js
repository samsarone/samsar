// Copy project content for a new session. Omitted fields stay owned by the
// destination, even if a user starts chatting before a background copy finishes.
export function cloneVideoSessionData(source) {
  const fields = { ...source };
  for (const key of [
    '_id', '__v', 'createdAt', 'updatedAt', 'sessionMessages', 'assistantStream',
    'assistantSessionVersion', 'sessionMessageGenerationPending', 'sessionMessageGenerationError',
  ]) delete fields[key];

  // JSON converts nested BSON IDs to strings that Mongoose can cast on write.
  return JSON.parse(JSON.stringify(fields));
}
