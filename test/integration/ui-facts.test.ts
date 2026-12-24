import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callUi, probeUiStates } from '../../src/capture/ui-states.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let browser: Browser;
beforeAll(async () => {
  fx = await startFixtureServer();
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await fx.close();
});

async function open() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${fx.base}/kit`);
  return page;
}

describe('uiPage', () => {
  it('finds kit elements with kinds, flags, styles and icons', async () => {
    const page = await open();
    const ui = await callUi(page, { op: 'collect', max: 300, probes: 24 });
    const kinds = (k: string) => ui.els.filter((e) => e.kind === k);
    expect(kinds('navbar')).toHaveLength(1);
    expect(kinds('nav-item').map((e) => e.label)).toEqual(['Home', 'About', 'Pricing']);
    expect(kinds('nav-item')[0]!.flags.current).toBe(true);
    expect(kinds('button').length).toBeGreaterThanOrEqual(5);
    expect(kinds('button').find((b) => b.flags.disabled)!.style.opacity).toBe(0.5);
    expect(kinds('button').find((b) => b.label === 'Get a quote')!.style.bg).toBe('#00c685');
    expect(kinds('link').map((e) => e.label)).toContain('Plain link');
    expect(kinds('badge')).toHaveLength(2);
    expect(kinds('card')).toHaveLength(2);
    expect(kinds('input')[0]!.flags.placeholder).toBe(true);
    expect(kinds('tab').find((t) => t.flags.selected)!.label).toBe('Monthly');
    expect(kinds('footer')).toHaveLength(1);
    expect(ui.els.some((e) => /delete/i.test(e.label))).toBe(false); // destructive text is never kept
    expect(ui.icons.map((i) => i.name)).toEqual(['Shield', '', 'Arrow']);
    expect(ui.icons[0]!.box.w).toBe(24);
    // the colour behind each element and the colours of its text
    expect(kinds('nav-item')[1]!.style.backdrop).toBe('#0a1a14');
    expect(kinds('nav-item')[1]!.style.textColors).toEqual(['#ffffff']);
    expect(kinds('button').find((b) => b.label === 'Get a quote')!.style.backdrop).toBe('#ffffff');
    expect(kinds('button').find((b) => b.label === 'Get a quote')!.style.textColors).toEqual(['#0a1a14']);
    const marked = ui.els.filter((e) => e.probe !== undefined);
    expect(new Set(marked.map((e) => e.group)).size).toBe(marked.length); // one probe per group
    expect(await page.locator('[data-lmcap-probe]').count()).toBe(marked.length);
    await page.close();
  });

  it('reads hover, focus and pressed styles without firing any event', async () => {
    const page = await open();
    await page.evaluate(() => {
      const w = window as unknown as { __events: number };
      w.__events = 0;
      for (const t of ['click', 'mousedown', 'mouseover', 'focus', 'pointerdown', 'focusin'])
        document.addEventListener(t, () => w.__events++, true);
    });
    const ui = await callUi(page, { op: 'collect', max: 300, probes: 24 });
    const out = await probeUiStates(page, ui, ['hover', 'focus', 'pressed']);
    const primary = out.els.find((e) => e.label === 'Get a quote')!;
    expect(out.states[primary.group]!.hover!.bg).toBe('#00a870');
    expect(out.states[primary.group]!.pressed!.bg).toBe('#008f5f');
    expect(out.states[primary.group]!.focus!.outline).toBe('#0a1a14 2');
    const nav = out.els.find((e) => e.kind === 'nav-item' && !e.flags.current)!;
    expect(out.states[nav.group]!.hover!.bg).toBe('#1f3a2f');
    expect(await page.evaluate(() => (window as unknown as { __events: number }).__events)).toBe(0);
    expect(await page.locator('[data-lmcap-probe]').count()).toBe(0);
    await page.close();
  });
});
