import { auditSet, type A11yEntry } from './a11y.js';
import { CATALOG, entryFor, keyOf, type CatalogEntry } from './catalog.js';
import { cellOf, dimsOf, iconAt, lookOf, rowOf, type Look, type Measured } from './cells.js';
import { luminance, pickSurface, type Palette } from './contrast.js';
import { docOf } from './docs.js';
import {
  KitSchema,
  PROPS,
  type FramePart,
  type Kit,
  type KitDropped,
  type KitSet,
  type KitVariant,
  type Part,
  type Source,
  type UiEl,
  type UiFacts,
  type UiKind,
  type UiNode,
  type UiState,
  type UiStyle,
} from './kit-types.js';
import { layoutOf, wordsOf } from './layout.js';
import { cluster, nameLooks, nameSizes, sameLook, sameRole, sameSize } from './looks.js';

/**
 * The component sets of a site, from what its pages measured: one set per kind of component, with the variant
 * properties Size, Variant and State. Nothing is copied from a captured layer and nothing is drawn that the site does
 * not have.
 */
export interface KitScreen {
  jobId: string;
  frameId: string;
  viewport: string;
  stateKey: string | null;
  ui: UiFacts;
}
interface Item extends Measured {
  s: KitScreen;
}

/** Figma stays quick and a designer keeps the overview up to this many variants. */
const MAX_VARIANTS = 30;
const MAX_LOOKS = 8;
const MAX_SIZES = 3;
const MAX_USES = 200;
/** One row: icon, label, icon. */
const ROWS = new Set<UiKind>([
  ...(['button', 'menu-toggle', 'link', 'input', 'select', 'textarea', 'checkbox', 'radio'] as const),
  ...(['tag', 'badge', 'nav-item', 'tab', 'menu-item'] as const),
]);
const FIELDS: UiKind[] = ['input', 'select', 'textarea'];
/** One per page, so its sizes are the screen sizes. */
const BARS = new Set<UiKind>(['navbar', 'footer', 'sidebar', 'hero', 'form', 'search', 'player']);
/** As wide as what is in them. */
const SNUG = new Set<UiKind>(['avatar', 'switch', 'breadcrumb', 'pagination', 'stat', 'tooltip']);
const TEXTLESS: UiKind[] = ['checkbox', 'radio', 'switch', 'progress', 'avatar', 'skeleton', 'divider'];
const STATE: Record<UiState, string> = { hover: 'Hover', focus: 'Focus', pressed: 'Pressed' };
const STATE_ORDER = ['Default', 'Hover', 'Focus', 'Pressed', 'Filled', 'Error', 'Disabled'];
/** A state is a variant when the site's CSS changes one of these. */
const VISIBLE = ['bg', 'fg', 'border', 'borderW', 'outline', 'underline', 'opacity'] as const;

const screenSize = (viewport: string) => {
  const w = viewport.trim().split(/\s+/)[0] ?? 'Screen';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
};
type Props = KitVariant['props'];
export const variantKey = (props: Props) =>
  PROPS.flatMap((k) => (props[k] === undefined ? [] : [`${k}=${props[k]}`])).join(', ');
const mostCommon = <T>(xs: T[], key: (x: T) => string): T | undefined => {
  const n = new Map<string, number>();
  for (const x of xs) n.set(key(x), (n.get(key(x)) ?? 0) + 1);
  return [...xs].sort((a, b) => n.get(key(b))! - n.get(key(a))!)[0];
};
const withTree = (items: Item[]) => items.filter((i) => i.el.tree);
const surfaceOf = ({ style: s }: UiEl, palette: Palette) =>
  pickSurface({ bg: s.bg, backdrop: s.backdrop, textColors: s.textColors }, palette);

