/** Runs in the page: DOM paths of currently visible elements. */
export function visibleSet(): string[] {
  const out: string[] = [];
  const walk = (el: Element, path: string) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      cs.contentVisibility === 'hidden' ||
      r.width === 0 ||
      r.height === 0
    )
      return;
    const p = `${path}/${el.tagName.toLowerCase()}${el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0}`;
    out.push(p);
    const closedDetails = el.tagName === 'DETAILS' && !el.hasAttribute('open');
    for (const c of Array.from(el.children)) {
      if (closedDetails && c.tagName !== 'SUMMARY') continue;
      walk(c, p);
    }
  };
  walk(document.body, '');
  return out;
}
