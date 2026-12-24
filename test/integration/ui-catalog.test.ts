import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callUi } from '../../src/capture/ui-states.js';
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

async function collect() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${fx.base}/ui-catalog`);
  const ui = await callUi(page, { op: 'collect', max: 400, probes: 24 });
  await page.close();
  return ui;
}

describe('uiPage: components beyond the first kit', () => {
  it('finds navigation, data display, feedback and overlay components', async () => {
    const ui = await collect();
    const kinds = new Set(ui.els.map((e) => e.kind));
    for (const k of [
      'sidebar',
      'breadcrumb',
      'pagination',
      'menu-toggle',
      'table',
      'list',
      'tag',
      'avatar',
      'progress',
      'stat',
      'alert',
      'accordion',
    ])
      expect(kinds, k).toContain(k);
    expect(kinds).not.toContain('dialog'); // a closed dialog is not shown, so it is not found
  });

  it('reads button traits', async () => {
    const buttons = (await collect()).els.filter((e) => e.kind === 'button');
    const by = (label: string) => buttons.find((b) => b.label === label)!;
    expect(by('Get a quote').traits?.emphasis).toBe('high');
    expect(by('Compare').traits?.emphasis).toBe('medium');
    expect(by('Learn more').traits?.emphasis).toBe('low');
    expect(by('Read terms').traits?.emphasis).toBe('none');
    expect(buttons.find((b) => b.traits?.iconOnly)).toBeTruthy();
    expect(buttons.find((b) => b.traits?.destructive)?.label).toBe(''); // the label is never kept
    expect(by('Lead icon').traits?.iconPos).toBe('leading');
    expect(by('Trail icon').traits?.iconPos).toBe('trailing');
  });

  it('reads input types and the parts around a field', async () => {
    const inputs = (await collect()).els.filter((e) => e.kind === 'input');
    expect(inputs.map((i) => i.traits?.inputType)).toEqual(['search', 'password', 'date', 'text']);
    expect(inputs[0]!.parts?.label).toBeTruthy();
    expect(inputs[0]!.parts?.helper).toBeTruthy();
    expect(inputs[1]!.parts?.error).toBeTruthy();
    expect(inputs[1]!.parts?.helper).toBeUndefined();
  });

  it('reads card traits', async () => {
    const cards = (await collect()).els.filter((e) => e.kind === 'card');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.traits).toMatchObject({ hasImage: true, hasPrice: true });
    expect(cards[1]!.traits?.hasAvatar).toBe(true);
    expect(cards[2]!.traits?.hasNumber).toBe(true);
  });
});
