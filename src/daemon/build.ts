import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pkgPath } from '../root.js';

/**
 * Which code a process runs: the package version and when this file was built. Read once at start, so a
 * daemon keeps naming the code it loaded after a plugin update or a rebuild replaced the files.
 */
export const BUILD_ID = (() => {
  const { version } = JSON.parse(readFileSync(pkgPath('package.json'), 'utf8')) as { version: string };
  return `${version}:${Math.round(statSync(fileURLToPath(import.meta.url)).mtimeMs)}`;
})();
