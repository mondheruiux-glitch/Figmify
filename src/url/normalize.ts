const TRACKING = [
  /^utm_/i,
  /^(gclid|gbraid|wbraid|dclid|fbclid|msclkid|yclid|twclid|ttclid|igshid|li_fat_id|mc_cid|mc_eid|_ga|_gl|_hsenc|_hsmi|_ke|ref_src|spm|vero_id|oly_anon_id|oly_enc_id|wickedid|mkt_tok|srsltid)$/i,
];

export function normalizeUrl(
  raw: string,
  base: string,
  opts: { hashRouting: boolean | 'auto' },
): { canonical: string; fetchUrl: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.username = '';
  u.password = '';
  const keepHash = opts.hashRouting !== false && isHashRoute(u.hash);
  if (!keepHash) u.hash = '';
  const kept = [...u.searchParams]
    .filter(([k]) => !TRACKING.some((r) => r.test(k)))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  u.search = '';
  for (const [k, v] of kept) u.searchParams.append(k, v);
  u.pathname = u.pathname.replace(/\/{2,}/g, '/');
  const fetchUrl = u.toString();
  u.pathname = u.pathname.replace(/\/index\.html?$/i, '/');
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
  return { canonical: u.toString(), fetchUrl };
}

/** `#/a`, `#!/a`, or a word path such as `#live-tv` or `#explore/films`: a client-side view, not a text fragment. */
export function isHashRoute(hash: string): boolean {
  return /^#!?\/./.test(hash) || /^#[A-Za-z][\w-]*(\/[\w.~-]+)*\/?$/.test(hash);
}

/** The route's path for names and grouping: a kept hash view counts as a path (`/#explore/films` → `/explore/films`). */
export function routePath(url: string): string {
  const u = new URL(url);
  if (!isHashRoute(u.hash)) return u.pathname;
  const segs = [...u.pathname.split('/'), ...u.hash.replace(/^#!?\/?/, '').split('/')].filter(Boolean);
  return '/' + segs.join('/');
}
