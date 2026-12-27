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

/**
 * Runs in the page: what each visible element says or points to (its own text, link or picture), with no place in the
 * page, so that the same menu reads the same on any page.
 */
export function visibleContent(): string[] {
  const out: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
    const text = Array.from(el.childNodes, (n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const link = el as { href?: unknown; src?: unknown };
    const to =
      typeof link.href === 'string'
        ? link.href
        : typeof link.src === 'string'
          ? link.src
          : (el.getAttribute('alt') ?? el.getAttribute('aria-label') ?? '');
    if (text || to) out.push(`${el.tagName}|${text.slice(0, 80)}|${to.slice(0, 200)}`);
  }
  return out;
}
