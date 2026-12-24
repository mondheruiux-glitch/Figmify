import type { Viewport } from '../config/viewports.js';

const toPx = (v: string, unit: string, root: number) =>
  unit.toLowerCase() === 'px' ? Number(v) : Number(v) * root;
const atLeast = (px: number) => Math.ceil(px); // width >= px  -> changes at ceil(px)
const above = (px: number) => Math.floor(px) + 1; // width > px or width <= px -> changes at floor(px)+1

export function extractWidthThresholds(conditions: string[], rootFontPx = 16): number[] {
  const out = new Set<number>();
  for (const c of conditions) {
    for (const m of c.matchAll(/\(\s*(min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)/gi)) {
      const px = toPx(m[2]!, m[3]!, rootFontPx);
      out.add(m[1]!.toLowerCase() === 'min' ? atLeast(px) : above(px));
    }
    for (const m of c.matchAll(/(?<![\d.a-z])width\s*(>=|>|<=|<)\s*([\d.]+)(px|em|rem)/gi)) {
      const px = toPx(m[2]!, m[3]!, rootFontPx);
      out.add(
        { '>=': atLeast(px), '>': above(px), '<': atLeast(px), '<=': above(px) }[
          m[1] as '>=' | '>' | '<' | '<='
        ],
      );
    }
    for (const m of c.matchAll(/([\d.]+)(px|em|rem)\s*(<=|<|>=|>)\s*width/gi)) {
      const px = toPx(m[1]!, m[2]!, rootFontPx);
      out.add(
        { '<=': atLeast(px), '<': above(px), '>': atLeast(px), '>=': above(px) }[
          m[3] as '>=' | '>' | '<' | '<='
        ],
      );
    }
  }
  return [...out].filter((n) => n > 0 && n < 10_000).sort((a, b) => a - b);
}

export function mediaConditionsFromCss(css: string): string[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@media\s+([^{]+)\{/gi)].map((m) => m[1]!.trim());
}

export const bandOf = (width: number, thresholds: number[]) => thresholds.filter((t) => width >= t).length;

export const deviceClass = (vp: Viewport) =>
  `${vp.isMobile ? 'm' : 'd'}${vp.hasTouch ? 't' : ''}@${vp.deviceScaleFactor}`;

/** Pairs worth checking: same band, same device class. Keep = protected size if one is in the group, else the widest. */
export function dedupeCandidates(
  viewports: Viewport[],
  thresholds: number[],
  protect: string[],
): Array<{ keep: string; drop: string }> {
  const groups = new Map<string, Viewport[]>();
  for (const vp of viewports) {
    const key = `${deviceClass(vp)}|${bandOf(vp.width, thresholds)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(vp);
  }
  const out: Array<{ keep: string; drop: string }> = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => b.width - a.width);
    const keep = sorted.find((v) => protect.includes(v.id)) ?? sorted[0]!;
    for (const v of sorted)
      if (v !== keep && !protect.includes(v.id)) out.push({ keep: keep.id, drop: v.id });
  }
  return out.sort(
    (a, b) => viewports.findIndex((v) => v.id === a.drop) - viewports.findIndex((v) => v.id === b.drop),
  );
}
