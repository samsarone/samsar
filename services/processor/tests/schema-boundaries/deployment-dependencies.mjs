import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const json = file => JSON.parse(readFileSync(file, 'utf8'));

export function matchingSnapshotInstall(directory, source) {
  const lock = json(join(directory, 'package-lock.json'));
  const version = lock.packages['node_modules/mongoose'].version;
  for (const candidate of new Set([directory, source].filter(Boolean))) {
    if (candidate !== directory &&
        !isDeepStrictEqual(json(join(candidate, 'package-lock.json')).packages, lock.packages)) continue;
    const require = createRequire(join(candidate, 'package.json'));
    for (const modules of require.resolve.paths('mongoose')) {
      const manifest = join(modules, 'mongoose', 'package.json');
      if (existsSync(manifest) && json(manifest).version === version) return modules;
    }
  }
  throw new Error('Install the service dependencies matching ' + join(directory, 'package-lock.json'));
}
