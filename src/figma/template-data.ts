import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AppError } from '../errors.js';

const DIR = new URL('../../templates/figma/for-claude/', import.meta.url);
const TREES = ['cover', 'sitemap', 'flows', 'components'] as const;
export type TreeName = (typeof TREES)[number];
/** What a run uses: kit copies the component pieces, cover the covers. Site map and flows draw their own layers. */
export const DEFAULT_INSTALL: TreeName[] = ['components', 'cover'];

/** FNV-1a of a string; template-install.js computes the same over its data to refuse a damaged copy. */
export function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}
export const TEMPLATE_PAGE = 'for claude';

export type TemplateMode = 'check' | 'install' | 'tag';

function read(rel: string, enc?: 'utf8'): string | Buffer {
  try {
    return enc ? readFileSync(new URL(rel, DIR), enc) : readFileSync(new URL(rel, DIR));
  } catch {
    throw new AppError('LMC-TPL-001', `templates/figma/for-claude/${rel}`);
  }
}

/**
 * The data for figma/template-install.js. `check` is tiny (does the file have the page, and which pieces);
 * `tag` carries every tree (to tag a page that is already there by id); `install` carries one tree (or the few named),
 * so each call stays small, with `sum` so the script refuses a copy that changed on the way.
 */
export function templateData(mode: TemplateMode, only: TreeName[] = DEFAULT_INSTALL) {
  const all = Object.fromEntries(
    TREES.map((t) => [t, JSON.parse(read(`tree/${t}.json`, 'utf8') as string) as unknown]),
  ) as Record<TreeName, unknown>;
  const version = createHash('sha1').update(JSON.stringify(all)).digest('hex').slice(0, 8);
  const roots = Object.fromEntries(TREES.map((t) => [t, (all[t] as { id: string }).id]));
  if (mode === 'check') return { mode, pageName: TEMPLATE_PAGE, version, roots };
  if (mode === 'tag') return { mode, pageName: TEMPLATE_PAGE, version, trees: all };
  for (const t of only)
    if (!TREES.includes(t)) throw new AppError('LMC-TPL-001', `templates/figma/for-claude/tree/${t}.json`);
  const trees = Object.fromEntries(only.map((t) => [t, all[t]]));
  return { mode, pageName: TEMPLATE_PAGE, version, trees, sum: fnv(JSON.stringify(trees)) };
}