/** True when the text cannot be seen against what is behind it on both surfaces: it shows nothing in a kit. */
function isInvisible(el: UiEl, palette: Palette): boolean {
  const texts = el.style.textColors ?? [];
  if (!texts.length) return false;
  if (el.style.bg) return el.style.borderW === 0 && texts.every((t) => t === el.style.bg);
  const c = surfaceOf(el, palette);
  return !c.readable && c.ratio < 2;
}
/** Screen-reader text and spacers, link cards and banners written as buttons, and pills written as cards. */
const notAControl = (el: UiEl) =>
  (el.kind !== 'divider' && (el.box.w < 6 || el.box.h < 6)) ||
  (el.kind === 'button' && (el.box.h > 64 || el.box.w > 480 || el.label.length > 32)) ||
  (el.kind === 'card' && el.box.h < 48);

/** Where an element is in the kit: its set and variant. */
interface Entry {
  set: string;
  v: string;
  rank: number;
  name: string;
  /** Padding of the variant: an element with more room than this has a width of its own. */
  left: number;
  row: boolean;
}

class Builder {
  readonly sets: Array<KitSet & { rank: number }> = [];
  private readonly entries = new Map<UiEl, Entry>();
  private readonly dropped = new Map<string, KitDropped>();
  constructor(
    private readonly screens: KitScreen[],
    private readonly o: { states: UiState[]; palette: Palette; colors: string[] },
  ) {}

  drop(kind: string, reason: KitDropped['reason'], count = 1) {
    if (!count) return;
    const d = this.dropped.get(`${kind}|${reason}`) ?? { kind, reason, count: 0 };
    this.dropped.set(`${kind}|${reason}`, { ...d, count: d.count + count });
  }
  left = () => [...this.dropped.values()];

  private statesOf(group: string) {
    return this.screens.find((s) => s.ui.states[group])?.ui.states[group] ?? {};
  }

  /** Records which variant stands for each element. */
  private put(items: Item[], e: Entry) {
    for (const i of items) this.entries.set(i.el, e);
  }

  private add(
    entry: CatalogEntry,
    set: Pick<KitSet, 'key' | 'name' | 'variants'>,
    items: Item[],
    notes: string[],
  ) {
    const a11y = this.a11yOf(entry, set, items);
    const screens = new Set(items.map((i) => i.s.jobId)).size;
    this.sets.push({
      ...set,
      rank: entry.rank,
      level: entry.level,
      uses: items.length,
      screens,
      a11y,
      doc: docOf(entry, set.variants, notes),
    });
  }

  private a11yOf(entry: CatalogEntry, set: Pick<KitSet, 'name' | 'variants'>, items: Item[]): KitSet['a11y'] {
    const list: A11yEntry[] = [];
    const seen = new Set<string>();
    for (const { el } of items) {
      const state = el.flags.disabled ? 'Disabled' : el.flags.current ? 'Current' : 'Default';
      if (seen.has(`${el.group}|${state}`) || state === 'Disabled' || seen.size > 24) continue;
      seen.add(`${el.group}|${state}`);
      const base = {
        kind: el.kind,
        group: el.group,
        box: { w: el.box.w, h: el.box.h },
        hasText: !TEXTLESS.includes(el.kind) && !el.traits?.iconOnly,
        ...(el.traits?.iconOnly ? { iconOnly: true, named: !!el.label } : {}),
      };
      const v = this.entries.get(el)?.v ?? entry.name;
      list.push({ ...base, variant: v.slice(0, 80), state, style: el.style });
      if (state === 'Current' || el.flags.selected || el.flags.checked) continue; // drawn without states
      for (const [st, all] of Object.entries(this.statesOf(el.group)) as Array<[UiState, Partial<UiStyle>]>) {
        const variant = `${v.replace(/,? ?State=\w+/, '')}, State=${STATE[st]}`
          .replace(/^, /, '')
          .slice(0, 80);
        // Only what is drawn: a current item has no hover of its own.
        if (!set.variants.some((x) => x.key === variant)) continue;
        const d = Object.fromEntries(
          VISIBLE.flatMap((k) => (k in all ? [[k, all[k]]] : [])),
        ) as Partial<UiStyle>;
        const style = { ...el.style, ...d, ...(d.fg ? { textColors: [d.fg] } : {}) };
        list.push({ ...base, variant, state: STATE[st], style, delta: d });
      }
    }
    return auditSet(set.name, list, this.o.colors)
      .slice(0, 12)
      .map(({ set: _set, ...i }) => i);
  }

