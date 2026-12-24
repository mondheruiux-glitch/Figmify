import { hslOf, hueFamily } from './colors.js';
import { auditSet, type A11yEntry } from './a11y.js';
import { CATALOG, SECTIONS, entryFor } from './catalog.js';
import { docCard } from './docs.js';
import { pickSurface, type Palette } from './contrast.js';
import {
  CATEGORIES,
  KitSchema,
  type Category,
  type Kit,
  type KitDropped,
  type KitSet,
  type KitVariant,
  type UiEl,
  type UiFacts,
  UI_KINDS,
  type UiKind,
  type UiState,
} from './kit-types.js';

export interface KitScreen {
  jobId: string;
  frameId: string;
  viewport: string;
  stateKey: string | null;
  ui: UiFacts;
}
interface Item {
  el: UiEl;
  s: KitScreen;
}

const PROP_ORDER = [
  'Type',
  'Size',
  'Breakpoint',
  'Menu',
  'Selected',
  'Checked',
  'Content',
  'Style',
  'Surface',
  'State',
];
// A state counts as a variant only when the site's CSS changes how the component looks in it.
const VISIBLE_DELTA = ['bg', 'fg', 'border', 'borderW', 'outline', 'underline'];
const STATE_LABEL: Record<UiState, string> = { hover: 'Hover', focus: 'Focus', pressed: 'Pressed' };
const MAX_USES = 200;

const CATEGORY_OF: Record<UiKind, Category> = {
  navbar: 'Navigation',
  'nav-item': 'Navigation',
  button: 'Buttons',
  link: 'Links',
  input: 'Forms',
  select: 'Forms',
  textarea: 'Forms',
  checkbox: 'Forms',
  radio: 'Forms',
  switch: 'Forms',
  tab: 'Tabs',
  badge: 'Badges',
  card: 'Cards',
  footer: 'Footer',
  // Kinds added by Plan 10. Their page section comes from the catalog; this is only the older grouping.
  sidebar: 'Navigation',
  breadcrumb: 'Navigation',
  pagination: 'Navigation',
  'menu-toggle': 'Navigation',
  menu: 'Navigation',
  table: 'Cards',
  list: 'Cards',
  tag: 'Badges',
  avatar: 'Badges',
  progress: 'Badges',
  stat: 'Badges',
  alert: 'Cards',
  tooltip: 'Cards',
  skeleton: 'Cards',
  empty: 'Cards',
  accordion: 'Cards',
  dialog: 'Cards',
  drawer: 'Cards',
  popover: 'Cards',
};
const NAME_OF: Partial<Record<UiKind, string>> = {
  navbar: 'Navigation / Bar',
  'nav-item': 'Navigation / Item',
  button: 'Button',
  link: 'Link',
  input: 'Input',
  select: 'Select',
  textarea: 'Textarea',
  checkbox: 'Checkbox',
  radio: 'Radio',
  switch: 'Switch',
  tab: 'Tab',
  badge: 'Badge',
  footer: 'Footer',
};

const vpLabel = (viewport: string) => {
  const w = viewport.trim().split(/\s+/)[0] ?? 'Screen';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
};
export const variantKey = (props: Record<string, string>) =>
  PROP_ORDER.filter((k) => props[k] !== undefined)
    .map((k) => `${k}=${props[k]}`)
    .join(', ');

const counts = <T>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
};
const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

const hueName = (hex: string) => {
  const h = hslOf(hex);
  if (h.s < 0.15) return h.l > 0.85 ? 'Light' : h.l < 0.2 ? 'Dark' : 'Neutral';
  const f = hueFamily(h.h);
  return f.charAt(0).toUpperCase() + f.slice(1);
};

function propsOf(
  kind: UiKind,
  it: Item,
  ctx: { primaryBg: string | null; content: boolean; modern: boolean },
): Record<string, string> {
  const { el, s } = it;
  switch (kind) {
    case 'button': {
      // With catalog names the type (Primary, Secondary…) is in the component's name, so only the size varies.
      if (ctx.modern) return { Size: el.style.h <= 34 ? 'Small' : el.style.h <= 46 ? 'Medium' : 'Large' };
      const type =
        el.style.bg !== null && el.style.bg === ctx.primaryBg
          ? 'Primary'
          : el.style.bg !== null
            ? 'Secondary'
            : el.style.borderW > 0
              ? 'Outline'
              : 'Ghost';
      const size = el.style.h <= 34 ? 'Small' : el.style.h <= 46 ? 'Medium' : 'Large';
      return { Type: type, Size: size };
    }
    case 'input':
    case 'select':
    case 'textarea':
      return ctx.content ? { Content: el.flags.placeholder ? 'Placeholder' : 'Filled' } : {};
    case 'checkbox':
    case 'radio':
    case 'switch':
      return { Checked: el.flags.checked ? 'True' : 'False' };
    case 'tab':
      return { Selected: el.flags.selected ? 'True' : 'False' };
    case 'badge':
      return { Style: el.style.bg ? hueName(el.style.bg) : 'Default' };
    case 'footer':
      return { Breakpoint: vpLabel(s.viewport) };
    default:
      return {};
  }
}

