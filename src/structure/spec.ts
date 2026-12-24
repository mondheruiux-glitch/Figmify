import type { ScreenFacts } from '../capture/page-screen-facts.js';
import type { Step } from '../interactions/manifest.js';
import { routePath } from '../url/normalize.js';

export type Link = { type: 'URL' | 'NODE'; value: string };
export type SpecLine = { text: string; link?: Link };
export type SpecRow =
  { label: string; lines: SpecLine[]; lead?: boolean } | { label: string; swatches: string[] };
export type Via = 'nav' | 'header' | 'footer' | 'cta' | 'link';
export interface Neighbor {
  code: string;
  title: string;
  nodeId: string | null;
  via: Via;
}
export interface SpecContext {
  code: string;
  title: string;
  url: string;
  area: string;
  role: string;
  template: string;
  templateCount: number;
  templateCaptured: number;
  sizes: string[];
  breakpoints: number[] | null;
  states: Array<{ name: string; nodeId: string | null }>;
  inbound: Neighbor[];
  outbound: Neighbor[];
  facts: ScreenFacts | null;
  capturedAt: string;
  incomplete: { placeholders: number; skeletons: number; hiddenContent: number } | null;
  /** Dense decorative blocks turned into one image to keep the capture small. */
  flattened?: number;
  /** How much of the screen is linked to Figma variables and styles (the bind step), with the tokens sheet. */
  design?: { bound: number; total: number; sheet: string | null } | null;
  /** Names of the UI kit sets this route uses (from the kit, never page text). */
  kit?: string[];
  note: string | null;
  status: string;
}

/** What each kind of page is for, in plain words. Role comes from URL patterns, never from page text. */
export const ROLE_PURPOSE: Record<string, string> = {
  home: 'Home page. The first screen visitors see: it introduces the site and sends them to the main areas.',
  listing: 'List page. Shows many items to browse, filter or compare before opening one.',
  product: 'Product page. One item in detail: description, price and the action to buy or request it.',
  article: 'Article page. One piece of content to read, with its title, body and related links.',
  pricing: 'Pricing page. Compares plans or prices and leads to sign-up or contact.',
  auth: 'Sign-in or sign-up screen. Lets a visitor log in or create an account.',
  cart: 'Cart. Shows what the visitor chose so far and leads to checkout.',
  checkout: 'Checkout. Collects details and payment to complete an order.',
  search: 'Search. Takes a query and shows matching results.',
  contact: 'Contact or support page. Tells visitors how to reach the team or get help.',
  legal: 'Legal page. Terms, privacy or policy text.',
  about: 'About page. Explains who is behind the site and what it stands for.',
  docs: 'Documentation page. Explains how to use the product.',
  dashboard: 'Dashboard. An overview of the signed-in user’s data and shortcuts.',
  settings: 'Settings. Lets the user change preferences.',
  account: 'Account page. The user’s profile, orders or billing.',
  form: 'Form page. Collects information from the visitor.',
  error: 'Error page. Shown when a page is missing or something went wrong.',
  content: 'Content page. Presents information about one topic of the site.',
};

const VIA: Record<Via, string> = {
  nav: 'header nav',
  header: 'header',
  footer: 'footer',
  cta: 'button',
  link: 'link',
};

/** Website text is data: strip control characters, collapse whitespace, cap length. */
export const clean = (s: string, n = 80) =>
  s
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

export const viaOf = (e: { region: string; cta: boolean }): Via =>
  e.cta
    ? 'cta'
    : e.region === 'nav'
      ? 'nav'
      : e.region === 'header'
        ? 'header'
        : e.region === 'footer'
          ? 'footer'
          : 'link';
export const viaLabel = (v: Via) => VIA[v];

export const frameName = (code: string, title: string, size: string, state: string) =>
  `${code} ${clean(title, 40)} / ${size} / ${state ? clean(state, 30) : 'Default'}`;

/** Link rectangles (document px) → hotspot boxes in the captured frame, deduplicated. */
/**
 * Breakpoints as a designer reads them: `max-width: 640px` and `min-width: 641px` are one change, so a width
 * one pixel above another is dropped.
 */
export function layoutBreakpoints(widths: number[] | null | undefined): number[] {
  const sorted = [...new Set(widths ?? [])].sort((a, b) => a - b);
  return sorted.filter((w) => !sorted.includes(w - 1));
}

