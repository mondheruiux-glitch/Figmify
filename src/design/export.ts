import type { TokenSet } from './types.js';

export type Kind = 'color' | 'space' | 'radius' | 'shadow' | 'text';

/** The CSS custom property for a token: the site's own name when it has one, else one made from the token name. */
export function cssNameOf(kind: Kind, t: { name: string; css?: string }): string {
  if (t.css) return t.css;
  const prefix = kind === 'text' ? 'text' : kind;
  const rest = t.name.startsWith(prefix + '/') ? t.name : `${prefix}/${t.name}`;
  return '--' + rest.replace(/[/_]/g, '-');
}

/** Names of every variable and style, so the Figma script and the export agree. */
export function codeNames(t: TokenSet): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of t.colors) out[c.name] = cssNameOf('color', c);
  for (const c of t.semantic) out[c.name] = cssNameOf('color', c);
  for (const s of t.space) out[s.name] = cssNameOf('space', s);
  for (const r of t.radius) out[r.name] = cssNameOf('radius', r);
  return out;
}

const WEIGHTS: Array<[RegExp, number]> = [
  [/thin|hairline/i, 100],
  [/extra ?light|ultra ?light/i, 200],
  [/light/i, 300],
  [/medium/i, 500],
  [/semi ?bold|demi/i, 600],
  [/extra ?bold|ultra ?bold|heavy/i, 800],
  [/black/i, 900],
  [/bold/i, 700],
];
export const weightOf = (style: string): number => WEIGHTS.find(([re]) => re.test(style))?.[1] ?? 400;

const px = (v: number) => `${v}px`;
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

type Node = { [k: string]: Node | string | number | Record<string, unknown> };
function put(root: Node, path: string[], token: Record<string, unknown>) {
  let at = root;
  for (const seg of path.slice(0, -1)) {
    let next = at[seg] as Node | undefined;
    if (next && '$value' in next) {
      // a token and a group share a name: the token moves to $root
      next = { $root: next } as Node;
      at[seg] = next;
    }
    if (!next) at[seg] = next = {} as Node;
    at = next;
  }
  const leaf = path.at(-1)!;
  const existing = at[leaf] as Node | undefined;
  if (existing && !('$value' in existing)) existing['$root'] = token as unknown as Node;
  else at[leaf] = token as unknown as Node;
}
const strip = (kind: string, name: string) =>
  name.startsWith(kind + '/') ? name.slice(kind.length + 1) : name;

type Layer = Omit<TokenSet['shadows'][number], 'name' | 'n' | 'more'>;
const shadowValue = (s: Layer) => ({
  color: rgba(s.hex, s.alpha),
  offsetX: px(s.x),
  offsetY: px(s.y),
  blur: px(s.blur),
  spread: px(s.spread),
});
const shadowCss = (s: Layer) => `${px(s.x)} ${px(s.y)} ${px(s.blur)} ${px(s.spread)} ${rgba(s.hex, s.alpha)}`;

/** W3C Design Tokens (DTCG) format. */
export function toDtcg(t: TokenSet): Record<string, unknown> {
  const root: Node = {};
  for (const c of t.colors)
    put(root, ['color', ...strip('color', c.name).split('/')], { $type: 'color', $value: c.hex });
  for (const c of t.semantic)
    put(root, ['semantic', ...c.name.split('/')], {
      $type: 'color',
      $value: `{${['color', ...strip('color', c.ref).split('/')].join('.')}}`,
    });
  for (const s of t.space)
    put(root, ['space', ...strip('space', s.name).split('/')], { $type: 'dimension', $value: px(s.v) });
  for (const r of t.radius)
    put(root, ['radius', ...strip('radius', r.name).split('/')], {
      $type: 'dimension',
      $value: r.v >= 999 ? '9999px' : px(r.v),
    });
  for (const x of t.text)
    put(root, ['typography', ...x.name.split('/')], {
      $type: 'typography',
      $value: {
        fontFamily: x.family,
        fontWeight: weightOf(x.style),
        fontSize: px(x.size),
        ...(x.lh == null ? {} : { lineHeight: px(x.lh) }),
        letterSpacing: px(x.ls),
      },
    });
  for (const s of t.shadows)
    put(root, ['shadow', ...strip('shadow', s.name).split('/')], {
      $type: 'shadow',
      $value: s.more?.length ? [s, ...s.more].map(shadowValue) : shadowValue(s),
    });
  return root;
}

export function toCss(t: TokenSet): string {
  const lines: string[] = [];
  for (const c of t.colors) lines.push(`  ${cssNameOf('color', c)}: ${c.hex};`);
  const primitive = new Map(t.colors.map((c) => [c.name, cssNameOf('color', c)]));
  for (const c of t.semantic) {
    const own = cssNameOf('color', c);
    const ref = primitive.get(c.ref)!;
    if (own !== ref) lines.push(`  ${own}: var(${ref});`);
  }
  for (const s of t.space) lines.push(`  ${cssNameOf('space', s)}: ${px(s.v)};`);
  for (const r of t.radius) lines.push(`  ${cssNameOf('radius', r)}: ${r.v >= 999 ? '9999px' : px(r.v)};`);
  for (const s of t.shadows)
    lines.push(`  ${cssNameOf('shadow', s)}: ${[s, ...(s.more ?? [])].map(shadowCss).join(', ')};`);
  for (const x of t.text) {
    const base = cssNameOf('text', x);
    lines.push(`  ${base}-family: "${x.family.replace(/"/g, '')}";`);
    lines.push(`  ${base}-size: ${px(x.size)};`);
    lines.push(`  ${base}-weight: ${weightOf(x.style)};`);
    if (x.lh != null) lines.push(`  ${base}-line-height: ${px(x.lh)};`);
    if (x.ls) lines.push(`  ${base}-letter-spacing: ${px(x.ls)};`);
  }
  return `:root {\n${lines.join('\n')}\n}\n`;
}
