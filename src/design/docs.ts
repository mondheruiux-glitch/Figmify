import type { CatalogEntry } from './catalog.js';
import type { Doc, FramePart, KitVariant, Part } from './kit-types.js';

/** The words on a component's board: anatomy, sizes, properties and states, read from the variants themselves. */

const LIMIT = 300;
const cut = (s: string) => (s.length <= LIMIT ? s : `${s.slice(0, LIMIT - 1).trimEnd()}…`);
const values = (variants: KitVariant[], prop: 'Size' | 'Variant' | 'State') => [
  ...new Set(variants.flatMap((v) => v.props[prop] ?? [])),
];

/** Container, then its layers by name, two levels deep. */
function anatomyOf(part: FramePart): string[] {
  const out = ['Container'];
  const walk = (p: FramePart, depth: number) => {
    for (const k of p.kids) {
      const label = k.p === 'use' ? `${k.name} (component)` : k.off ? `${k.name} (optional)` : k.name;
      const line = depth ? `${p.name} › ${label}` : label;
      if (!out.includes(line)) out.push(line);
      if (k.p === 'frame' && depth < 1) walk(k, depth + 1);
    }
  };
  walk(part, 0);
  return out.slice(0, 12);
}

const px = (v: number) => `${Math.round(v * 10) / 10}`;
function fontOf(part: Part): string {
  if (part.p === 'text') return `${px(part.f[0])}/${px(part.f[2])}, ${part.f[1]}`;
  if (part.p !== 'frame') return '';
  for (const k of part.kids) {
    const f = fontOf(k);
    if (f) return f;
  }
  return '';
}

/** One row per size: name, height, padding, gap, radius, text. */
export function sizesOf(variants: KitVariant[]): Doc['sizes'] {
  const seen = new Set<string>();
  const out: Doc['sizes'] = [];
  for (const v of variants) {
    const size = v.props.Size ?? 'One size';
    if (seen.has(size)) continue;
    seen.add(size);
    const { pad, gap, kids, justify } = v.part;
    const r = variants.find((o) => o.props.Size === v.props.Size && o.part.r)?.part.r;
    const [t, rt, b, l] = pad;
    out.push([
      size,
      `${px(v.h)}`,
      t === b && l === rt ? `${px(t)} · ${px(l)}` : pad.map(px).join(' · '),
      kids.length < 2 ? '–' : justify === 'SPACE_BETWEEN' ? 'Auto' : px(gap),
      r === undefined ? '0' : r >= 999 ? 'Full' : px(r),
      fontOf(v.part) || '–',
    ]);
  }
  return out.slice(0, 6);
}

export function propertiesOf(variants: KitVariant[]): string[] {
  const out: string[] = [];
  for (const p of ['Size', 'Variant', 'State'] as const) {
    const v = values(variants, p);
    if (v.length && variants.length > 1) out.push(cut(`${p}: ${v.join(', ')}`));
  }
  const words: Record<string, string> = {
    Label: 'text',
    Value: 'text',
    Icon: 'swap',
    'Leading icon': 'on or off, swap',
    'Trailing icon': 'on or off, swap',
  };
  const props = new Set(variants[0]!.part.kids.flatMap((k) => k.prop ?? []));
  for (const p of props) out.push(`${p}: ${words[p] ?? 'text'}`);
  return out;
}

export function docOf(entry: CatalogEntry, variants: KitVariant[], notes: string[]): Doc {
  const states = values(variants, 'State');
  const fromSite = states.length ? states : ['Default'];
  return {
    purpose: entry.purpose,
    anatomy: anatomyOf(variants[0]!.part),
    sizes: sizesOf(variants),
    properties: propertiesOf(variants),
    fromSite,
    notOnSite: entry.states.filter((s) => !fromSite.includes(s)),
    notes:
      notes.length > 4
        ? [...notes.slice(0, 3), `And ${notes.length - 3} more like these.`].map(cut)
        : notes.map(cut),
    behavior: entry.behavior,
    use: entry.use,
    avoid: entry.avoid,
  };
}