const flagState = (el: UiEl): string =>
  el.flags.disabled ? 'Disabled' : el.flags.current ? 'Current' : 'Default';

interface Cx {
  /** True when the capture recorded traits, so components are named from the catalog. Older runs keep the old names. */
  modern: boolean;
  palette: Palette;
  drop: (kind: string, reason: KitDropped['reason']) => void;
}

/** True when the component's text cannot be seen against what is behind it on both surfaces. */
function isInvisible(el: UiEl, palette: Palette): boolean {
  const texts = el.style.textColors ?? [];
  if (!texts.length) return false;
  if (el.style.bg) return el.style.borderW === 0 && texts.every((t) => t.toLowerCase() === el.style.bg);
  const c = pickSurface({ bg: null, backdrop: el.style.backdrop, textColors: texts }, palette);
  return !c.readable && c.ratio < 2;
}

/** One set from the items of one kind (or one card group): buckets by props, then the states of each bucket. */
function buildSet(
  key: string,
  kind: UiKind,
  name: string,
  items: Item[],
  states: UiState[],
  statesOf: (g: string) => UiFacts['states'][string] | undefined,
  cx: Cx,
): KitSet | null {
  // A component whose text cannot be told apart from what is behind it shows nothing in a kit: leave it out.
  items = items.filter((i) => {
    if (!isInvisible(i.el, cx.palette)) return true;
    cx.drop(kind, 'invisible');
    return false;
  });
  if (!items.length) return null;
  const notes = new Set<string>();
  const nonDisabled = items.filter((i) => !i.el.flags.disabled);
  const primaryBg =
    kind === 'button'
      ? top(
          counts(
            nonDisabled.filter((i) => i.el.style.bg),
            (i) => i.el.style.bg!,
          ),
        )
      : null;
  const flags = new Set(items.map((i) => !!i.el.flags.placeholder));
  const ctx = { primaryBg, content: flags.size > 1, modern: cx.modern };
  const buckets = new Map<string, { props: Record<string, string>; items: Item[] }>();
  for (const it of items) {
    const props = propsOf(kind, it, ctx);
    const k = variantKey(props);
    const b = buckets.get(k) ?? { props, items: [] };
    b.items.push(it);
    buckets.set(k, b);
  }
  // Colour names can collide ("Green" twice): number them so variant keys stay unique.
  if (kind === 'badge') {
    const seen = new Map<string, string>();
    for (const [k, b] of [...buckets]) {
      const bg = b.items[0]!.el.style.bg ?? 'x';
      const base = b.props.Style!;
      const n = [...seen.values()].filter((v) => v === base).length;
      seen.set(bg + k, base);
      if (n > 0) {
        buckets.delete(k);
        b.props = { Style: `${base} ${n + 1}` };
        buckets.set(variantKey(b.props), b);
      }
    }
  }
  const variants: KitVariant[] = [];
  for (const b of buckets.values()) {
    const byState = new Map<string, Item[]>();
    for (const it of b.items) byState.set(flagState(it.el), [...(byState.get(flagState(it.el)) ?? []), it]);
    const mostUsedGroup = top(counts(b.items, (i) => i.el.group))!;
    const plain = byState.get('Default') ?? [];
    const rep = plain.find((i) => i.el.group === mostUsedGroup) ?? plain[0];
    const make = (state: string, it: Item, delta?: Record<string, unknown>, withUses = false): KitVariant => {
      const props = { ...b.props, State: state };
      return {
        key: variantKey(props),
        props,
        src: { frameId: it.s.frameId, box: it.el.box },
        ...(delta ? { delta } : {}),
        label: it.el.label || name,
        surface: pickSurface(
          { bg: it.el.style.bg, backdrop: it.el.style.backdrop, textColors: it.el.style.textColors },
          cx.palette,
        ).surface,
        ...(withUses
          ? {
              uses: (byState.get(state) ?? [])
                .slice(0, MAX_USES)
                .map((u) => ({ frameId: u.s.frameId, box: u.el.box, label: u.el.label })),
            }
          : {}),
      };
    };
    for (const st of ['Default', 'Current', 'Disabled']) {
      const list = byState.get(st);
      if (!list?.length) continue;
      const first = (st === 'Default' ? rep : undefined) ?? list[0]!;
      variants.push(make(st, first, undefined, true));
    }
    const hasPlainFlag = b.props.Selected === 'True' || b.props.Checked === 'True';
    if (rep && !hasPlainFlag) {
      const deltas = statesOf(rep.el.group) ?? {};
      for (const st of states) {
        const d = deltas[st];
        if (!d || !Object.keys(d).length) continue;
        if (!Object.keys(d).some((k) => VISIBLE_DELTA.includes(k))) {
          // Only the opacity changes: a variant would look the same as Default, so it is described instead.
          cx.drop(kind, 'opacity-only');
          if (typeof d.opacity === 'number')
            notes.add(`${STATE_LABEL[st]}: ${Math.round(d.opacity * 100)}% opacity.`);
          continue;
        }
        variants.push(make(STATE_LABEL[st], rep, d as Record<string, unknown>));
      }
    }
  }
  if (!variants.length) return null;
  // A set with variants on both surfaces gets a Surface property, so the kit can show a light row and a dark row.
  if (new Set(variants.map((v) => v.surface)).size > 1)
    for (const v of variants) {
      v.props = { ...v.props, Surface: v.surface ?? 'Light' };
      v.key = variantKey(v.props);
    }
  const shown = states.length ? "Hover, focus and pressed come from the site's CSS." : '';
  return {
    key,
    category: CATEGORY_OF[kind],
    name,
    description:
      `Used ${items.length} times on ${new Set(items.map((i) => i.s.jobId)).size} screens. ${shown} ${[...notes].join(' ')}`
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200),
    uses: items.length,
    screens: new Set(items.map((i) => i.s.jobId)).size,
    variants: variants.slice(0, 48),
  };
}