export function hotspotsFor(
  facts: ScreenFacts,
  frameWidth: number,
  resolveTarget: (href: string) => string | null,
  limit: number,
): Array<{ x: number; y: number; w: number; h: number; to: string; label: string }> {
  const k = frameWidth / Math.max(facts.docW, 1);
  const out: Array<{ x: number; y: number; w: number; h: number; to: string; label: string }> = [];
  const seen = new Set<string>();
  for (const l of facts.links) {
    const to = resolveTarget(l.href);
    if (!to) continue;
    const box = {
      x: Math.round(l.x * k),
      y: Math.round(l.y * k),
      w: Math.round(l.w * k),
      h: Math.round(l.h * k),
    };
    const key = `${box.x},${box.y},${box.w},${box.h}`;
    if (seen.has(key) || box.w < 2 || box.h < 2) continue;
    // A link outside the frame sits in a closed drawer or an off-screen menu: a hotspot there would point at nothing.
    if (box.x < 0 || box.y < 0 || box.x + box.w > frameWidth) continue;
    seen.add(key);
    out.push({ ...box, to, label: clean(routePath(l.href), 60) });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Hotspots for controls that are not links: a button that opens a screen or a state. `targets` maps the control's
 * CSS key to the frame it leads to and a label; only controls whose box was recorded on this screen get one.
 */
export function triggerHotspots(
  facts: ScreenFacts,
  frameWidth: number,
  targets: Map<string, { to: string; label: string }>,
): Array<{ x: number; y: number; w: number; h: number; to: string; label: string }> {
  const k = frameWidth / Math.max(facts.docW, 1);
  const out: Array<{ x: number; y: number; w: number; h: number; to: string; label: string }> = [];
  for (const t of facts.triggers ?? []) {
    const hit = targets.get(t.key);
    if (!hit) continue;
    const box = {
      x: Math.round(t.x * k),
      y: Math.round(t.y * k),
      w: Math.round(t.w * k),
      h: Math.round(t.h * k),
    };
    if (box.w < 2 || box.h < 2 || box.x < 0 || box.y < 0 || box.x + box.w > frameWidth) continue;
    out.push({ ...box, ...hit });
  }
  return out;
}

const neighbor = (n: Neighbor): SpecLine => ({
  text: `${n.code} ${clean(n.title, 40)} · ${VIA[n.via]}`,
  ...(n.nodeId ? { link: { type: 'NODE' as const, value: n.nodeId } } : {}),
});

/** Plain-language summary of one screen: its purpose, headline, sections and what it contains. */
/** Shorten at a word boundary with an ellipsis, so a cut heading never ends mid-word. */
const short = (s: string, n: number) => {
  const t = clean(s, 200);
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n / 2))}…`;
};

export function describeScreen(c: SpecContext): SpecLine[] {
  const lines: SpecLine[] = [{ text: ROLE_PURPOSE[c.role] ?? ROLE_PURPOSE.content! }];
  const f = c.facts;
  if (!f) return lines;
  const h1 = f.headings.find((h) => h.level === 1)?.text;
  if (h1) lines.push({ text: `Headline: “${short(h1, 90)}”` });
  const sections = f.headings
    .filter((h) => h.level === 2 || h.level === 3)
    .map((h) => short(h.text, 40))
    .filter(Boolean);
  if (sections.length) lines.push({ text: `Sections: ${[...new Set(sections)].slice(0, 6).join(' · ')}` });
  const has: string[] = [];
  if (f.forms.length) has.push(`${f.forms.length} ${f.forms.length === 1 ? 'form' : 'forms'}`);
  if (f.buttons) has.push(`${f.buttons} ${f.buttons === 1 ? 'button' : 'buttons'}`);
  if (f.images) has.push(`${f.images} ${f.images === 1 ? 'image' : 'images'}`);
  if (f.links.length) has.push(`${f.links.length} ${f.links.length === 1 ? 'link' : 'links'}`);
  if (has.length) lines.push({ text: `Contains: ${has.join(', ')}` });
  const next = c.outbound.filter((n) => n.via === 'cta').slice(0, 3);
  if (next.length)
    lines.push({ text: `Main actions lead to: ${next.map((n) => clean(n.title, 30)).join(' · ')}` });
  return lines;
}

/** The rows of a screen's spec card, in reading order. Empty rows are left out. */
export function specRows(c: SpecContext): SpecRow[] {
  const rows: SpecRow[] = [];
  const push = (label: string, lines: SpecLine[]) => {
    if (lines.length) rows.push({ label, lines });
  };
  const lead = describeScreen(c);
  if (lead.length) rows.push({ label: 'What is this screen', lines: lead, lead: true });
  push('URL', [{ text: c.url, link: { type: 'URL', value: c.url } }]);
  push('Area and role', [{ text: `${c.area} · ${c.role}` }]);
  push('Template', [
    {
      text:
        c.templateCount > 1
          ? `${c.template} · ${c.templateCount} pages share it, ${c.templateCaptured} captured`
          : c.template,
    },
  ]);
  push('Sizes', [{ text: c.sizes.join(' · ') }]);
  push(
    'States',
    c.states.map((s) => ({
      text: clean(s.name, 40),
      ...(s.nodeId ? { link: { type: 'NODE' as const, value: s.nodeId } } : {}),
    })),
  );
  push('Reached from', c.inbound.slice(0, 6).map(neighbor));
  push('Leads to', c.outbound.slice(0, 8).map(neighbor));
  if (c.breakpoints?.length) push('Breakpoints', [{ text: c.breakpoints.map((b) => `${b}px`).join(' · ') }]);
  const f = c.facts;
  if (f) {
    push(
      'Forms',
      f.forms.map((x, i) => ({
        text: `Form ${i + 1}: ${x.fields} fields (${x.types.join(', ')}), ${x.required} required`,
      })),
    );
    push(
      'Headings',
      f.headings.slice(0, 6).map((h) => ({ text: `H${h.level} ${clean(h.text, 60)}` })),
    );
    if (f.fonts.length)
      push('Fonts', [
        { text: f.fonts.map((x) => `${clean(x.family, 30)} ${Math.round(x.share * 100)}%`).join(' · ') },
      ]);
    if (f.colors.length) rows.push({ label: 'Colors', swatches: f.colors.map((x) => x.hex) });
    push('Accessibility', [
      ...(f.images ? [{ text: `${f.imagesNoAlt} of ${f.images} images without alt text` }] : []),
      { text: `Landmarks: ${f.landmarks.join(', ') || 'none'}` },
    ]);
  }
  if (c.note) push('Dev note', [{ text: clean(c.note, 200) }]);
  const inc = c.incomplete;
  const incomplete = inc && (inc.placeholders || inc.skeletons || inc.hiddenContent);
  if (c.design && c.design.total > 0)
    push('Design tokens', [
      {
        text: `${Math.round((c.design.bound / c.design.total) * 100)}% of colours, text, spacing and radii on this page are linked to variables and styles (${c.design.bound} of ${c.design.total}).`,
      },
      ...(c.design.sheet
        ? [{ text: 'Open the Design tokens page', link: { type: 'NODE' as const, value: c.design.sheet } }]
        : []),
    ]);
  if (c.kit?.length)
    push('UI kit', [
      {
        text: `Uses ${c.kit.slice(0, 6).join(', ')}${c.kit.length > 6 ? ` and ${c.kit.length - 6} more` : ''}. See the Components page.`,
      },
    ]);
  push('Capture', [
    { text: `${c.status} · ${c.capturedAt}` },
    ...(incomplete
      ? [
          {
            text: `Possibly incomplete: ${inc.placeholders} empty blocks, ${inc.skeletons} loaders, ${inc.hiddenContent} hidden`,
          },
        ]
      : []),
    ...(c.flattened
      ? [
          {
            text: `${c.flattened} decorative ${c.flattened === 1 ? 'block is a flat image' : 'blocks are flat images'}, not layers`,
          },
        ]
      : []),
  ]);
  return rows;
}

/** "click 'Menu' → press Escape". Locator names only, never other page text. */
export function describeSteps(steps: Step[]): string {
  const name = (l: unknown) => {
    const o = (l ?? {}) as Record<string, unknown>;
    return clean(String(o.name ?? o.label ?? o.text ?? o.testId ?? 'element'), 30);
  };
  const parts = steps.slice(0, 5).map((s) => {
    const [k, v] = Object.entries(s)[0] ?? ['step', null];
    if (k === 'click' || k === 'hover' || k === 'check' || k === 'scrollTo') return `${k} '${name(v)}'`;
    if (k === 'press') return `press ${String(v)}`;
    if (k === 'fill' || k === 'select') return `${k} '${name((v as { target: unknown }).target)}'`;
    return k;
  });
  return parts.join(' → ') || 'no steps';
}