  // ── buttons, links, fields, tags…
  rows(entry: CatalogEntry, items: Item[]) {
    const kind = entry.kinds[0]!;
    const field = FIELDS.includes(kind);
    const special = (el: UiEl) =>
      el.flags.disabled
        ? 'Disabled'
        : field && el.flags.invalid
          ? 'Error'
          : field && kind !== 'select' && !el.flags.placeholder && rowOf(el.tree).label?.s === 'Text'
            ? 'Filled'
            : null;
    let normal = items.filter((i) => !special(i.el));
    if (!withTree(normal).length) normal = items; // seen in one state only: that is how it looks
    if (!withTree(normal).length) return this.drop(kind, 'not-measured', items.length);
    const others = items.filter((i) => !normal.includes(i));

    const sizeTest = (a: Item, b: Item) =>
      entry.name === 'Link' ? Math.abs(a.el.style.size - b.el.style.size) <= 0.5 : sameSize(a.el, b.el);
    const role = sameRole(kind);
    let looks = cluster(normal, (a, b) => role(a.el, b.el)).filter((l) => withTree(l.items).length);
    const all = looks.reduce((n, l) => n + l.items.length, 0);
    looks = looks.slice(0, MAX_LOOKS);
    const names = nameLooks(
      kind,
      looks.map((l) => l.items[0]!.el),
    );
    // Off and On, Default and Current: a pair stays in one set.
    const order = looks.map((l, n) => ({ ...l, name: names[n]! }));
    if (['checkbox', 'radio', 'nav-item', 'menu-item', 'tab'].includes(kind)) {
      const rest = order.findIndex((l) => l.name === 'Default' || l.name === 'Off');
      if (rest > 0) order.unshift(...order.splice(rest, 1));
      const pair = order.findIndex((l) => ['On', 'Current', 'Selected'].includes(l.name));
      if (pair > 1) order.splice(1, 0, ...order.splice(pair, 1));
    }
    const sizes = cluster(
      order.flatMap((l) => l.items),
      sizeTest,
    )
      .filter((z) => withTree(z.items).length)
      .slice(0, MAX_SIZES);
    const sizeNames = nameSizes(
      sizes.map((z) => (entry.name === 'Link' ? z.items[0]!.el.style.size : z.items[0]!.el.box.h)),
    );
    const kept = sizes.flatMap((z) => z.items);
    this.drop(kind, 'rare', all - kept.length);

    /** How a look changes in each state, as far as the site shows it. */
    const changes = order.map((l) => {
      const rep = withTree(l.items)[0]!.el;
      const group = mostCommon(l.items, (i) => i.el.group)!.el.group;
      const out: Record<string, Partial<UiStyle>> = {};
      if (l.name !== 'On' && l.name !== 'Current' && l.name !== 'Selected')
        for (const st of this.o.states) {
          const d = this.statesOf(group)[st];
          if (d && VISIBLE.some((k) => k in d)) out[STATE[st]] = d;
        }
      for (const i of others) {
        const st = special(i.el)!;
        if (out[st] || (i.el.group !== group && nameLooks(kind, [i.el])[0] !== nameLooks(kind, [rep])[0]))
          continue;
        const d: Partial<UiStyle> = {};
        for (const k of VISIBLE) if (i.el.style[k] !== rep.style[k]) Object.assign(d, { [k]: i.el.style[k] });
        out[st] = d;
      }
      return out;
    });
    // A site that only fades what is disabled does so for every look.
    const fade = changes.find(({ Disabled: d }) => d && Object.keys(d).join() === 'opacity')?.Disabled;
    if (fade) for (const c of changes) c.Disabled ??= fade;
    const stateList = (at: number[]) =>
      STATE_ORDER.filter(
        (st) =>
          st === 'Default' ||
          (['Hover', 'Focus', 'Pressed'].includes(st)
            ? at.some((n) => changes[n]![st])
            : at.every((n) => changes[n]![st])),
      );

    // At most 30 variants a set: looks that do not fit get a set of their own.
    const every = order.map((_, n) => n);
    const states = stateList(every).length;
    const fits = Math.max(1, Math.floor(MAX_VARIANTS / (states * sizes.length)));
    const parts = [every.slice(0, fits), ...every.slice(fits).map((n) => [n])];
    for (const [p, at] of parts.entries()) {
      const name = p ? `${entry.name} / ${order[at[0]!]!.name}` : entry.name;
      const mine = at.flatMap((n) => order[n]!.items).filter((i) => kept.includes(i));
      const zs = sizes
        .map((z, n) => ({
          name: sizeNames[n]!,
          items: z.items.filter((i) => mine.includes(i)),
          all: z.items,
        }))
        .filter((z) => z.items.length)
        .slice(0, Math.floor(MAX_VARIANTS / stateList(at).length));
      if (!zs.length) continue;
      this.rowSet(
        entry,
        { name: name.slice(0, 40), key: keyOf(name) },
        {
          looks: at.map((n) => ({ ...order[n]!, change: changes[n]! })),
          sizes: zs,
          states: stateList(at),
          others: others.filter((o) =>
            at.some((n) => order[n]!.items.some((i) => i.el.group === o.el.group)),
          ),
          special,
        },
      );
    }
  }