function navbarSet(items: Item[], screens: KitScreen[], cx: Cx): KitSet | null {
  if (!items.length) return null;
  const closedH = new Map<string, number>();
  for (const it of items)
    if (!it.s.stateKey)
      closedH.set(vpLabel(it.s.viewport), Math.min(closedH.get(vpLabel(it.s.viewport)) ?? 1e9, it.el.box.h));
  const variants = new Map<string, KitVariant>();
  for (const it of items) {
    const bp = vpLabel(it.s.viewport);
    let menu = 'Closed';
    if (it.s.stateKey) {
      const base = closedH.get(bp);
      if (base === undefined || it.el.box.h < base * 1.5) continue;
      menu = 'Open';
    }
    const props = { Breakpoint: bp, Menu: menu };
    const key = variantKey(props);
    if (variants.has(key)) continue;
    variants.set(key, {
      key,
      props,
      src: { frameId: it.s.frameId, box: it.el.box },
      label: 'Navigation',
      surface: pickSurface(
        { bg: it.el.style.bg, backdrop: it.el.style.backdrop, textColors: it.el.style.textColors },
        cx.palette,
      ).surface,
      uses: [],
    });
  }
  if (!variants.size) return null;
  const jobs = new Set(items.map((i) => i.s.jobId)).size;
  void screens;
  return {
    key: 'navbar',
    category: 'Navigation',
    name: NAME_OF.navbar!,
    description: `Used on ${jobs} screens.`,
    uses: items.length,
    screens: jobs,
    variants: [...variants.values()],
  };
}

const TEXTLESS: UiKind[] = ['checkbox', 'radio', 'switch', 'progress', 'avatar', 'skeleton'];
const STATE_NAME: Record<UiState, string> = { hover: 'Hover', focus: 'Focus', pressed: 'Pressed' };

