/** Colour maths for the UI kit: which surface a component is shown on, and whether its text can be read there. */

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Relative luminance, WCAG 2.x: 0 is black, 1 is white. */
export function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** The text of a component is readable at 3:1 or more (the WCAG threshold for large text and UI parts). */
export const READABLE = 3;

export interface SurfaceInput {
  bg: string | null;
  backdrop?: string | 'image' | null;
  textColors?: string[];
}
export interface Palette {
  light: string;
  dark: string;
}
export interface SurfaceChoice {
  surface: 'Light' | 'Dark';
  ratio: number;
  readable: boolean;
}

/**
 * The surface a component is shown on in the kit.
 * - The surface is the one the component sits on: light on a light page, dark on a dark one. When its text cannot be seen
 *   there (a bar over a picture that was not measured), the other surface is taken.
 * Without a measured backdrop:
 * - A component with its own opaque background keeps it; its text is judged against that background. It is shown
 *   on the light surface unless its fill is so close to the light colour that its edge would vanish there.
 * - A component without a background shows its text straight on the surface: the surface with more contrast wins.
 * - A picture behind the component is not copied, so it is treated as a dark surface for light text and a light one for dark text.
 */
export function pickSurface(v: SurfaceInput, palette: Palette): SurfaceChoice {
  const texts = v.textColors && v.textColors.length ? v.textColors : [];
  const worst = (against: string) =>
    texts.length ? Math.min(...texts.map((t) => contrastRatio(t, against))) : 21;
  if (v.backdrop && v.backdrop !== 'image') {
    const own = luminance(v.backdrop) > 0.3 ? 'Light' : 'Dark';
    const on = (s: 'Light' | 'Dark') => worst(v.bg ?? palette[s === 'Light' ? 'light' : 'dark']);
    const other = own === 'Light' ? 'Dark' : 'Light';
    const surface = !v.bg && on(own) < 1.5 && on(other) > on(own) ? other : own;
    return { surface, ratio: on(surface), readable: on(surface) >= READABLE };
  }
  if (v.bg) {
    // Light is the default surface; only a component that would vanish on it (a near-white fill) moves to the dark one.
    const surface = contrastRatio(v.bg, palette.light) >= 1.5 ? 'Light' : 'Dark';
    const ratio = worst(v.bg);
    return { surface, ratio, readable: ratio >= READABLE };
  }
  const onLight = worst(palette.light);
  const onDark = worst(palette.dark);
  if (v.backdrop === 'image' && texts.length) {
    const light = texts.every((t) => luminance(t) > 0.5);
    return { surface: light ? 'Dark' : 'Light', ratio: light ? onDark : onLight, readable: true };
  }
  const surface = onLight >= onDark ? 'Light' : 'Dark';
  const ratio = Math.max(onLight, onDark);
  return { surface, ratio, readable: ratio >= READABLE };
}

/** The site's own lightest and darkest colours, taken from a list of hex colours. */
export function paletteOf(colors: string[]): Palette {
  const sorted = [...new Set(colors)].sort((a, b) => luminance(a) - luminance(b));
  return { light: sorted[sorted.length - 1] ?? '#ffffff', dark: sorted[0] ?? '#000000' };
}
