import { z } from 'zod';

export const UI_KINDS = [
  'navbar',
  'nav-item',
  'button',
  'link',
  'input',
  'select',
  'textarea',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'badge',
  'card',
  'footer',
  'sidebar',
  'breadcrumb',
  'pagination',
  'menu-toggle',
  'menu',
  'table',
  'list',
  'tag',
  'avatar',
  'progress',
  'stat',
  'alert',
  'tooltip',
  'skeleton',
  'empty',
  'accordion',
  'dialog',
  'drawer',
  'popover',
  'divider',
  'menu-item',
  'field',
  'search',
  'card-row',
  'hero',
  'form',
  'player',
] as const;
export type UiKind = (typeof UI_KINDS)[number];
export type UiState = 'hover' | 'focus' | 'pressed';

export interface UiStyle {
  bg: string | null;
  fg: string;
  border: string | null;
  borderW: number;
  radius: number;
  family: string;
  weight: number;
  size: number;
  h: number;
  padX: number;
  outline: string | null;
  underline: boolean;
  opacity: number;
  /** The opaque colour behind the element, or 'image' when a picture sits behind it. Absent in older runs. */
  backdrop?: string | 'image' | null;
  /** Up to three text colours inside the element, most used first. Absent in older runs. */
  textColors?: string[];
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** What an element is like, read from the page by rules. Absent in older runs. */
export interface UiTraits {
  emphasis?: 'high' | 'medium' | 'low' | 'none';
  iconOnly?: true;
  iconPos?: 'leading' | 'trailing' | 'both';
  destructive?: true;
  inputType?: 'text' | 'search' | 'password' | 'email' | 'date' | 'number' | 'tel' | 'url';
  hasImage?: true;
  hasPrice?: true;
  hasAvatar?: true;
  hasNumber?: true;
  hasIcon?: true;
  mobileOnly?: true;
  /** A number or arrow of a pagination. */
  inPages?: true;
}
/** Boxes of the parts around a form control. */
export interface UiParts {
  label?: Box;
  helper?: Box;
  error?: Box;
}
/**
 * One layer of an element as the page lays it out. Boxes are in page pixels. A colour is `#rrggbb`, or `#rrggbb@40` for
 * 40% opacity. Short names: a screen has thousands of these.
 */
export interface UiNode {
  t: 'box' | 'text' | 'icon' | 'image' | 'line' | 'mark' | 'ref';
  b: [x: number, y: number, w: number, h: number];
  /** What the HTML says it is: heading, body, item… or which mark: chevron. */
  h?: string;
  bg?: string;
  /** Border colour and width; four widths (top, right, bottom, left) when they differ. */
  bd?: string;
  bw?: number | [number, number, number, number];
  r?: number;
  /** Shadows: x, y, blur, spread, colour, opacity. */
  sh?: Array<[number, number, number, number, string, number]>;
  /** Text, its colour (also of an icon or line), font (size, weight, line height, family), lines, alignment, underline. */
  s?: string;
  c?: string;
  f?: [size: number, weight: number, lh: number, family: string];
  n?: number;
  al?: 'center' | 'right';
  u?: 1;
  /** For `ref`: the element in `els` that is shown here. */
  e?: number;
  k?: UiNode[];
}
export interface UiEl {
  kind: UiKind;
  box: Box;
  label: string;
  group: string;
  region: 'nav' | 'header' | 'footer' | 'aside' | 'main' | 'body';
  flags: {
    disabled?: true;
    current?: true;
    selected?: true;
    checked?: true;
    placeholder?: true;
    invalid?: true;
  };
  style: UiStyle;
  probe?: number;
  traits?: UiTraits;
  parts?: UiParts;
  /** The layers it is made of. Absent for the fifth and later look-alikes on a screen, and in runs before 0.5.0. */
  tree?: UiNode;
}
export interface UiIcon {
  box: Box;
  /** Cleaned aria-label / title, or '' when the page gives none. */
  name: string;
}
export interface UiFacts {
  els: UiEl[];
  icons: UiIcon[];
  /** group → state → only the style fields that change. */
  states: Record<string, Partial<Record<UiState, Partial<UiStyle>>>>;
}

// ── the kit ──────────────────────────────────────────────────────────────
/** What a layer is as wide or as high as: its content, the room it is given, or a fixed number of pixels. */
export type Size = number | 'hug' | 'fill';
/** Where a picture or icon is on a captured screen: its frame and box. */
export type Source = [frameId: string, x: number, y: number, w: number, h: number];
export type Font = [size: number, weight: number, lh: number, family: string];

interface Placed {
  name: string;
  w: Size;
  h: Size;
  /** Laid over the others at this place instead of taking part in the layout. */
  at?: [x: number, y: number];
  /** The component property that controls it. */
  prop?: string;
  /** Not shown until its property is switched on. */
  off?: true;
}
export interface FramePart extends Placed {
  p: 'frame';
  dir: 'H' | 'V';
  gap: number;
  pad: [top: number, right: number, bottom: number, left: number];
  /** Across the direction, and along it. */
  align: 'MIN' | 'CENTER' | 'MAX';
  justify: 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN';
  fill?: string;
  stroke?: string;
  /** Border widths. The layout counts them: padding starts inside the border, as in CSS. */
  sw?: number | [number, number, number, number];
  r?: number;
  shadow?: NonNullable<UiNode['sh']>;
  opacity?: number;
  /** The focus outline, drawn around the component. */
  ring?: { c: string; w: number };
  min?: number;
  max?: number;
  kids: Part[];
}
export interface TextPart extends Placed {
  p: 'text';
  s: string;
  f: Font;
  c: string;
  al?: 'center' | 'right';
  u?: true;
}
export interface PicturePart extends Placed {
  p: 'icon' | 'image';
  src: Source;
  c?: string;
  r?: number;
}
export interface ShapePart extends Placed {
  p: 'line' | 'check' | 'chevron' | 'dot';
  c: string;
}
/** An instance of a component of a lower level. */
export interface UsePart extends Placed {
  p: 'use';
  set: string;
  v: string;
  /** Its own words, in reading order. */
  s?: string[];
  /** Icons shown before and after the label. */
  icons?: { lead: Source | null; trail: Source | null };
}
export type Part = FramePart | TextPart | PicturePart | ShapePart | UsePart;

const Px = z.number().min(-10_000).max(100_000);
const Name = z.string().min(1).max(40);
const Color = z.string().regex(/^#[0-9a-f]{6}(@\d{1,2})?$/);
const SizeSchema = z.union([Px, z.enum(['hug', 'fill'])]);
const SourceSchema = z.tuple([z.string().max(40), Px, Px, Px, Px]);
const Four = z.tuple([Px, Px, Px, Px]);
const placed = {
  name: Name,
  w: SizeSchema,
  h: SizeSchema,
  at: z.tuple([Px, Px]).optional(),
  prop: z.string().max(30).optional(),
  off: z.literal(true).optional(),
};
export const PartSchema: z.ZodType<Part> = z.lazy(() => z.union([FrameSchema, LeafSchema]));
const FrameSchema: z.ZodType<FramePart> = z.object({
  p: z.literal('frame'),
  ...placed,
  dir: z.enum(['H', 'V']),
  gap: Px,
  pad: Four,
  align: z.enum(['MIN', 'CENTER', 'MAX']),
  justify: z.enum(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN']),
  fill: Color.optional(),
  stroke: Color.optional(),
  sw: z.union([Px, Four]).optional(),
  r: Px.optional(),
  shadow: z
    .array(z.tuple([Px, Px, Px, Px, Color, z.number()]))
    .max(4)
    .optional(),
  opacity: z.number().min(0).max(1).optional(),
  ring: z.object({ c: Color, w: Px }).optional(),
  min: Px.optional(),
  max: Px.optional(),
  kids: z.array(PartSchema).max(100),
});
const LeafSchema = z.discriminatedUnion('p', [
  z.object({
    p: z.literal('text'),
    ...placed,
    s: z.string().max(200),
    f: z.tuple([Px, Px, Px, z.string().max(40)]),
    c: Color,
    al: z.enum(['center', 'right']).optional(),
    u: z.literal(true).optional(),
  }),
  z.object({
    p: z.enum(['icon', 'image']),
    ...placed,
    src: SourceSchema,
    c: Color.optional(),
    r: Px.optional(),
  }),
  z.object({ p: z.enum(['line', 'check', 'chevron', 'dot']), ...placed, c: Color }),
  z.object({
    p: z.literal('use'),
    ...placed,
    set: z.string().max(60),
    v: z.string().max(120),
    s: z.array(z.string().max(200)).max(40).optional(),
    icons: z.object({ lead: SourceSchema.nullable(), trail: SourceSchema.nullable() }).optional(),
  }),
]);

const BoxSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
/** Atomic levels: each is made of instances of the ones before it. */
export const LEVELS = ['Atoms', 'Molecules', 'Organisms'] as const;
export type Level = (typeof LEVELS)[number];
/** The only variant properties, in this order. */
export const PROPS = ['Size', 'Variant', 'State'] as const;

export const KitVariantSchema = z.object({
  key: z.string().max(120),
  props: z.partialRecord(z.enum(PROPS), z.string().max(30)),
  /** Size in the kit, in pixels. */
  w: Px,
  h: Px,
  part: FrameSchema,
  /** The surface it is shown on: Light or Dark. */
  surface: z.enum(['Light', 'Dark']),
  /** `site`: seen like this. `combined`: its size and its look were both seen, but not together. */
  from: z.enum(['site', 'combined']),
  uses: z
    .array(z.object({ frameId: z.string().max(40), box: BoxSchema }))
    .max(200)
    .optional(),
});
export const A11yFindingSchema = z.object({
  variant: z.string().max(80),
  rule: z.enum([
    'text-contrast',
    'non-text-contrast',
    'focus-visible',
    'target-size',
    'color-only',
    'no-name',
  ]),
  found: z.string().max(40),
  need: z.string().max(40),
  suggest: z.string().max(9).optional(),
});
const Line = z.string().max(300);
const DocSchema = z.object({
  purpose: Line,
  anatomy: z.array(Line).max(12),
  /** Size, height, padding, gap, radius, text: one row per size. */
  sizes: z.array(z.array(z.string().max(60)).length(6)).max(6),
  properties: z.array(Line).max(8),
  fromSite: z.array(z.string().max(30)).max(12),
  notOnSite: z.array(z.string().max(30)).max(12),
  notes: z.array(Line).max(8),
  behavior: Line,
  use: Line,
  avoid: Line,
});
export type Doc = z.infer<typeof DocSchema>;
export const KitSetSchema = z.object({
  key: z.string().max(60),
  level: z.enum(LEVELS),
  name: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[\w ./-]+$/),
  uses: z.number().int(),
  screens: z.number().int(),
  variants: z.array(KitVariantSchema).min(1).max(30),
  doc: DocSchema,
  a11y: z.array(A11yFindingSchema).max(12),
});
export const KitDroppedSchema = z.object({
  kind: z.string().max(20),
  reason: z.enum(['not-a-control', 'invisible', 'rare', 'not-measured']),
  count: z.number().int(),
});
export const KitSchema = z.object({
  version: z.literal(2),
  /** The backgrounds the components sit on. */
  palette: z
    .object({ light: z.string().regex(/^#[0-9a-f]{6}$/i), dark: z.string().regex(/^#[0-9a-f]{6}$/i) })
    .optional(),
  sets: z.array(KitSetSchema).max(60),
  /** What deriving left out, and why. Counts only. */
  dropped: z.array(KitDroppedSchema).max(60).optional(),
});
export type Kit = z.infer<typeof KitSchema>;
export type KitSet = z.infer<typeof KitSetSchema>;
export type KitVariant = z.infer<typeof KitVariantSchema>;
export type KitDropped = z.infer<typeof KitDroppedSchema>;
