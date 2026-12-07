import { isDeepStrictEqual } from 'node:util';
import { schemaIdentity } from './superset-baseline.mjs';

// Baseline path names are literal. A Mixed ancestor (or strict:false) is never
// evidence that Mongoose declares and tracks an observed descendant.
export function fieldFloor(archived, live, eligibleServices) {
  const paths = new Map();
  function add(path, type) {
    if (!paths.has(path)) paths.set(path, new Set());
    paths.get(path).add(type);
  }
  for (const [path, types] of Object.entries(archived?.paths || {})) {
    for (const [type, origins] of Object.entries(types)) {
      if (!eligibleServices || origins.some(index => eligibleServices.has(archived.sources[index].service))) {
        add(path, type);
      }
    }
  }
  for (const variant of live) {
    for (const [path, definition] of Object.entries(variant.paths)) add(path, definition.type);
  }
  return paths;
}

const opaque = type => /(?:^|<)Mixed(?:>|$)/.test(type);

export function fieldGaps(floor, candidates) {
  const gaps = [];
  for (const [path, knownTypes] of floor) {
    const declarations = candidates.filter(record => Object.hasOwn(record.paths, path)).map(record => record.paths[path]);
    if (!declarations.length) gaps.push(path + ' (missing)');
    else if (declarations.every(({ type }) => opaque(type)) && [...knownTypes].some(type => !opaque(type))) {
      gaps.push(path + ' (only Mixed remains)');
    }
  }
  return gaps;
}

// Used for the focused diagnostic. A superset of names does not adjudicate a
// BSON casting or default-policy disagreement. Keep these out of fieldGaps.
export function behaviorDifferences(variants) {
  const fields = new Map();
  for (const variant of variants) {
    for (const [path, definition] of Object.entries(variant.paths)) {
      const signature = { type: definition.type, hasDefault: Object.hasOwn(definition.options, 'default'),
        default: definition.options.default };
      if (!fields.has(path)) fields.set(path, []);
      const seen = fields.get(path);
      if (!seen.some(previous => isDeepStrictEqual(signature, previous))) seen.push(signature);
    }
  }
  return [...fields].filter(([, signatures]) => signatures.length > 1).map(([path]) => path).sort();
}

export function auditSupersets(archive, live, { requireAll = false, services } = {}) {
  const groups = new Map();
  for (const historical of archive) {
    if (!services || historical.sources.some(source => services.has(source.service))) {
      groups.set(schemaIdentity(historical), { historical, variants: [] });
    }
  }
  for (const record of live) {
    const id = schemaIdentity(record);
    if (!groups.has(id)) groups.set(id, { variants: [] });
    groups.get(id).variants.push(record);
  }
  const failures = [];
  for (const [identity, { historical, variants }] of groups) {
    if (!variants.length) {
      failures.push({ identity, owner: 'all service declarations', gaps: ['schema missing'] });
      continue;
    }
    const localFloor = fieldFloor(historical, variants, services);
    const collective = fieldGaps(localFloor, variants);
    if (collective.length) failures.push({ identity, owner: 'union of current declarations', gaps: collective });

    const unified = variants.filter(record => requireAll || record.usesSharedSchema);
    if (!unified.length) continue;
    // A migrated model must cover every edition's applicable historical paths,
    // including fields whose only original declaring service was already ported.
    const completeFloor = fieldFloor(historical, variants);
    for (const variant of unified) {
      const gaps = fieldGaps(completeFloor, [variant]);
      if (gaps.length) failures.push({ identity, owner: variant.service + '/' + variant.file, gaps });
    }
  }
  return failures;
}
