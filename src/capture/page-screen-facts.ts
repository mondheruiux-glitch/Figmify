import type { UiFacts } from '../design/kit-types.js';
import type { Region } from '../structure/types.js';

export interface ScreenLink {
  href: string;
  x: number;
  y: number;
  w: number;
  h: number;
  region: Region;
}
export interface ScreenFacts {
  docW: number;
  docH: number;
  links: ScreenLink[];
  headings: Array<{ level: number; text: string }>;
  landmarks: string[];
  forms: Array<{ fields: number; types: string[]; required: number }>;
  fonts: Array<{ family: string; share: number }>;
  colors: Array<{ hex: string; share: number }>;
  images: number;
  imagesNoAlt: number;
  buttons: number;
  /** Custom properties declared on :root, with colours as hex and lengths as px. */
  cssVars: Array<{ name: string; value: string }>;
  /** Boxes of the controls named in `max.keys` (click edges, state openers), for prototype links. */
  triggers?: Array<{ key: string; x: number; y: number; w: number; h: number }>;
  /** UI kit facts; only collected when design.kit is on. */
  ui?: UiFacts | null;
}

/** Runs in the page right before capture. Self-contained. Reads layout once; never scrolls. */
export function collectScreenFacts(max: { links: number; elements: number; keys?: string[] }): ScreenFacts {
  const doc = document.documentElement;
  const sx = window.scrollX;
  const sy = window.scrollY;
  const clean = (s: string | null | undefined) =>
    (s ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  const shown = (el: Element) => {
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
  };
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

  const links: ScreenLink[] = [];
  const seen = new Set<string>();
  for (const a of Array.from(document.querySelectorAll('a[href]'))) {
    if (links.length >= max.links) break;
    const r = a.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !shown(a)) continue;
    let href: string;
    try {
      href = new URL(a.getAttribute('href')!, location.href).href;
    } catch {
      continue;
    }
    const box = {
      x: Math.round(r.left + sx),
      y: Math.round(r.top + sy),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
    const key = `${href}|${box.x}|${box.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ href, ...box, region: regionOf(a) });
  }

  const triggers: Array<{ key: string; x: number; y: number; w: number; h: number }> = [];
  for (const key of (max.keys ?? []).slice(0, 60)) {
    let el: Element | null = null;
    try {
      el = document.querySelector(key);
    } catch {
      continue;
    }
    if (!el || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    triggers.push({
      key,
      x: Math.round(r.left + sx),
      y: Math.round(r.top + sy),
      w: Math.round(r.width),
      h: Math.round(r.height),
    });
  }

  const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
    .filter(shown)
    .slice(0, 12)
    .map((h) => ({ level: Number(h.tagName[1]), text: clean(h.textContent) }))
    .filter((h) => h.text);

  const landmarkSelectors: Array<[string, string]> = [
    ['header', 'header, [role="banner"]'],
    ['nav', 'nav, [role="navigation"]'],
    ['main', 'main, [role="main"]'],
    ['aside', 'aside, [role="complementary"]'],
    ['footer', 'footer, [role="contentinfo"]'],
    ['search', '[role="search"]'],
  ];
  const landmarks = landmarkSelectors.filter(([, sel]) => document.querySelector(sel)).map(([n]) => n);

  const forms = Array.from(document.querySelectorAll('form'))
    .filter(shown)
    .slice(0, 6)
    .map((f) => {
      const fields = Array.from(f.querySelectorAll('input:not([type="hidden"]), select, textarea'));
      return {
        fields: fields.length,
        types: [
          ...new Set(fields.map((x) => (x.getAttribute('type') ?? x.tagName.toLowerCase()).toLowerCase())),
        ],
        required: fields.filter(
          (x) => x.hasAttribute('required') || x.getAttribute('aria-required') === 'true',
        ).length,
      };
    });

  const toHex = (c: string) => {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
    return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  };
  const fontCount = new Map<string, number>();
  const colorCount = new Map<string, number>();
  let texts = 0;
  let colorsSeen = 0;
  const all = document.body ? Array.from(document.body.getElementsByTagName('*')) : [];
  for (let i = 0; i < all.length && i < max.elements; i++) {
    const el = all[i]!;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (hasText) {
      texts++;
      const fam = cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim();
      fontCount.set(fam, (fontCount.get(fam) ?? 0) + 1);
      const c = toHex(cs.color);
      if (c) {
        colorCount.set(c, (colorCount.get(c) ?? 0) + 1);
        colorsSeen++;
      }
    }
    const bg = toHex(cs.backgroundColor);
    if (bg) {
      colorCount.set(bg, (colorCount.get(bg) ?? 0) + 1);
      colorsSeen++;
    }
  }
  const top = (m: Map<string, number>, total: number, n: number) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => [k, Math.round((v / Math.max(total, 1)) * 100) / 100] as const);

  const cssVars: Array<{ name: string; value: string }> = [];
  const names = new Set<string>();
  const aliases = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet
    }
    for (const rule of Array.from(rules)) {
      const sr = rule as CSSStyleRule;
      if (!sr.style || !/(^|,)\s*(:root|html)\s*(,|$)/.test(sr.selectorText ?? '')) continue;
      for (let i = 0; i < sr.style.length; i++) {
        const n = sr.style[i]!;
        if (!n.startsWith('--')) continue;
        names.add(n);
        if (sr.style.getPropertyValue(n).includes('var(')) aliases.add(n); // the source variable is listed itself
      }
    }
  }
  if (names.size && document.body) {
    const probe = document.createElement('div');
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const rootStyle = getComputedStyle(doc);
    for (const name of Array.from(names).slice(0, 400)) {
      if (cssVars.length >= 200) break;
      if (aliases.has(name)) continue;
      const raw = rootStyle.getPropertyValue(name).trim();
      if (!raw || raw.length > 60 || /url\(|gradient|var\(/.test(raw)) continue;
      if (/^-?[\d.]+(px|rem)$/.test(raw)) {
        const px = raw.endsWith('rem') ? parseFloat(raw) * parseFloat(rootStyle.fontSize) : parseFloat(raw);
        cssVars.push({ name, value: `${Math.round(px * 100) / 100}px` });
        continue;
      }
      probe.style.color = '';
      probe.style.color = raw;
      if (!probe.style.color) continue; // not a colour
      const c = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(getComputedStyle(probe).color);
      if (c)
        cssVars.push({
          name,
          value: '#' + [c[1], c[2], c[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join(''),
        });
    }
    probe.remove();
  }

  const imgs = Array.from(document.images);
  return {
    docW: Math.max(doc.scrollWidth, doc.clientWidth),
    docH: Math.max(doc.scrollHeight, doc.clientHeight),
    links,
    ...(triggers.length ? { triggers } : {}),
    headings,
    landmarks,
    forms,
    fonts: top(fontCount, texts, 6).map(([family, share]) => ({ family, share })),
    colors: top(colorCount, colorsSeen, 8).map(([hex, share]) => ({ hex, share })),
    images: imgs.length,
    imagesNoAlt: imgs.filter((i) => !i.hasAttribute('alt')).length,
    buttons: document.querySelectorAll('button, [role="button"], input[type="submit"]').length,
    cssVars,
  };
}
