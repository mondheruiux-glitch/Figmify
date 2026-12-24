// Page functions. Each one is passed to page.evaluate, so each is self-contained: no imports, no outer variables.

export interface Completeness {
  placeholders: number;
  skeletons: number;
  hiddenContent: number;
}

export function pageCompleteness(o: { minPx: number; maxPageHeight: number }): Completeness {
  const MEDIA = 'img,svg,video,canvas,iframe,picture,input,textarea,select,object,embed';
  const CONTENT = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figure,img,picture,video,button,a,label,td,th';
  const docTop = (r: DOMRect) => r.top + window.scrollY;
  const shown = (cs: CSSStyleDeclaration) => cs.display !== 'none' && cs.visibility !== 'hidden';
  const inFlow = (cs: CSSStyleDeclaration) => cs.position !== 'absolute' && cs.position !== 'fixed';

  const empty = new Set<Element>();
  for (const el of Array.from(document.body.querySelectorAll('div,section,article,main,aside'))) {
    const r = el.getBoundingClientRect();
    if (r.height < o.minPx || r.width < window.innerWidth * 0.5 || docTop(r) > o.maxPageHeight) continue;
    const cs = getComputedStyle(el);
    if (!shown(cs) || !inFlow(cs) || cs.backgroundImage !== 'none') continue;
    if ((el.textContent ?? '').trim() || el.querySelector(MEDIA)) continue;
    empty.add(el);
  }
  let placeholders = 0;
  for (const el of empty) {
    let outermost = true;
    for (let a = el.parentElement; a; a = a.parentElement) {
      if (empty.has(a)) {
        outermost = false;
        break;
      }
    }
    if (outermost) placeholders++;
  }

  let skeletons = 0;
  for (const el of Array.from(
    document.querySelectorAll('[aria-busy="true"],[class*="skeleton" i],[data-loading="true"]'),
  )) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && docTop(r) <= o.maxPageHeight && shown(getComputedStyle(el)))
      skeletons++;
  }

  const hiders = new Set<Element>();
  for (const el of Array.from(document.body.querySelectorAll(CONTENT))) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || docTop(r) > o.maxPageHeight) continue;
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (!inFlow(cs)) break; // overlays, menus, tooltips are hidden on purpose
      if (Number(cs.opacity) < 0.1 || cs.visibility === 'hidden') {
        hiders.add(a);
        break;
      }
    }
  }
  return { placeholders, skeletons, hiddenContent: hiders.size };
}

/** Records the time of the last DOM change, so the caller can tell a quiet page from a busy one. Idempotent. */
export function installMutationClock(): void {
  const w = window as unknown as { __lmcapMut?: number; __lmcapMO?: MutationObserver };
  w.__lmcapMut = performance.now();
  if (w.__lmcapMO) return;
  w.__lmcapMO = new MutationObserver(() => {
    w.__lmcapMut = performance.now();
  });
  w.__lmcapMO.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'src'],
  });
}

export function mutationAge(): number {
  const w = window as unknown as { __lmcapMut?: number };
  return performance.now() - (w.__lmcapMut ?? 0);
}

/**
 * Shows in-flow content that is still hidden by an entrance animation (stuck, or reversed by scrolling back up).
 * Positioned overlays are left alone. GSAP ScrollTrigger timelines, when present, are jumped to their end first.
 */
export function revealStuckContent(maxPageHeight: number): number {
  const CONTENT = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figure,img,picture,video,button,a,label,td,th';
  const st = (
    window as unknown as {
      ScrollTrigger?: {
        getAll?: () => Array<{
          animation?: { progress?: (n: number) => void };
          disable?: (revert: boolean) => void;
        }>;
      };
    }
  ).ScrollTrigger;
  try {
    for (const t of st?.getAll?.() ?? []) {
      t.animation?.progress?.(1);
      t.disable?.(false); // keep the end state when the page scrolls back to the top
    }
  } catch {
    /* a site's own ScrollTrigger build may differ; the generic pass below still runs */
  }
  const hiders = new Set<HTMLElement>();
  for (const el of Array.from(document.body.querySelectorAll(CONTENT))) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.top + window.scrollY > maxPageHeight) continue;
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.position === 'absolute' || cs.position === 'fixed') break;
      if (Number(cs.opacity) < 0.1 || cs.visibility === 'hidden') {
        if (a instanceof HTMLElement) hiders.add(a);
        break;
      }
    }
  }
  for (const a of hiders) {
    const cs = getComputedStyle(a);
    a.style.setProperty('opacity', '1', 'important');
    if (cs.visibility === 'hidden') a.style.setProperty('visibility', 'visible', 'important');
    // Reset entrance offsets (translate/scale) but keep rotations and skews.
    const m = cs.transform.match(/^matrix\(([^)]+)\)$/);
    if (m) {
      const [, b, c] = m[1]!.split(',').map(Number);
      if (b === 0 && c === 0) a.style.setProperty('transform', 'none', 'important');
    }
  }
  return hiders.size;
}
