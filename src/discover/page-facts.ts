import type { AnchorFact, PageSignals, Region } from '../structure/types.js';

export interface PageFacts {
  links: string[];
  title: string;
  tokens: string[];
  /** What the page's own content is built of: each kind of element once. Pages of one kind share most of it. */
  layout: string[];
  media: string[];
  crossOriginSheets: string[];
  nextBuildId: string | null;
  anchors: AnchorFact[];
  signals: PageSignals;
}

/** Runs in the page. Self-contained. */
export function collectPageFacts(maxDepth: number): PageFacts {
  const links = new Set<string>();
  // A same-page `#x` whose target exists is an in-page anchor, not a view: drop the fragment.
  const here = location.origin + location.pathname + location.search;
  const resolve = (v: string): string => {
    const u = new URL(v, location.href);
    if (u.hash && u.origin + u.pathname + u.search === here) {
      let id = u.hash.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        /* keep raw */
      }
      if (document.getElementById(id) || document.getElementsByName(id).length) u.hash = '';
    }
    return u.href;
  };
  const push = (v: string | null | undefined) => {
    if (!v) return;
    try {
      links.add(resolve(v));
    } catch {
      /* ignore */
    }
  };
  document.querySelectorAll('a[href], area[href]').forEach((a) => push(a.getAttribute('href')));
  document
    .querySelectorAll('[data-href], [data-url], [routerlink], [ng-reflect-router-link]')
    .forEach((el) =>
      push(
        el.getAttribute('data-href') ??
          el.getAttribute('data-url') ??
          el.getAttribute('routerlink') ??
          el.getAttribute('ng-reflect-router-link'),
      ),
    );

  const tokens: string[] = [];
  const walk = (el: Element, depth: number, path: string) => {
    if (depth > maxDepth) return;
    if (getComputedStyle(el).display === 'none') return;
    const p = `${path}>${el.tagName.toLowerCase()}`;
    tokens.push(p);
    for (const c of Array.from(el.children)) walk(c, depth + 1, p);
  };
  if (document.body) walk(document.body, 0, '');

  // Plain text tags say what an article is about, not how the page is built.
  const prose =
    /^(p|h[2-6]|ul|ol|li|dl|dt|dd|a|strong|em|b|i|u|s|br|hr|img|picture|source|figure|figcaption|blockquote|q|cite|code|pre|span|small|sup|sub|mark|time|table|thead|tbody|tr|td|th|script|style|noscript|template|link|meta)$/;
  const layout = new Set<string>();
  let looked = 0;
  const look = (el: Element) => {
    if (looked++ > 5000) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'nav' || tag === 'footer' || (tag === 'header' && !el.closest('main, article, section')))
      return;
    const classes = [...el.classList]
      .map((c) => c.replace(/\d+/g, '#'))
      .sort()
      .slice(0, 4);
    if (classes.length || !prose.test(tag)) layout.add([tag, ...classes].join('.').slice(0, 120));
    if (tag !== 'svg') for (const c of Array.from(el.children)) look(c);
  };
  if (document.body) for (const c of Array.from(document.body.children)) look(c);

  const media: string[] = [];
  const crossOriginSheets: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSMediaRule) media.push(r.conditionText);
      if ('cssRules' in r && (r as CSSGroupingRule).cssRules) visit((r as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      if (sheet.href) crossOriginSheets.push(sheet.href);
    }
  }
  const regionOf = (el: Element): Region => {
    let nav = false;
    let header = false;
    let aside = false;
    let main = false;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      const role = e.getAttribute('role');
      if (tag === 'footer' || role === 'contentinfo') return 'footer';
      nav ||= tag === 'nav' || role === 'navigation';
      header ||= tag === 'header' || role === 'banner';
      aside ||= tag === 'aside' || role === 'complementary';
      main ||= tag === 'main' || role === 'main';
    }
    return nav ? 'nav' : header ? 'header' : aside ? 'aside' : main ? 'main' : 'body';
  };
  const anchors: AnchorFact[] = [];
  for (const a of Array.from(document.querySelectorAll('a[href]'))) {
    if (anchors.length >= 400) break;
    let href: string;
    try {
      href = resolve(a.getAttribute('href')!);
    } catch {
      continue;
    }
    const cls = (a.getAttribute('class') ?? '').toLowerCase();
    anchors.push({
      href,
      region: regionOf(a),
      cta: a.getAttribute('role') === 'button' || /\b(btn|button|cta)\b/.test(cls),
      text: (a.getAttribute('aria-label') ?? (a as HTMLElement).innerText ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60),
    });
  }
  const jsonLd: string[] = [];
  const walkLd = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walkLd);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const t = o['@type'];
    if (typeof t === 'string') jsonLd.push(t);
    else if (Array.isArray(t)) t.forEach((x) => typeof x === 'string' && jsonLd.push(x));
    if (o['@graph']) walkLd(o['@graph']);
  };
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      walkLd(JSON.parse(s.textContent ?? ''));
    } catch {
      /* ignore */
    }
  });
  const text = (document.body?.innerText ?? '').slice(0, 200_000);
  const prices = (
    text.match(
      /(?:[$€£¥₹]|\b(?:USD|EUR|GBP|SAR|AED|MAD|TND)\b)\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$€£]|\b(?:USD|EUR|GBP|SAR|AED|MAD|TND|DT)\b)/g,
    ) ?? []
  ).length;
  const signals: PageSignals = {
    // Visible only: single-page apps keep a hidden sign-in form in every view.
    password: [...document.querySelectorAll('input[type="password"]')].some(
      (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
    ),
    email: !!document.querySelector('input[type="email"]'),
    search: !!document.querySelector('input[type="search"], [role="search"], form[action*="search" i]'),
    product: jsonLd.includes('Product') || !!document.querySelector('[itemtype*="schema.org/Product"]'),
    article:
      jsonLd.some((t) => /Article|BlogPosting|NewsArticle/.test(t)) ||
      document.querySelectorAll('article').length === 1,
    table: !!document.querySelector('table, [role="grid"]'),
    forms: document.querySelectorAll('form').length,
    inputs: document.querySelectorAll('input:not([type="hidden"]), select, textarea').length,
    prices: Math.min(prices, 999),
    h1: (document.querySelector('h1')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
    jsonLd: [...new Set(jsonLd)].slice(0, 20),
  };
  const next = (window as unknown as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__;
  return {
    links: [...links],
    title: document.title.slice(0, 120),
    tokens,
    layout: [...layout],
    media,
    crossOriginSheets,
    nextBuildId: next?.buildId ?? null,
    anchors,
    signals,
  };
}