/** The documentation card and accessibility findings of one set, from the elements it was built from. */
function withDocs(
  set: KitSet,
  kind: UiKind,
  items: Item[],
  statesOf: (g: string) => UiFacts['states'][string] | undefined,
): KitSet {
  const entry = CATALOG.find((c) => c.name === set.name) ?? entryFor(kind, items[0]?.el.traits ?? {});
  const entries: A11yEntry[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const { el } = it;
    const base = {
      kind,
      group: el.group,
      box: { w: el.box.w, h: el.box.h },
      hasText: !TEXTLESS.includes(kind) && !el.traits?.iconOnly,
      ...(el.traits?.iconOnly ? { iconOnly: true, named: !!el.label } : {}),
    };
    const state = flagState(el);
    const k = `${el.group}|${state}`;
    if (!seen.has(k) && seen.size < 24) {
      seen.add(k);
      entries.push({ ...base, variant: `State=${state}`, state, style: el.style });
    }
    // The states the site's CSS gives this group, once per group.
    const gk = `${el.group}|states`;
    if (state === 'Default' && !seen.has(gk)) {
      seen.add(gk);
      const deltas = statesOf(el.group) ?? {};
      for (const st of ['hover', 'focus', 'pressed'] as UiState[]) {
        const d = deltas[st];
        if (d && Object.keys(d).length && entries.length < 40)
          entries.push({
            ...base,
            variant: `State=${STATE_NAME[st]}`,
            state: STATE_NAME[st],
            style: { ...el.style, ...d },
            delta: d,
          });
      }
    }
  }
  const issues = auditSet(set.name, entries)
    .slice(0, 12)
    .map(({ set: _s, ...i }) => i);
  const traits = items.map((i) => i.el.traits).filter((t) => !!t);
  const bools = [
    ...(traits.some((t) => t!.iconPos === 'leading' || t!.iconPos === 'both') ? ['Leading Icon'] : []),
    ...(traits.some((t) => t!.iconPos === 'trailing' || t!.iconPos === 'both') ? ['Trailing Icon'] : []),
  ];
  const rep = items.find((i) => flagState(i.el) === 'Default') ?? items[0];
  const doc = docCard(
    {
      name: set.name,
      category: set.category,
      variants: set.variants,
      uses: set.uses,
      screens: set.screens,
      bools,
      ...(rep ? { style: rep.el.style } : {}),
      issues,
    },
    entry,
  );
  const title = SECTIONS.find((x) => x.id === entry.section)?.title ?? '';
  const st = rep?.el.style;
  return {
    ...set,
    page: `${entry.section} · ${title}`,
    doc,
    a11y: issues,
    ...(st ? { fid: { h: st.h, radius: st.radius, size: st.size, bg: st.bg ?? null } } : {}),
  };
}

const DEFAULT_PALETTE: Palette = { light: '#ffffff', dark: '#000000' };
const near = (a: number, b: number, tol = 4) => Math.abs(a - b) <= tol;

