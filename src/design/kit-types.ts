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
}
/** Boxes of the parts around a form control. */
export interface UiParts {
  label?: Box;
  helper?: Box;
  error?: Box;
}
export interface UiEl {
  kind: UiKind;
  box: Box;
  label: string;
  group: string;
  region: 'nav' | 'header' | 'footer' | 'aside' | 'main' | 'body';
  flags: { disabled?: true; current?: true; selected?: true; checked?: true; placeholder?: true };
  style: UiStyle;
  probe?: number;
  traits?: UiTraits;
  parts?: UiParts;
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

const BoxSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export const CATEGORIES = [
  'Navigation',
  'Buttons',
  'Links',
  'Forms',
  'Tabs',
  'Badges',
  'Cards',
  'Footer',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const KitVariantSchema = z.object({
  key: z.string().max(120),
  props: z.record(z.string(), z.string().max(30)),
  src: z.object({ frameId: z.string().max(40), box: BoxSchema }),
  delta: z.record(z.string(), z.unknown()).optional(),
  label: z.string().max(40),
  /** The surface the variant is shown on in the kit: Light or Dark. Absent in kits made before Plan 9. */
  surface: z.enum(['Light', 'Dark']).optional(),
  uses: z
    .array(z.object({ frameId: z.string().max(40), box: BoxSchema, label: z.string().max(40) }))
    .max(200)
    .optional(),
});
const DocSchema = z.object({
  name: z.string().max(300),
  purpose: z.string().max(300),
  anatomy: z.string().max(300),
  properties: z.string().max(300),
  states: z.string().max(300),
  behavior: z.string().max(300),
  usage: z.string().max(300),
  accessibility: z.string().max(300),
  dev: z.string().max(300),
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
export const KitSetSchema = z.object({
  key: z.string().max(60),
  category: z.enum(CATEGORIES),
  name: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[\w ./-]+$/),
  description: z.string().max(200),
  uses: z.number().int(),
  screens: z.number().int(),
  variants: z.array(KitVariantSchema).min(1).max(48),
  /** Documentation text and accessibility findings. Absent in kits made before Plan 10. */
  /** The page section this set is shown in, e.g. "02 · Buttons & Actions". Absent in kits made before Plan 10. */
  page: z.string().max(60).optional(),
  /** The default variant's captured style, for the fidelity check of `kit-audit`. */
  fid: z
    .object({
      h: z.number(),
      radius: z.number(),
      size: z.number(),
      bg: z.string().max(9).nullable(),
    })
    .optional(),
  doc: DocSchema.optional(),
  a11y: z.array(A11yFindingSchema).max(12).optional(),
});
export const KitDroppedSchema = z.object({
  kind: z.string().max(20),
  reason: z.enum(['not-a-control', 'duplicate', 'invisible', 'opacity-only']),
  count: z.number().int(),
});
export const KitSchema = z.object({
  version: z.literal(1),
  sets: z.array(KitSetSchema).max(40),
  /** What deriving left out, and why. Counts only. */
  dropped: z.array(KitDroppedSchema).max(40).optional(),
});
export type Kit = z.infer<typeof KitSchema>;
export type KitSet = z.infer<typeof KitSetSchema>;
export type KitVariant = z.infer<typeof KitVariantSchema>;
export type KitDropped = z.infer<typeof KitDroppedSchema>;
