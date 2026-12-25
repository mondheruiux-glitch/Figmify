import { hslOf, nearestColor } from './colors.js';
import { contrastRatio, luminance } from './contrast.js';
import type { Box, UiKind, UiStyle } from './kit-types.js';

/**
 * Accessibility checks on the components of a kit, against WCAG 2.2 AA. Pure functions over styles lmcap
 * already captured: nothing is measured on the site again and no colour is ever changed. A suggested
 * colour is a proposal that goes into the documentation, never into the component.
 */
export type A11yRule =
  'text-contrast' | 'non-text-contrast' | 'focus-visible' | 'target-size' | 'color-only' | 'no-name';

export interface A11yIssue {
  set: string;
  variant: string;
  rule: A11yRule;
  found: string;
  need: string;
  suggest?: string;
}

export interface A11yEntry {
  /** The variant key, e.g. "Type=Primary, State=Hover". */
  variant: string;
  state: string;
  kind: UiKind;
  /** Elements of one look share a group; used to compare a Current item with its Default. */
  group: string;
  box: Pick<Box, 'w' | 'h'>;
  style: UiStyle;
  /** Only the style fields the state changes. */
  delta?: Partial<UiStyle>;
  iconOnly?: boolean;
  /** True when an icon-only control has an accessible name. */
  named?: boolean;
  /** False for controls without text (checkbox, switch, icon button). Default true. */
  hasText?: boolean;
}

const FORM: UiKind[] = ['input', 'select', 'textarea', 'checkbox', 'radio', 'switch'];
const INTERACTIVE: UiKind[] = ['button', 'nav-item', 'tab', 'menu-toggle', 'tag', ...FORM];
const HEX = /#[0-9a-f]{6}/i;

const hexOf = (h: number, s: number, l: number) => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/**
 * The colour closest to `fg` (same hue and saturation, different lightness) that reaches `need` against `bg`.
 * The search goes away from the background first: darker on a light background, lighter on a dark one.
 */
export function suggestColor(fg: string, bg: string, need: number): string {
  const { h, s, l } = hslOf(fg);
  const darkerFirst = luminance(bg) > 0.4;
  for (let d = 0; d <= 1.0001; d += 0.005) {
    const order = darkerFirst ? [l - d, l + d] : [l + d, l - d];
    for (const x of order) {
      if (x < 0 || x > 1) continue;
      const c = hexOf(h, s, x);
      if (contrastRatio(c, bg) >= need) return c;
    }
  }
  return contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff';
}

const show = (r: number) => `${(Math.floor(r * 10) / 10).toFixed(1)}:1`;
const groundOf = (st: UiStyle) => st.bg ?? (st.backdrop && st.backdrop !== 'image' ? st.backdrop : null);
const isLarge = (st: UiStyle) => st.size >= 24 || (st.size >= 18.66 && st.weight >= 700);

/** The site's own colour nearest to `fg` that reaches `need`, or a new one when none does. */
function passing(fg: string, bg: string, need: number, tokens: string[]): string {
  const good = tokens.filter((t) => contrastRatio(t, bg) >= need);
  return good.length ? nearestColor(fg, good) : suggestColor(fg, bg, need);
}

export function auditSet(set: string, entries: A11yEntry[], tokens: string[] = []): A11yIssue[] {
  const out = new Map<string, A11yIssue>();
  const add = (e: A11yEntry, i: Omit<A11yIssue, 'set' | 'variant'>) => {
    const k = `${e.variant}|${i.rule}`;
    if (!out.has(k)) out.set(k, { set, variant: e.variant, ...i });
  };

  for (const e of entries) {
    const st = e.style;
    const ground = groundOf(st);

    // 1.4.3 Contrast (Minimum): text
    if (e.hasText !== false && ground) {
      const texts = st.textColors?.length ? st.textColors : [st.fg];
      const worst = texts.map((t) => ({ t, r: contrastRatio(t, ground) })).sort((a, b) => a.r - b.r)[0]!;
      const need = isLarge(st) ? 3 : 4.5;
      if (worst.r < need)
        add(e, {
          rule: 'text-contrast',
          found: show(worst.r),
          need: `${need}:1`,
          suggest: passing(worst.t, ground, need, tokens),
        });
    }

    // 1.4.11 Non-text Contrast: the edge of a form control
    if (FORM.includes(e.kind)) {
      const around = st.backdrop && st.backdrop !== 'image' ? st.backdrop : '#ffffff';
      const edges = [
        ...(st.border && st.borderW > 0 ? [st.border] : []),
        ...(st.bg && st.bg !== around ? [st.bg] : []),
      ];
      if (!edges.length) add(e, { rule: 'non-text-contrast', found: 'no border or fill', need: '3:1' });
      else {
        const best = Math.max(...edges.map((c) => contrastRatio(c, around)));
        if (best < 3)
          add(e, {
            rule: 'non-text-contrast',
            found: show(best),
            need: '3:1',
            suggest: passing(edges[0]!, around, 3, tokens),
          });
      }
    }

    // 2.4.7 / 2.4.13 Focus: the Focus state must show an outline or border, not only a fade
    if (e.state === 'Focus') {
      const outline = (e.delta && 'outline' in e.delta ? e.delta.outline : st.outline) ?? null;
      const borderChanged = !!e.delta && ('border' in e.delta || 'borderW' in e.delta);
      const around = st.backdrop && st.backdrop !== 'image' ? st.backdrop : '#ffffff';
      const colour = outline ? HEX.exec(outline)?.[0] : undefined;
      if (!outline && !borderChanged)
        add(e, {
          rule: 'focus-visible',
          found: e.delta && Object.keys(e.delta).length ? 'no outline or border change' : 'no change',
          need: 'a visible outline',
        });
      else if (colour && !outline?.endsWith(' auto') && contrastRatio(colour, around) < 3)
        add(e, {
          rule: 'focus-visible',
          found: show(contrastRatio(colour, around)),
          need: '3:1',
          suggest: passing(colour, around, 3, tokens),
        });
    }

    // 2.5.8 Target Size (Minimum)
    if (INTERACTIVE.includes(e.kind) && Math.min(e.box.w, e.box.h) < 24)
      add(e, { rule: 'target-size', found: `${e.box.w}×${e.box.h} px`, need: '24×24 px' });

    // 1.4.1 Use of Colour: a Current item that differs from its Default only in colour
    if (e.state === 'Current') {
      const base = entries.find((b) => b.group === e.group && b.state === 'Default');
      if (base) {
        const a = base.style;
        const same =
          a.weight === st.weight &&
          a.underline === st.underline &&
          a.size === st.size &&
          a.borderW === st.borderW &&
          a.radius === st.radius &&
          (a.outline === null) === (st.outline === null);
        if (same && (a.fg !== st.fg || a.bg !== st.bg))
          add(e, { rule: 'color-only', found: 'colour is the only change', need: 'a second cue' });
      }
    }

    // 4.1.2 Name, Role, Value
    if (e.iconOnly && !e.named) add(e, { rule: 'no-name', found: 'no accessible name', need: 'a label' });
  }
  return [...out.values()];
}