export function deriveKit(
  screens: KitScreen[],
  o: { maxSets: number; states: UiState[]; palette?: Palette },
): Kit {
  const palette = o.palette ?? DEFAULT_PALETTE;
  const dropped = new Map<string, { kind: string; reason: KitDropped['reason']; count: number }>();
  const drop = (kind: string, reason: KitDropped['reason']) => {
    const k = `${kind}|${reason}`;
    const d = dropped.get(k) ?? { kind, reason, count: 0 };
    d.count++;
    dropped.set(k, d);
  };
  const cx: Cx = { palette, drop, modern: false };
  // Left out: boxes under 6 px (screen-reader text, spacers), a "button" that is a link card or banner (taller than
  // 64 px, wider than 360 px or with a sentence for a label), and a "card" shaped like a pill (that is a badge).
  const notControl = (el: UiEl) =>
    el.box.w < 6 ||
    el.box.h < 6 ||
    (el.kind === 'button' && (el.box.h > 64 || el.box.w > 360 || el.label.length > 32)) ||
    (el.kind === 'card' && el.box.h < 48 && el.style.radius >= 9999);
  const all: Item[] = [];
  for (const s of screens)
    for (const el of s.ui.els) {
      if (notControl(el)) drop(el.kind, 'not-a-control');
      else all.push({ el, s });
    }
  const statesOf = (g: string) => {
    for (const s of screens) if (s.ui.states[g]) return s.ui.states[g];
    return undefined;
  };
  cx.modern = all.some((i) => i.el.traits !== undefined);
  if (cx.modern) {
    // A menu button that only ever shows at the mobile size is the mobile navigation.
    const sizes = new Map<string, Set<string>>();
    for (const i of all)
      if (i.el.kind === 'menu-toggle')
        sizes.set(i.el.group, (sizes.get(i.el.group) ?? new Set()).add(vpLabel(i.s.viewport)));
    for (const i of all)
      if (i.el.kind === 'menu-toggle' && [...(sizes.get(i.el.group) ?? [])].join() === 'Mobile')
        i.el.traits = { ...i.el.traits, mobileOnly: true };
  }
  const sets: KitSet[] = [];
  const push = (x: KitSet | null) => x && sets.push(x);
  // Kinds that were always known come first, in their old order, then the kinds added with the catalog.
  const KINDS = [
    ...(Object.keys(NAME_OF) as UiKind[]),
    ...UI_KINDS.filter((k) => !(k in NAME_OF) && k !== 'card'),
  ];
  for (const kind of KINDS) {
    const items = all.filter((i) => i.el.kind === kind);
    if (!items.length) continue;
    if (!cx.modern) {
      if (kind === 'navbar') push(navbarSet(items, screens, cx));
      else if (NAME_OF[kind]) push(buildSet(kind, kind, NAME_OF[kind]!, items, o.states, statesOf, cx));
      continue;
    }
    // With traits, a kind can fill several catalog entries (Button / Primary, Button / Secondary…).
    const byEntry = new Map<string, Item[]>();
    for (const it of items) {
      const name = entryFor(kind, it.el.traits ?? {}).name;
      byEntry.set(name, [...(byEntry.get(name) ?? []), it]);
    }
    for (const [name, group] of byEntry) {
      const key = byEntry.size > 1 ? `${kind}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : kind;
      const set =
        kind === 'navbar'
          ? navbarSet(group, screens, cx)
          : buildSet(key, kind, name, group, o.states, statesOf, cx);
      if (!set) continue;
      set.key = key;
      set.name = name;
      // An overlay found only after an interaction says which state it was seen in.
      const seenIn = [...new Set(group.map((g) => g.s.stateKey).filter((k): k is string => !!k))];
      if (seenIn.length && group.every((g) => g.s.stateKey))
        set.description = `${set.description} Seen after: ${seenIn.slice(0, 2).join(', ')}.`
          .trim()
          .slice(0, 200);
      push(withDocs(set, kind, group, statesOf));
    }
  }
  // Cards: one set per repeated card group, A, B, C by use. A group that looks like one already kept (same size
  // within 4 px and the same fill) is a duplicate and is left out.
  const cardItems = all.filter((i) => i.el.kind === 'card');
  const groups = [...counts(cardItems, (i) => i.el.group).entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1]);
  const kept: Array<{ w: number; h: number; bg: string | null }> = [];
  let letter = 0;
  const usedCard = new Map<string, number>();
  const cardName = (el: UiEl, used: Map<string, number>) => {
    const base = entryFor('card', el.traits ?? {}).name;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n > 1 ? `${base} ${n}` : base;
  };
  for (const [g] of groups) {
    if (letter >= 6) break;
    const items = cardItems.filter((c) => c.el.group === g);
    const look = { w: items[0]!.el.box.w, h: items[0]!.el.box.h, bg: items[0]!.el.style.bg };
    if (kept.some((k) => near(k.w, look.w) && near(k.h, look.h) && k.bg === look.bg)) {
      drop('card', 'duplicate');
      continue;
    }
    kept.push(look);
    const label = String.fromCharCode(65 + letter++);
    const bgs = [...counts(items, (c) => c.el.style.bg ?? 'none').entries()].sort((a, b) => b[1] - a[1]);
    const variants: KitVariant[] = bgs.map(([bg], n) => {
      const it = items.find((c) => (c.el.style.bg ?? 'none') === bg)!;
      const style = n === 0 ? 'Default' : bg === 'none' ? 'Clear' : hueName(bg) + (n > 1 ? ` ${n}` : '');
      const props = { Style: style };
      return {
        key: variantKey(props),
        props,
        src: { frameId: it.s.frameId, box: it.el.box },
        label: `Card ${label}`,
        surface: pickSurface(
          { bg: it.el.style.bg, backdrop: it.el.style.backdrop, textColors: it.el.style.textColors },
          palette,
        ).surface,
        uses: items
          .filter((c) => (c.el.style.bg ?? 'none') === bg)
          .slice(0, MAX_USES)
          .map((u) => ({ frameId: u.s.frameId, box: u.el.box, label: '' })),
      };
    });
    const cardSet: KitSet = {
      key: g.replace(/[^\w:-]/g, '').slice(0, 60),
      category: 'Cards',
      name: cx.modern ? cardName(items[0]!.el, usedCard) : `Card / ${label}`,
      description: `Used ${items.length} times on ${new Set(items.map((c) => c.s.jobId)).size} screens.`,
      uses: items.length,
      screens: new Set(items.map((c) => c.s.jobId)).size,
      variants: variants.slice(0, 48),
    };
    sets.push(cx.modern ? withDocs(cardSet, 'card', items, statesOf) : cardSet);
  }
  const rank = (c: Category) => CATEGORIES.indexOf(c);
  sets.sort((a, b) => rank(a.category) - rank(b.category) || b.uses - a.uses);
  return KitSchema.parse({
    version: 1,
    sets: sets.slice(0, o.maxSets),
    ...(dropped.size ? { dropped: [...dropped.values()].slice(0, 40) } : {}),
  });
}
