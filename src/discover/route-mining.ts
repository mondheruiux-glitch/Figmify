import { parseNextBuildManifest } from './frameworks.js';

/**
 * Route mining: read the site's own HTML and scripts for the paths its router knows.
 * Pure text work, no network. The text is website data: nothing here evaluates it, and every
 * scan is linear in its input (a sticky token read or one pass), so a hostile bundle cannot stall it.
 */

export const MINING_LIMITS = {
  /** Script text read per site. */
  totalBytes: 2_000_000,
  /** Script text read per file (the rest of a bigger file is ignored). */
  fileBytes: 512_000,
  /** Candidates kept; the rest are counted. */
  candidates: 500,
} as const;

export type MiningFramework =
  'next-pages' | 'next-app' | 'nuxt' | 'sveltekit' | 'remix' | 'gatsby' | 'router' | 'string';

export interface MinedCandidate {
  /** Absolute path on the origin, no query or hash. Dynamic segments are written `:name`, a catch-all `*`. */
  path: string;
  framework: MiningFramework;
  dynamic: boolean;
}

export interface MineInput {
  html: string;
  scripts: Array<{ url: string; body: string }>;
  /** Directory the app lives in, ending with a slash: `<base href>`, else the start URL's directory. */
  baseDir: string;
}

export interface MineResult {
  candidates: MinedCandidate[];
  /** Candidates over the limit, not kept. */
  dropped: number;
  /** Script text ignored because of the size limits. */
  truncatedBytes: number;
}

const ASSET_DIRS = /^\/(?:static|assets|img|images|fonts|public|node_modules|cdn-cgi)(?:\/|$)/i;

