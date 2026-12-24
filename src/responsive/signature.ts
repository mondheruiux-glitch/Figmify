/**
 * Runs in the page. One token per visible element down to `maxDepth`: its DOM path (tag + sibling index)
 * and how many visible siblings sit beside it on the same row. A nav that becomes a hamburger, or three
 * columns that stack, change the token set; text reflow and fluid resizing do not. No size threshold is used,
 * because one relative to the viewport would itself differ between the two widths being compared.
 */
export function layoutSignature(maxDepth: number): string[] {
  const out: string[] = [];
  const isVisible = (el: Element, r: DOMRect) => {
    const cs = getComputedStyle(el);
    return (
      cs.display !== 'none' &&
      cs.visibility !== 'hidden' &&
      Number(cs.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0
    );
  };
  const walk = (el: Element, depth: number, path: string) => {
    if (depth > maxDepth) return;
    const kids = Array.from(el.children);
    const rects = kids.map((k) => k.getBoundingClientRect());
    kids.forEach((k, i) => {
      const r = rects[i]!;
      if (!isVisible(k, r)) return;
      let beside = 0;
      rects.forEach((s, j) => {
        if (j !== i && s.width > 0 && s.height > 0 && s.top < r.bottom - 1 && s.bottom > r.top + 1) beside++;
      });
      const p = `${path}/${k.tagName.toLowerCase()}${i}`;
      out.push(`${p}|${beside}`);
      walk(k, depth + 1, p);
    });
  };
  walk(document.body, 0, '');
  return out;
}

export function similarity(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
