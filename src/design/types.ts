import { z } from 'zod';

const Hex = z.string().regex(/^#[0-9a-f]{6}$/);
const N = z.number().finite();
const Count = z.number().int().min(0);
const List = <T extends z.ZodType>(t: T) => z.array(t).max(200);

const Font = z.object({ family: z.string().max(80), style: z.string().max(40) });
/** One drop shadow; an elevation can have several. */
const Layer = z.object({ x: N, y: N, blur: N, spread: N, hex: Hex, alpha: N });

/** What Figma measured on the captured layers (figma/profile.js). */
export const ProfileSchema = z.object({
  frames: Count,
  nodes: Count,
  /**
   * How often a colour is used, per property. `fill` and `stroke` do not count icons. `action` is a fill of a button or
   * link itself, `onAction` a text on one, `area` the surface it covers. The optional ones are absent in older runs.
   */
  colors: List(
    z.object({
      hex: Hex,
      n: Count,
      text: Count,
      fill: Count,
      stroke: Count,
      control: Count,
      icon: Count.optional(),
      action: Count.optional(),
      onAction: Count.optional(),
      area: Count.optional(),
    }),
  ),
  type: List(
    z.object({
      family: z.string().max(80),
      style: z.string().max(40),
      size: N,
      lh: N.nullable(),
      ls: N,
      n: Count,
      role: z.string().max(12),
      /** Figma has this font, under this name or another spelling of it. */
      installed: z.boolean(),
      /** The font in Figma: the same one when installed, otherwise the nearest substitute. */
      font: Font.optional(),
    }),
  ),
  space: List(z.object({ v: N, n: Count })),
  radius: List(z.object({ v: N, n: Count })),
  shadows: List(Layer.extend({ key: z.string().max(400), n: Count, more: z.array(Layer).max(7).optional() })),
});
export type Profile = z.infer<typeof ProfileSchema>;

/** Token names: lower case, digits, `/`, `-`, `_`; never more than 40 characters. */
export const TokenName = z.string().regex(/^[a-z0-9][a-z0-9/_-]{0,39}$/);
const Css = z
  .string()
  .regex(/^--[a-z0-9_-]{1,60}$/i)
  .optional();

/** What a colour is used for. Each use has its own semantic token, so a variable is offered only where it fits. */
export const COLOR_USES = ['text', 'fill', 'stroke', 'icon'] as const;
export type ColorUse = (typeof COLOR_USES)[number];

const unique = (names: string[]) => new Set(names).size === names.length;
export const TokenSetSchema = z
  .object({
    version: z.literal(1),
    /** Primitives: every colour once, named by hue and lightness. */
    colors: z
      .array(
        z.object({
          name: TokenName,
          hex: Hex,
          n: Count,
          css: Css,
          uses: z.partialRecord(z.enum(COLOR_USES), Count).optional(),
        }),
      )
      .max(80),
    /** Semantic tokens: a role that points at a primitive. Empty in sets made before 0.4.0. */
    semantic: z
      .array(z.object({ name: TokenName, ref: TokenName, use: z.enum(COLOR_USES), n: Count }))
      .max(60)
      .default([]),
    text: z
      .array(
        z.object({
          name: TokenName,
          family: z.string().max(80),
          style: z.string().max(40),
          size: N,
          lh: N.nullable(),
          ls: N,
          n: Count,
          installed: z.boolean(),
          /** Other spellings of the same font on the captured layers. */
          from: z.array(Font).max(12).optional(),
          /** Figma does not have the font: the style is drawn with this one, and no captured layer is linked. */
          substitute: Font.optional(),
          /** The HTML it was found on: `h1`, `button`, `body`. */
          use: z.string().max(12).optional(),
        }),
      )
      .max(40),
    space: z.array(z.object({ name: TokenName, v: N, n: Count, css: Css })).max(24),
    radius: z.array(z.object({ name: TokenName, v: N, n: Count, css: Css })).max(12),
    shadows: z
      .array(Layer.extend({ name: TokenName, n: Count, more: z.array(Layer).max(7).optional() }))
      .max(8),
    /** Uses of a value that fits no token. Those layers keep their own value. */
    raw: z.object({ space: Count, radius: Count }).optional(),
  })
  .superRefine((t, ctx) => {
    for (const k of ['colors', 'text', 'space', 'radius', 'shadows'] as const)
      if (!unique(t[k].map((x) => x.name)))
        ctx.addIssue({ code: 'custom', message: `${k}: names must be unique`, path: [k] });
    if (!unique([...t.colors, ...t.semantic].map((x) => x.name)))
      ctx.addIssue({
        code: 'custom',
        message: 'names must be unique, also between colors and semantic',
        path: ['semantic'],
      });
    const colors = new Set(t.colors.map((c) => c.name));
    t.semantic.forEach((x, i) => {
      if (!colors.has(x.ref))
        ctx.addIssue({
          code: 'custom',
          message: 'ref must be the name of a color; change both when renaming',
          path: ['semantic', i],
        });
    });
  });
export type TokenSet = z.infer<typeof TokenSetSchema>;

export interface CssVar {
  name: string;
  value: string;
}

export function mergeProfiles(list: Profile[]): Profile {
  const out: Profile = { frames: 0, nodes: 0, colors: [], type: [], space: [], radius: [], shadows: [] };
  const colors = new Map<string, Profile['colors'][number]>();
  const type = new Map<string, Profile['type'][number]>();
  const space = new Map<number, Profile['space'][number]>();
  const radius = new Map<number, Profile['radius'][number]>();
  const shadows = new Map<string, Profile['shadows'][number]>();
  for (const p of list) {
    out.frames += p.frames;
    out.nodes += p.nodes;
    for (const c of p.colors) {
      const e = colors.get(c.hex);
      if (!e) {
        colors.set(c.hex, { ...c });
        continue;
      }
      for (const k of ['n', 'text', 'fill', 'stroke', 'control'] as const) e[k] += c[k];
      for (const k of ['icon', 'action', 'onAction', 'area'] as const)
        if (c[k] !== undefined) e[k] = (e[k] ?? 0) + c[k];
    }
    for (const t of p.type) {
      const k = [t.family, t.style, t.size, t.lh, t.ls].join('|');
      const e = type.get(k);
      if (e) {
        if (t.n > e.n) e.role = t.role;
        e.n += t.n;
      } else type.set(k, { ...t });
    }
    for (const [src, dst] of [
      [p.space, space],
      [p.radius, radius],
    ] as const)
      for (const x of src) {
        const e = dst.get(x.v) ?? { v: x.v, n: 0 };
        e.n += x.n;
        dst.set(x.v, e);
      }
    for (const s of p.shadows) {
      const e = shadows.get(s.key) ?? { ...s, n: 0 };
      e.n += s.n;
      shadows.set(s.key, e);
    }
  }
  const top = <T extends { n: number }>(m: Map<unknown, T>) => [...m.values()].sort((a, b) => b.n - a.n);
  out.colors = top(colors);
  out.type = top(type);
  out.space = top(space);
  out.radius = top(radius);
  out.shadows = top(shadows);
  return out;
}
