export interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hslOf(hex: string): Hsl {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/** Relative luminance (WCAG). */
export function luminance(hex: string): number {
  const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const HUES: Array<[number, string]> = [
  [15, 'red'],
  [45, 'orange'],
  [70, 'yellow'],
  [160, 'green'],
  [195, 'teal'],
  [255, 'blue'],
  [285, 'indigo'],
  [330, 'purple'],
  [346, 'pink'],
  [361, 'red'],
];
export function hueFamily(h: number): string {
  return HUES.find(([max]) => h < max)![1];
}

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
/** Lightness 1 → 50 (lightest), 0 → 950 (darkest). */
export function lightStep(l: number): number {
  return STEPS[Math.min(STEPS.length - 1, Math.max(0, Math.round((1 - l) * (STEPS.length - 1))))]!;
}

/** How colourful a colour looks, 0 to 1. HSL saturation is misleading for very light and very dark colours. */
export function chroma(hex: string): number {
  const c = rgbOf(hex);
  return (Math.max(...c) - Math.min(...c)) / 255;
}
/** Greys, and greys with a slight tint. */
export const isNeutral = (hex: string): boolean => chroma(hex) < (hslOf(hex).l > 0.9 ? 0.058 : 0.16);

/** The largest difference of two colours in one channel. */
export const apart = (a: string, b: string) => {
  const q = rgbOf(b);
  return Math.max(...rgbOf(a).map((v, i) => Math.abs(v - q[i]!)));
};
/** The token colour nearest to a colour, or the colour itself when there are none. */
export const nearestColor = (hex: string, list: string[]) =>
  list.reduce((best, h) => (apart(h, hex) < apart(best, hex) ? h : best), list[0] ?? hex);