  private rowSet(
    entry: CatalogEntry,
    { name, key }: { name: string; key: string },
    x: {
      looks: Array<{ name: string; items: Item[]; change: Record<string, Partial<UiStyle>> }>;
      sizes: Array<{ name: string; items: Item[]; all: Item[] }>;
      states: string[];
      others: Item[];
      special: (el: UiEl) => string | null;
    },
  ) {
    const kind = entry.kinds[0]!;
    const mine = x.looks.flatMap((l) => l.items).filter((i) => x.sizes.some((z) => z.items.includes(i)));
    const drawn = withTree(mine);
    if (!drawn.length) return this.drop(kind, 'not-measured', mine.length);
    const rows = drawn.map((i) => ({ i, row: rowOf(i.el.tree) }));
    const iconOf = (side: 'lead' | 'trail') => {
      const has = rows.filter((r) => iconAt(r.i, r.row[side]));
      const one = has[0];
      return { src: one ? iconAt(one.i, one.row[side]) : null, shown: has.length * 2 > rows.length };
    };
    const [lead, trail] = [iconOf('lead'), iconOf('trail')];
    // One label for the whole set: a text property has one default.
    const labelled = mostCommon(
      rows.filter((r) => r.row.label?.s),
      (r) => r.row.label!.s!,
    );
    const label = labelled?.row.label ?? null;
    const variants: KitVariant[] = [];
    const notes: string[] = [];
    const combined: string[] = [];
    const bases = new Map<string, { look: Look; dims: ReturnType<typeof dimsOf> }>();
    for (const l of x.looks)
      for (const z of x.sizes) {
        const here = l.items.filter((i) => z.items.includes(i));
        const own = withTree(here)[0];
        const paint = own ?? withTree(l.items)[0]!;
        const room = own ?? withTree(z.items)[0] ?? withTree(z.all)[0]!;
        const dims = dimsOf(room);
        if (!own) combined.push(`${z.name} ${l.name}`);
        for (const st of x.states) {
          const props: Props = {
            ...(x.sizes.length > 1 ? { Size: z.name } : {}),
            ...(x.looks.length > 1 ? { Variant: l.name } : {}),
            ...(x.states.length > 1 || (x.sizes.length === 1 && x.looks.length === 1) ? { State: st } : {}),
          };
          const v = variantKey(props);
          const look = lookOf(paint, l.change[st] ?? {});
          if (st === 'Default') bases.set(v, { look, dims });
          const icon = (own ? iconAt(own, rowOf(own.el.tree).lead) : null) ?? lead.src;
          const iconOnly = entry.name === 'Icon button';
          const part = cellOf({
            kind,
            name,
            dims,
            look,
            label: iconOnly ? '' : (label?.s ?? ''),
            lead: iconOnly ? icon : lead.src,
            trail: iconOnly ? null : trail.src,
            shows: { lead: lead.shown, trail: trail.shown },
            arrow: kind === 'select',
            on: l.name.startsWith('On'),
          });
          const words = label ? (label.b[2] * dims.font[0]) / (label.f?.[0] ?? dims.font[0]) : 0;
          const icons = [lead, trail].filter((i) => i.src && i.shown).length;
          const wide =
            typeof part.w === 'number'
              ? part.w
              : Math.ceil(dims.left + dims.right + words + icons * (dims.icon + dims.gap));
          if (FIELDS.includes(kind)) {
            const widths = here.map((i) => i.el.box.w);
            part.min = Math.min(120, ...widths);
            part.max = Math.max(part.w as number, ...widths);
          }
          const used =
            st === 'Default'
              ? here
              : x.others.filter(
                  (o) => x.special(o.el) === st && sameLookGroup(o, l.items) && sameSize(o.el, room.el),
                );
          const e: Entry = { set: key, v, rank: entry.rank, name, left: dims.left, row: true };
          this.put(used, e);
          variants.push({
            key: v,
            props,
            w: wide,
            h: typeof part.h === 'number' ? part.h : Math.round(dims.font[2]),
            part,
            surface: surfaceOf(paint.el, this.o.palette).surface,
            from: own ? 'site' : 'combined',
            uses: usesOf(used),
          });
        }
      }
    // Seen in a state that is not drawn: still this component, but no layer to take a variant from.
    for (const o of x.others) {
      if (this.entries.has(o.el)) continue;
      const home = variants.find((v) => v.uses?.length) ?? variants[0]!;
      const left = home.part.pad[3];
      this.put([o], { set: key, v: home.key, rank: entry.rank, name, left, row: true });
    }
    for (const l of x.looks) {
      const same = x.states.filter((st) => st !== 'Default' && !l.change[st]);
      if (same.length && x.looks.length > 1)
        notes.push(`${l.name} looks the same on the site in: ${same.join(', ')}.`);
    }
    if (combined.length) notes.push(`On the site only as separate sizes and looks: ${combined.join(', ')}.`);
    this.add(entry, { key, name, variants }, [...mine, ...x.others], notes);
  }

