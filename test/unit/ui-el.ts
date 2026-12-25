import type { KitScreen } from '../../src/design/kit.js';
import type { UiEl, UiFacts, UiKind, UiNode, UiStyle } from '../../src/design/kit-types.js';

/** Measured elements for the kit tests, as `page-ui-facts` returns them. */
export const styleOf = (s: Partial<UiStyle> = {}): UiStyle => ({
  bg: '#0b62d6',
  fg: '#ffffff',
  border: null,
  borderW: 0,
  radius: 8,
  family: 'Inter',
  weight: 600,
  size: 14,
  h: 40,
  padX: 16,
  outline: null,
  underline: false,
  opacity: 1,
  backdrop: '#ffffff',
  textColors: [s.fg ?? '#ffffff'],
  ...s,
});
export const words = (s: string, b: UiNode['b'], more: Partial<UiNode> = {}): UiNode => ({
  t: 'text',
  b,
  s,
  f: [14, 600, 20, 'Inter'],
  c: '#ffffff',
  ...more,
});
let next = 0;
/** A control with its label in the middle of its box, and an icon before it when asked for. */
export function row(
  kind: UiKind,
  label: string,
  o: Partial<Omit<UiEl, 'style' | 'box'>> & {
    style?: Partial<UiStyle>;
    w?: number;
    h?: number;
    icon?: boolean;
    at?: [number, number];
  } = {},
): UiEl {
  const { style: s, w = 32 + label.length * 8, h = 40, icon, at = [0, 60 * next++], ...rest } = o;
  const style = styleOf({ h, ...s });
  const text = label.length * 8;
  const x = at[0] + (w - text - (icon ? 24 : 0)) / 2;
  const y = at[1] + (h - 20) / 2;
  const paint = {
    ...(style.bg ? { bg: style.bg } : {}),
    ...(style.border ? { bd: style.border, bw: style.borderW } : {}),
    ...(style.radius ? { r: style.radius } : {}),
  };
  return {
    kind,
    box: { x: at[0], y: at[1], w, h },
    label,
    group: `${kind}:${style.bg}${style.border}`,
    region: 'main',
    flags: {},
    style,
    tree: {
      t: 'box',
      b: [at[0], at[1], w, h],
      ...paint,
      k: [
        ...(icon ? [{ t: 'icon', b: [x, at[1] + (h - 16) / 2, 16, 16], c: style.fg } satisfies UiNode] : []),
        ...(label
          ? [
              words(label, [x + (icon ? 24 : 0), y, text, 20], {
                c: style.fg,
                f: [style.size, style.weight, 20, 'Inter'],
              }),
            ]
          : []),
      ],
    },
    ...rest,
  };
}
export const screen = (
  els: UiEl[],
  o: Partial<KitScreen> & { states?: UiFacts['states'] } = {},
): KitScreen => {
  const { states = {}, ...rest } = o;
  return {
    jobId: 'j1',
    frameId: '1:1',
    viewport: 'desktop',
    stateKey: null,
    ui: { els, icons: [], states },
    ...rest,
  };
};
