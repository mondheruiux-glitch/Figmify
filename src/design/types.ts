import { z } from 'zod';

const Hex = z.string().regex(/^#[0-9a-f]{6}$/);
const N = z.number().finite();
const Count = z.number().int().min(0);
const List = <T extends z.ZodType>(t: T) => z.array(t).max(200);

/** What Figma measured on the captured layers (figma/profile.js). */
export const ProfileSchema = z.object({
  frames: Count,
  nodes: Count,
  colors: List(z.object({ hex: Hex, n: Count, text: Count, fill: Count, stroke: Count, control: Count })),
  type: List(
    z.object({
      family: z.string().max(80),
      style: z.string().max(40),
      size: N,
      lh: N.nullable(),
      ls: N,
      n: Count,
      role: z.string().max(12),
      installed: z.boolean(),
    }),
  ),
  space: List(z.object({ v: N, n: Count })),
  radius: List(z.object({ v: N, n: Count })),
  shadows: List(
    z.object({ key: z.string().max(80), x: N, y: N, blur: N, spread: N, hex: Hex, alpha: N, n: Count }),
  ),
});
export type Profile = z.infer<typeof ProfileSchema>;

/** Token names: lower case, digits, `/`, `-`, `_`; never more than 40 characters. */
export const TokenName = z.string().regex(/^[a-z0-9][a-z0-9/_-]{0,39}$/);
const Css = z
  .string()
  .regex(/^--[a-z0-9_-]{1,60}$/i)
  .optional();

const unique = (names: string[]) => new Set(names).size === names.length;
export const TokenSetSchema = z
  .object({
    version: z.literal(1),
    colors: z.array(z.object({ name: TokenName, hex: Hex, n: Count, css: Css })).max(64),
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
        }),
      )
      .max(40),
    space: z.array(z.object({ name: TokenName, v: N, n: Count, css: Css })).max(24),
    radius: z.array(z.object({ name: TokenName, v: N, n: Count, css: Css })).max(12),
    shadows: z
      .array(z.object({ name: TokenName, x: N, y: N, blur: N, spread: N, hex: Hex, alpha: N, n: Count }))
      .max(8),
  })
  .superRefine((t, ctx) => {
    for (const k of ['colors', 'text', 'space', 'radius', 'shadows'] as const)
      if (!unique(t[k].map((x) => x.name)))
        ctx.addIssue({ code: 'custom', message: `${k}: names must be unique`, path: [k] });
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
      const e = colors.get(c.hex) ?? { hex: c.hex, n: 0, text: 0, fill: 0, stroke: 0, control: 0 };
      e.n += c.n;
      e.text += c.text;
      e.fill += c.fill;
      e.stroke += c.stroke;
      e.control += c.control;
      colors.set(c.hex, e);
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
