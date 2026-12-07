import { realpathSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Capture the executed import graph, including cached modules and indirect
// reexports. A dependency listed in package.json is not proof of adoption.
export function trackSharedSchemaImports() {
  const direct = new Set();
  const packageEntries = new Set();
  const dependencies = new Map();
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      const parent = context.parentURL;
      if (!parent) return resolved;
      const shared = specifier === '@samsar/db' || specifier.startsWith('@samsar/db/');
      if (shared) {
        direct.add(parent);
        packageEntries.add(resolved.url);
      }
      if (shared || specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('file:')) {
        if (!dependencies.has(parent)) dependencies.set(parent, new Set());
        dependencies.get(parent).add(resolved.url);
      }
      return resolved;
    },
  });
  function reaches(starts, predicate) {
    const pending = [...starts];
    const seen = new Set();
    while (pending.length) {
      const next = pending.pop();
      if (predicate(next)) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      pending.push(...(dependencies.get(next) || []));
    }
    return false;
  }
  function fileUrls(file) {
    const value = String(file);
    const path = value.startsWith('file:') ? fileURLToPath(value) : value;
    return [pathToFileURL(path).href, pathToFileURL(realpathSync(path)).href];
  }
  const usesSharedSchema = file => reaches(fileUrls(file), imported => direct.has(imported));
  const namespaces = new Map();
  async function ownsSchema(file, schema) {
    if (!usesSharedSchema(file)) return false;
    const exported = new Set();
    let hasFactory = false;
    for (const entry of packageEntries) {
      if (!reaches(fileUrls(file), imported => imported === entry)) continue;
      if (!namespaces.has(entry)) namespaces.set(entry, import(entry));
      const namespace = await namespaces.get(entry);
      for (const value of Object.values(namespace)) {
        if (value?.instanceOfSchema) exported.add(value);
        else if (value?.modelName && value.schema) exported.add(value.schema);
        else if (typeof value === 'function') hasFactory = true;
      }
    }
    if (exported.has(schema) || hasFactory) return true;
    // Only an explicitly identifiable embedded fragment can exempt its local
    // parent. An opaque export or fresh factory result is checked in full.
    const pending = [schema];
    const seen = new Set(pending);
    while (pending.length) {
      for (const child of pending.pop().childSchemas || []) {
        if (exported.has(child.schema)) return false;
        if (!seen.has(child.schema)) {
          seen.add(child.schema);
          pending.push(child.schema);
        }
      }
    }
    return true;
  }
  return {
    usesSharedSchema,
    ownsSchema,
    stop: () => hook.deregister(),
  };
}
