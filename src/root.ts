import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The package folder. `src/root.ts` and `dist/root.js` are both one level below it. */
export const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A file shipped with lmcap (`figma/*.js`, `contract/`, `templates/`), found from the package, never from the working folder. */
export const pkgPath = (rel: string): string => (isAbsolute(rel) ? rel : join(PKG_ROOT, rel));
