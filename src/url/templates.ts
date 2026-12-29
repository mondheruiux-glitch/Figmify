import picomatch from 'picomatch';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function segment(s: string): string {
  if (/^\d+$/.test(s)) return ':num';
  if (UUID.test(s)) return ':uuid';
  if (/^[0-9a-f]{12,}$/i.test(s)) return ':hash';
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return ':date';
  if (s.split('-').length >= 5 || s.length > 40) return ':slug';
  return s;
}

export function templateOf(url: string): string {
  const u = new URL(url);
  // A kept hash route (`#explore/films`, `#/a`) adds its own segments, marked with '#' so `/a` and `#a` differ.
  const hashSegs = u.hash
    .replace(/^#!?\/?/, '')
    .split('/')
    .filter(Boolean)
    .map(segment);
  if (hashSegs.length) hashSegs[0] = `#${hashSegs[0]}`;
  const path = '/' + [...u.pathname.split('/').filter(Boolean).map(segment), ...hashSegs].join('/');
  const keys = [...new Set([...u.searchParams.keys()])].sort();
  return keys.length ? `${path}?${keys.join('&')}` : path;
}

/** Second pass: a parent with ≥ fanout distinct literal children is a collection; its children share one template. */
export function assignTemplates(urls: string[], fanout: number): Map<string, string> {
  const base = new Map(urls.map((u) => [u, templateOf(u)] as const));
  const children = new Map<string, Set<string>>();
  for (const t of base.values()) {
    const path = t.split('?')[0]!;
    const i = path.lastIndexOf('/');
    const parent = path.slice(0, i);
    const last = path.slice(i + 1);
    if (isTopLevel(parent) || last.startsWith(':') || !last) continue; // top-level pages never collapse
    if (!children.has(parent)) children.set(parent, new Set());
    children.get(parent)!.add(last);
  }
  const out = new Map<string, string>();
  for (const [u, t] of base) {
    const [path, query] = t.split('?') as [string, string | undefined];
    const i = path.lastIndexOf('/');
    const parent = path.slice(0, i);
    const collapsed = parent && (children.get(parent)?.size ?? 0) >= fanout ? `${parent}/:item` : path;
    out.set(u, query ? `${collapsed}?${query}` : collapsed);
  }
  return out;
}

const languages = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
/** `/en` or `/pt-BR` holds the whole site in one language: its pages are top-level pages, not a collection. */
function isLanguage(segment: string): boolean {
  const m = /^([a-z]{2})([-_][a-z]{2})?$/i.exec(segment);
  return Boolean(m && languages.of(m[1]!.toLowerCase()));
}
const isTopLevel = (parent: string) => !parent || isLanguage(parent.slice(1));

/** The first pattern a page's path matches: the user said these pages are one kind. */
export function oneOfPattern(url: string, patterns: string[]): string | undefined {
  const path = new URL(url).pathname;
  // `/blog/**` is about the posts, not the blog home.
  return patterns.find((p) => p.replace(/\/\*+$/, '') !== path && picomatch(p, { dot: true })(path));
}

export interface PageLook {
  url: string;
  /** What the page is built of, without its header, nav and footer (`PageFacts.layout`). Unset: never opened. */
  layout?: string[];
  /** The site's menu lists it: a screen of its own, unless there are very many. */
  menu?: boolean;
}

/** 0 to 1: how much of what two pages are built of is the same. */
export function alike(a: string[], b: string[]): number {
  const [x, y] = [new Set(a), new Set(b)];
  if (!x.size || !y.size) return x.size === y.size ? 1 : 0;
  let same = 0;
  for (const t of x) if (y.has(t)) same++;
  return same / (x.size + y.size - same);
}

/** Few pages under one address have to look the same to be one kind; many of them are allowed to differ more. */
const ALIKE = { few: 0.6, many: 0.4 };
const MIN_GROUP = 3;
/** With fewer named elements than this, two different plain pages look the same: the look says nothing. */
const MIN_NAMED = 3;
const tells = (layout: string[]) => layout.filter((t) => /[.-]/.test(t)).length >= MIN_NAMED;

/**
 * Pages the site's own menu lists. A post is linked from page content; what a header or nav lists on other parts of the site,
 * or on itself and its neighbours (an app's side menu), is a section. Previous/next links do not count.
 */
export function menuPages(links: Array<{ from: string; to: string }>): Set<string> {
  const parentOf = (u: string) => {
    const path = templateOf(u).split('?')[0]!;
    return path.slice(0, path.lastIndexOf('/'));
  };
  const by = new Map<string, Set<string>>();
  for (const l of links) by.set(l.to, (by.get(l.to) ?? new Set()).add(l.from));
  const out = new Set<string>();
  for (const [to, from] of by) {
    const parent = parentOf(to);
    const outside = [...from].some((f) => parentOf(f) !== parent);
    if (outside || (from.has(to) && from.size >= 3)) out.add(to);
  }
  return out;
}

/**
 * The template of every page, once they were opened. Pages under one address (`/blog/…`) that are built the same are one
 * kind, even when there are only three; pages that are built differently, or that the menu lists (`/app/inbox`,
 * `/app/reports`), stay apart. `oneOf` are the user's own groups.
 */
export function groupPages(pages: PageLook[], fanout: number, oneOf: string[] = []): Map<string, string> {
  const out = new Map<string, string>();
  const rest = pages.filter((p) => {
    const own = oneOfPattern(p.url, oneOf);
    if (own) out.set(p.url, own);
    return !own;
  });
  const wide = assignTemplates(
    rest.map((p) => p.url),
    fanout,
  );
  // A unit is one address, or all addresses that share a placeholder (`/blog/:slug`).
  interface Unit {
    template: string;
    urls: string[];
    layout?: string[];
    menu: boolean;
  }
  const parents = new Map<string, { many: boolean; units: Map<string, Unit> }>();
  for (const p of rest) {
    const template = templateOf(p.url);
    out.set(p.url, wide.get(p.url)!);
    const [path, query] = template.split('?') as [string, string | undefined];
    const parent = path.slice(0, path.lastIndexOf('/'));
    if (query || isTopLevel(parent)) continue;
    const g = parents.get(parent) ?? { many: false, units: new Map<string, Unit>() };
    parents.set(parent, g);
    if (wide.get(p.url) !== template) g.many = true;
    const u = g.units.get(template) ?? { template, urls: [], menu: false };
    g.units.set(template, u);
    u.urls.push(p.url);
    if (p.layout && !u.layout && tells(p.layout)) u.layout = p.layout;
    // One post in the menu does not make all of `/blog/:slug` menu pages.
    if (p.menu && !/\/:[a-z]+$/.test(template)) u.menu = true;
  }
  for (const [parent, { many, units }] of parents) {
    const kinds: Unit[][] = [];
    for (const u of units.values()) {
      if (!u.layout) continue;
      const need = many && !u.menu ? ALIKE.many : ALIKE.few;
      const kind =
        u.menu && !many
          ? undefined
          : kinds.find((k) => k[0]!.menu === u.menu && alike(k[0]!.layout!, u.layout!) >= need);
      if (kind) kind.push(u);
      else kinds.push([u]);
    }
    const size = (k: Unit[]) => k.reduce((n, u) => n + u.urls.length, 0);
    let named = 0;
    for (const kind of kinds.sort((a, b) => size(b) - size(a))) {
      const group = kind.length > 1 && size(kind) >= MIN_GROUP;
      if (group) named++;
      const name = `${parent}/:item${named > 1 ? `?layout-${named}` : ''}`;
      for (const u of kind) for (const url of u.urls) out.set(url, group ? name : u.template);
    }
  }
  return out;
}