  // ── everything made of several parts
  whole(entry: CatalogEntry, items: Item[]) {
    const kind = entry.kinds[0]!;
    const drawn = withTree(items);
    if (!drawn.length) return this.drop(kind, 'not-measured', items.length);
    const key = keyOf(entry.name);
    const groups: Array<{ props: Props; items: Item[] }> = [];
    if (BARS.has(kind)) {
      const calm = drawn.filter((i) => !i.s.stateKey);
      const from = calm.length ? calm : drawn;
      for (const size of [...new Set(from.map((i) => screenSize(i.s.viewport)))]) {
        const here = cluster(
          from.filter((i) => screenSize(i.s.viewport) === size),
          (a, b) => shapeOf(a) === shapeOf(b),
        );
        groups.push({ props: { Size: size }, items: here[0]!.items });
        this.drop(
          kind,
          'rare',
          here.slice(1).reduce((n, g) => n + g.items.length, 0),
        );
      }
    } else if (kind === 'avatar') {
      const sizes = cluster(drawn, (a, b) => Math.abs(a.el.box.h - b.el.box.h) <= 2).slice(0, MAX_SIZES);
      const names = nameSizes(sizes.map((z) => z.items[0]!.el.box.h));
      sizes.forEach((z, n) => groups.push({ props: { Size: names[n]! }, items: z.items }));
    } else {
      const looks = cluster(
        drawn,
        (a, b) => shapeOf(a) === shapeOf(b) && sameRole(kind)(a.el, b.el) && sameLook(a.el, b.el),
      );
      const kept = looks.slice(0, 4);
      const names = nameLooks(
        kind,
        kept.map((l) => l.items[0]!.el),
      );
      kept.forEach((l, n) => groups.push({ props: { Variant: names[n]! }, items: l.items }));
      this.drop(
        kind,
        'rare',
        looks.slice(4).reduce((n, g) => n + g.items.length, 0),
      );
    }
    const variants = groups.map(({ props, items: mine }): KitVariant => {
      const rep = mine[0]!;
      const part = this.draw(entry, rep);
      const v = variantKey(props);
      const box = rep.el.tree!.b;
      const widths = mine.map((i) => i.el.box.w);
      const h = Math.round(kind === 'list' || kind === 'table' ? trim(rep.el.tree!).b[3] : box[3]);
      if (typeof part.w === 'number' && !SNUG.has(kind)) {
        const [min, max] = [Math.min(...widths), Math.max(...widths)];
        part.min = BARS.has(kind) ? Math.min(320, min) : min;
        part.max = max;
      }
      const e: Entry = { set: key, v, rank: entry.rank, name: entry.name, left: part.pad[3], row: false };
      // Look-alikes without measured layers are the same component too.
      const alike = items.filter((i) => mine.includes(i) || (!i.el.tree && i.el.group === rep.el.group));
      this.put(alike, e);
      return {
        key: v,
        props,
        w: Math.round(box[2]),
        h,
        part,
        surface: surfaceOf(rep.el, this.o.palette).surface,
        from: 'site',
        uses: usesOf(alike),
      };
    });
    this.add(entry, { key, name: entry.name, variants }, items, []);
  }

