import type { Page } from 'playwright';
import type { UiFacts, UiState, UiStyle } from '../design/kit-types.js';
import { log } from '../log.js';
import { uiPage, type UiPageArg } from './page-ui-facts.js';

/** Typed page.evaluate for the UI kit page script. */
export const callUi = (page: Page, arg: UiPageArg) => page.evaluate(uiPage, arg);

const PSEUDO: Record<UiState, string[]> = {
  hover: ['hover'],
  focus: ['focus', 'focus-visible'],
  pressed: ['hover', 'active'],
};

/**
 * Reads hover / focus / pressed styles by forcing the pseudo-classes through CDP. No mouse, keyboard or focus
 * event is dispatched, so no page handler runs and nothing is clicked or submitted. Marks are always removed.
 */
export async function probeUiStates(
  page: Page,
  ui: UiFacts,
  states: UiState[],
  budgetMs = 1500,
): Promise<UiFacts> {
  const t0 = Date.now();
  const probes = ui.els.filter((e) => e.probe !== undefined);
  if (!probes.length || !states.length) {
    await callUi(page, { op: 'clear' }).catch(() => {});
    return ui;
  }
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    for (const e of probes) {
      if (Date.now() - t0 > budgetMs) break;
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[data-lmcap-probe="${e.probe}"]`,
      });
      if (!nodeId) continue;
      for (const s of states) {
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: PSEUDO[s] });
        const after = (await callUi(page, { op: 'read', probe: e.probe })).style;
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
        if (!after) continue;
        const diff: Partial<UiStyle> = {};
        for (const k of Object.keys(after) as Array<keyof UiStyle>)
          if (k !== 'h' && k !== 'backdrop' && JSON.stringify(after[k]) !== JSON.stringify(e.style[k]))
            (diff as Record<string, unknown>)[k] = after[k];
        if (Object.keys(diff).length) (ui.states[e.group] ??= {})[s] = diff;
      }
    }
  } catch (err) {
    log('warn', 'ui.states', { error: String(err).slice(0, 120) });
  } finally {
    await callUi(page, { op: 'clear' }).catch(() => {});
    await cdp.detach().catch(() => {});
  }
  return ui;
}