/** True when the string looks like a page path of the site (not an API, an asset or a file). */
export function looksLikePath(p: string): boolean {
  if (p.length < 1 || p.length > 200 || p[0] !== '/' || p.startsWith('//')) return false;
  if (/[\s<>(){}\\"'`|^]/.test(p)) return false;
  if (p.startsWith('/_') || /^\/api(?:\/|$)/i.test(p) || ASSET_DIRS.test(p)) return false;
  const last = p.split('/').pop() ?? '';
  if (last.includes('.') && !/\.html?$/i.test(last)) return false;
  return true;
}

/** `[id]`, `_id`, `{id}` and `:id` segments become `:id`; `[...rest]`, `[[...rest]]` and `*` become `*`. */
function normalizeSegments(path: string): string {
  const segs = path
    .split('/')
    .filter(Boolean)
    .filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@')) // route groups and parallel slots are not in the URL
    .map((s) => {
      if (/^\[\[?\.\.\./.test(s) || s === '*' || s === '**') return '*';
      const m = /^\[([A-Za-z0-9_]+)\]$/.exec(s) ?? /^\{([A-Za-z0-9_]+)\}$/.exec(s);
      if (m) return `:${m[1]}`;
      return s;
    });
  return '/' + segs.join('/');
}

function cleanPath(raw: string): string | null {
  const noQuery = raw.split(/[?#]/)[0]!;
  const p = noQuery.length > 1 ? noQuery.replace(/\/+$/, '') : noQuery;
  return p || null;
}

/** The text of `src` from `from` while characters belong to a path-like token. Sticky, linear. */
function tokenAt(src: string, from: number, re: RegExp): string {
  re.lastIndex = 0;
  // A bounded window: a hostile file full of the marker cannot make every read run to the end of the text.
  return re.exec(src.slice(from, from + 200))?.[0] ?? '';
}
const PATHISH = /[A-Za-z0-9_\-/.[\]()@]+/y;
const WORD = /[a-z0-9-]+/y;

function indexesOf(src: string, needle: string, cap = 2000): number[] {
  const out: number[] = [];
  for (let i = src.indexOf(needle); i !== -1 && out.length < cap; i = src.indexOf(needle, i + needle.length))
    out.push(i);
  return out;
}

/** Next.js app router: `static/chunks/app/<segments>/page-<hash>.js`. */
function nextApp(text: string): string[] {
  const out: string[] = [];
  for (const i of indexesOf(text, 'static/chunks/app/')) {
    const tok = tokenAt(text, i + 'static/chunks/app/'.length, PATHISH);
    const m = /^(.*?)\/?page-[0-9a-f]+\.js$/.exec(tok) ?? /^(.*?)\/?page\.js$/.exec(tok);
    if (m) out.push(normalizeSegments(m[1]!));
  }
  return out;
}

/** Nuxt: `_nuxt/pages/<name>.<hash>.js` (older builds). `index` is the folder's own page, `_id` a parameter. */
function nuxt(text: string): string[] {
  const out: string[] = [];
  for (const i of indexesOf(text, '_nuxt/pages/')) {
    const tok = tokenAt(text, i + '_nuxt/pages/'.length, PATHISH).replace(/\.js$/, '');
    const name = tok.replace(/\.[A-Za-z0-9_-]{6,}$/, '');
    const segs = name
      .split('/')
      .filter((s) => s && s !== 'index')
      .map((s) => (s.startsWith('_') && s.length > 1 ? `:${s.slice(1)}` : s));
    out.push(normalizeSegments('/' + segs.join('/')));
  }
  return out;
}

/** SvelteKit: `dictionary = {"/about": [~2], "/blog/[slug]": [3]}` in the app's start script. */
function sveltekit(text: string): string[] {
  const out: string[] = [];
  const at = text.indexOf('dictionary');
  if (at === -1) return out;
  const window = text.slice(at, at + 60_000);
  for (const m of window.matchAll(/["'](\/[A-Za-z0-9_\-/[\].()]*)["']\s*:\s*\[/g))
    out.push(normalizeSegments(m[1]!));
  return out;
}

/** The balanced `{…}` that starts at `from`, string-aware. Null when it never closes within `max` characters. */
function balancedObject(src: string, from: number, max = 400_000): string | null {
  let depth = 0;
  let quote = '';
  const end = Math.min(src.length, from + max);
  for (let i = from; i < end; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return src.slice(from, i + 1);
  }
  return null;
}

/** Remix and React Router 7: `window.__remixManifest = {routes: {id: {path, parentId}}}`. */
function remix(text: string): string[] {
  const out: string[] = [];
  for (const key of ['__remixManifest', '__reactRouterManifest']) {
    const at = text.indexOf(key);
    if (at === -1) continue;
    const eq = text.indexOf('=', at);
    const brace = eq === -1 ? -1 : text.indexOf('{', eq);
    if (brace === -1 || brace - eq > 8) continue;
    const raw = balancedObject(text, brace);
    if (!raw) continue;
    let routes: Record<string, { path?: string; parentId?: string; index?: boolean }> | undefined;
    try {
      routes = (JSON.parse(raw) as { routes?: typeof routes }).routes;
    } catch {
      continue;
    }
    if (!routes) continue;
    const full = (id: string, depth = 0): string => {
      const r = routes![id];
      if (!r || depth > 20) return '';
      const parent = r.parentId ? full(r.parentId, depth + 1) : '';
      return r.path ? `${parent}/${r.path}` : parent;
    };
    for (const [id, r] of Object.entries(routes))
      if (r.path !== undefined || r.index) out.push(normalizeSegments(full(id) || '/'));
  }
  return out;
}

/** Gatsby: component chunk names, `component---src-pages-about-js` for `/about`. Hyphens stay in the name. */
function gatsby(text: string): string[] {
  const out: string[] = [];
  const key = 'component---src-pages-';
  for (const i of indexesOf(text, key)) {
    const tok = tokenAt(text, i + key.length, WORD);
    const name = tok.replace(/-js$/, '');
    if (!name) continue;
    out.push(name === 'index' ? '/' : `/${name.replace(/^index-/, '').replace(/-index$/, '')}`);
  }
  return out;
}

const NAV_CALL =
  /(?:\b(?:navigate|push|replace|redirect|redirectTo|navigateByUrl)\s*\(|\b(?:to|href|redirect|redirectTo)\s*[:=])\s*["'`](\/[^"'`\s<>(){}\\]{0,200})["'`]/g;

/** Strings the site passes to its own navigation calls: `navigate("/x")`, `to: "/x"`, `href: "/x"`. */
function navStrings(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NAV_CALL)) if (looksLikePath(m[1]!.split(/[?#]/)[0]!)) out.push(m[1]!);
  return out;
}

/**
 * Router tables: objects with a `path` key, joined to their parents through `children: [...]`.
 * One pass with a small lexer that only understands strings, `{}` and `[]`.
 */
export function routerTablePaths(src: string, baseDir: string): string[] {
  const out: string[] = [];
  /** `ctx`: the directory relative paths in this frame (or the objects inside it) join to. */
  type Frame = { kind: 'obj' | 'arr'; ctx: string; full?: string };
  const stack: Frame[] = [];
  const rootBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
  const ctxBase = () => stack.at(-1)?.ctx ?? rootBase;
  const join = (base: string, rel: string) => `${base.replace(/\/+$/, '')}/${rel.replace(/^\/+/, '')}`;
  let key: string | null = null;
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        j++;
      }
      const value = src.slice(i + 1, Math.min(j, i + 301));
      let k = j + 1;
      while (k < n && (src[k] === ' ' || src[k] === '\n' || src[k] === '\t' || src[k] === '\r')) k++;
      if (src[k] === ':')
        key = value; // a quoted key: "path": "/x"
      else {
        if (key === 'path') {
          const top = stack.at(-1);
          if (top?.kind === 'obj' && /^[A-Za-z0-9_\-/:.*[\]]*$/.test(value)) {
            const full = value.startsWith('/') ? value : join(ctxBase(), value);
            top.full = full;
            if (value !== '' && value !== '*' && value !== '**') out.push(full);
          }
        }
        key = null;
      }
      i = j;
      continue;
    }
    if (c === '{') {
      stack.push({ kind: 'obj', ctx: ctxBase() });
      key = null;
    } else if (c === '[') {
      const parent = stack.at(-1);
      if (key === 'children' && parent?.kind === 'obj')
        stack.push({ kind: 'arr', ctx: parent.full ?? parent.ctx });
      else stack.push({ kind: 'arr', ctx: ctxBase() });
      key = null;
    } else if (c === '}' || c === ']') {
      stack.pop();
      key = null;
    } else if (c === ',') key = null;
    else if (c === ':' && key === null) {
      // An unquoted key: read the identifier that ends just before the colon.
      let s = i - 1;
      while (s >= 0 && src[s] === ' ') s--;
      let e = s;
      while (s >= 0 && /[A-Za-z0-9_$]/.test(src[s]!)) s--;
      key = src.slice(s + 1, e + 1);
    }
  }
  return out;
}

export function mineRoutes(input: MineInput): MineResult {
  const L = MINING_LIMITS;
  const bodies: string[] = [];
  let budget = L.totalBytes;
  let truncated = 0;
  const take = (text: string) => {
    const cut = Math.min(text.length, L.fileBytes, Math.max(0, budget));
    truncated += text.length - cut;
    budget -= cut;
    if (cut > 0) bodies.push(text.slice(0, cut));
  };
  take(input.html);
  for (const s of input.scripts) take(s.body);
  const urlText = input.scripts.map((s) => s.url).join('\n');
  const all = [urlText, ...bodies].join('\n');

  const nextBase = /"basePath"\s*:\s*"(\/[A-Za-z0-9_\-/]*)"/.exec(input.html)?.[1] ?? '';
  const withBase = (p: string) =>
    nextBase && !p.startsWith(`${nextBase}/`) && p !== nextBase ? nextBase + (p === '/' ? '' : p) || '/' : p;

  const found: Array<{ path: string; framework: MiningFramework }> = [];
  const add = (paths: string[], framework: MiningFramework, prefix = false) => {
    for (const raw of paths) {
      const p0 = cleanPath(raw);
      if (!p0) continue;
      const norm = normalizeSegments(p0);
      const p = prefix ? withBase(norm) : norm;
      if (looksLikePathPattern(p)) found.push({ path: p, framework });
    }
  };
  for (const b of bodies) {
    for (const m of b.matchAll(/sortedPages/g)) {
      void m;
      add(parseNextBuildManifest(b), 'next-pages', true);
      break;
    }
  }
  add(nextApp(all), 'next-app', true);
  add(nuxt(all), 'nuxt');
  for (const b of bodies) add(sveltekit(b), 'sveltekit');
  for (const b of bodies) add(remix(b), 'remix');
  add(gatsby(all), 'gatsby');
  // A framework manifest written out as JSON has `path` keys too; its own reader has the real paths.
  for (const b of bodies)
    if (!/__remixManifest|__reactRouterManifest/.test(b)) add(routerTablePaths(b, input.baseDir), 'router');
  add(navStrings(bodies.join('\n')), 'string');

  const seen = new Set<string>();
  const candidates: MinedCandidate[] = [];
  let dropped = 0;
  for (const f of found) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    if (candidates.length >= L.candidates) {
      dropped++;
      continue;
    }
    candidates.push({ ...f, dynamic: /(^|\/)(:[^/]+|\*)(\/|$)/.test(f.path) });
  }
  return { candidates, dropped, truncatedBytes: truncated };
}

/** `looksLikePath` for paths that may hold `:param` and `*` segments. */
function looksLikePathPattern(p: string): boolean {
  return looksLikePath(p.replace(/:[A-Za-z0-9_]+/g, 'x').replace(/\*/g, 'x'));
}

/** Matches `/team/:id` against a concrete path like `/team/42`. */
export function patternMatches(pattern: string, path: string): boolean {
  const a = pattern.split('/');
  const b = path.split('/');
  if (a.at(-1) === '*')
    return b.length >= a.length - 1 && a.slice(0, -1).every((s, i) => s.startsWith(':') || s === b[i]);
  return a.length === b.length && a.every((s, i) => s.startsWith(':') || s === b[i]);
}