  private draw(entry: CatalogEntry, i: Item): FramePart {
    const { ui, frameId } = i.s;
    const kind = i.el.kind;
    const cx = {
      frameId,
      inside: (e: number, b: UiNode['b']): Part | null => {
        const el = ui.els[e];
        if (!el) return null;
        const at = this.entries.get(el);
        // What is registered is built already, so an instance of it can never hold this component.
        if (at && at.set !== keyOf(entry.name)) return this.instance(at, el, b, ui, frameId);
        const tree = el.tree ?? ui.els.find((o) => o.group === el.group && o.tree)?.tree;
        const name = entryFor(el.kind, el.traits ?? {}).name;
        return tree ? layoutOf(tree, name, cx, !ROWS.has(el.kind)) : null;
      },
    };
    const tree = i.el.tree!;
    const out = layoutOf(
      kind === 'list' || kind === 'table' ? trim(tree) : tree,
      entry.name,
      cx,
      !SNUG.has(kind),
    );
    return kind === 'avatar' ? { ...out, r: 9999, w: Math.round(tree.b[2]), h: Math.round(tree.b[3]) } : out;
  }

  private instance(at: Entry, el: UiEl, b: UiNode['b'], ui: UiFacts, frameId: string): Part {
    const row = rowOf(el.tree);
    const treeAt = (e: number) => ui.els[e]?.tree;
    const label = row.label?.s ?? el.label;
    const own = el.tree && row.label && at.row ? row.label.b[0] - el.tree.b[0] > at.left + 40 : false;
    const m = { el, frameId };
    const [lead, trail] = [iconAt(m, row.lead), iconAt(m, row.trail)];
    const words = at.row ? (label ? [label] : []) : el.tree ? wordsOf(el.tree, treeAt).slice(0, 40) : [];
    return {
      p: 'use',
      name: at.name,
      set: at.set,
      v: at.v,
      w: at.row && !FIELDS.includes(el.kind) && !own ? 'hug' : Math.round(b[2]),
      h: 'hug',
      ...(words.length ? { s: words } : {}),
      ...(at.row && el.tree ? { icons: { lead, trail } } : {}),
    };
  }
}

const sameLookGroup = (o: Item, items: Item[]) => items.some((i) => i.el.group === o.el.group);
const usesOf = (items: Item[]) =>
  items.slice(0, MAX_USES).map((i) => ({ frameId: i.frameId, box: i.el.box }));

/** What something is made of, with repeats counted once: two menus with three and five items have one shape. */
function shapeOf(i: Item): string {
  const walk = (n: UiNode): string => {
    const own = n.t === 'ref' ? `ref:${i.s.ui.els[n.e ?? -1]?.kind}` : `${n.t}${n.bg || n.bd ? '*' : ''}`;
    const kids = (n.k ?? []).map(walk).filter((k, at, all) => k !== all[at - 1]);
    return kids.length ? `${own}(${kids.join()})` : own;
  };
  return walk(i.el.tree!);
}

/** The first rows of a long list or table: enough to show the pattern. */
const SHOWN = 5;
function trim(tree: UiNode): UiNode {
  const k = tree.k ?? [];
  if (k.length === 1 && k[0]!.t === 'box') {
    const inner = trim(k[0]!);
    const less = k[0]!.b[3] - inner.b[3];
    return { ...tree, b: [tree.b[0], tree.b[1], tree.b[2], tree.b[3] - less], k: [inner] };
  }
  if (k.length <= SHOWN) return tree;
  const end = (n: UiNode) => n.b[1] + n.b[3];
  const less = Math.max(...k.map(end)) - Math.max(...k.slice(0, SHOWN).map(end));
  return { ...tree, b: [tree.b[0], tree.b[1], tree.b[2], tree.b[3] - less], k: k.slice(0, SHOWN) };
}

const DEFAULT_PALETTE: Palette = { light: '#ffffff', dark: '#000000' };

/** The colours components sit on: the most used light and dark backdrop of the site. */
function surfacesOf(screens: KitScreen[], fallback: Palette): Palette {
  const n = new Map<string, number>();
  for (const s of screens)
    for (const { style } of s.ui.els)
      if (style.backdrop && style.backdrop !== 'image')
        n.set(style.backdrop, (n.get(style.backdrop) ?? 0) + 1);
  const most = (light: boolean) =>
    [...n].filter(([c]) => luminance(c) > 0.3 === light).sort((a, b) => b[1] - a[1])[0]?.[0];
  return { light: most(true) ?? fallback.light, dark: most(false) ?? fallback.dark };
}

export function deriveKit(
  screens: KitScreen[],
  o: { maxSets: number; states: UiState[]; palette?: Palette; colors?: string[] },
): Kit {
  const palette = surfacesOf(screens, o.palette ?? DEFAULT_PALETTE);
  const kit = new Builder(screens, { states: o.states, palette, colors: o.colors ?? [] });
  const byEntry = new Map<CatalogEntry, Item[]>();
  for (const s of screens)
    for (const el of s.ui.els) {
      if (notAControl(el)) kit.drop(el.kind, 'not-a-control');
      else if (ROWS.has(el.kind) && isInvisible(el, palette)) kit.drop(el.kind, 'invisible');
      else {
        const entry = entryFor(el.kind, el.traits ?? {});
        byEntry.set(entry, [...(byEntry.get(entry) ?? []), { el, s, frameId: s.frameId }]);
      }
    }
  // Lower levels first: the higher ones are made of their instances.
  const entries = CATALOG.filter((e) => byEntry.has(e)).sort((a, b) => a.rank - b.rank);
  for (const e of entries) {
    const items = byEntry.get(e)!;
    if (ROWS.has(e.kinds[0]!)) kit.rows(e, items);
    else kit.whole(e, items);
  }
  // Over the limit, the least used sets go. One that another set is made of stays.
  const needed = new Set<string>();
  const note = (p: Part): void => {
    if (p.p === 'use') needed.add(p.set);
    if (p.p === 'frame') p.kids.forEach(note);
  };
  const value = (s: (typeof kit.sets)[number]) => (needed.has(s.key) ? 1e6 : 0) + s.uses;
  const top = [...kit.sets].sort((a, b) => b.uses - a.uses).slice(0, o.maxSets);
  top.forEach((s) => s.variants.forEach((v) => note(v.part)));
  const kept = new Set(
    [...kit.sets].sort((a, b) => value(b) - value(a)).filter((s, n) => n < o.maxSets || needed.has(s.key)),
  );
  const dropped = kit.left();
  return KitSchema.parse({
    version: 2,
    palette,
    sets: kit.sets
      .filter((s) => kept.has(s))
      .sort((a, b) => a.rank - b.rank)
      .map(({ rank: _rank, ...s }) => s)
      .slice(0, 60),
    ...(dropped.length ? { dropped: dropped.slice(0, 60) } : {}),
  });
}

export type { Source };
