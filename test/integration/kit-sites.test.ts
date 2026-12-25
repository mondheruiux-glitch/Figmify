import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { N } from '../unit/figma-mock.js';
import { siteScene, type Site } from './site-scene.js';

// Three pages with nothing in common, so no rule of the kit can be made for one website.
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

const url = (name: string) => new URL(`../fixtures/sites/${name}.html`, import.meta.url).href;
/** The variables that colour a layer, or the layers in it. */
const colours = (n: N): string[] =>
  [n, ...n.findAll(() => true)].flatMap((l) =>
    (
      (Array.isArray(l.fills) ? l.fills : []) as Array<{ boundVariables?: { color?: { id: string } } }>
    ).flatMap((p) => p.boundVariables?.color?.id ?? []),
  );

describe.each(['shop', 'dashboard', 'docs'])('components of the %s site', (name) => {
  let site: Site;
  let first: Awaited<ReturnType<Site['run']>>;
  beforeAll(async () => {
    site = await siteScene(url(name), browser);
    first = await site.run();
  }, 60_000);

  it('follow every rule of the quality check', async () => {
    const { checks } = await site.audit();
    const kit = checks.filter((c) => /^components|^screens\.instances|^overlaps/.test(c.id));
    expect(kit.length).toBeGreaterThan(8);
    // 'site' findings are about the website itself: they are told, not repaired.
    expect(kit.filter((c) => !c.ok && c.level !== 'site')).toEqual([]);
  });

  it('replace the captured controls on the screen, and nothing moves', () => {
    const { swapped, inside, undone, notFound } = first['swap:a1']!;
    expect(undone).toBe(0);
    expect((swapped! + inside!) / (swapped! + inside! + notFound!)).toBeGreaterThanOrEqual(0.8);
    expect(site.frame.findAll((n) => n.type === 'INSTANCE').length).toBeGreaterThan(4);
  });

  it('share their colour variables with the screens', () => {
    const inComponents = new Set(
      site
        .comps()
        .findAll((n) => n.type === 'COMPONENT')
        .flatMap(colours),
    );
    const onScreen = new Set(colours(site.frame));
    const shared = [...inComponents].filter((v) => onScreen.has(v));
    expect(shared.length).toBeGreaterThan(1);
  });

  it('stay the same when the file is organized again', async () => {
    const count = () => site.figma.all().filter((n) => n.type === 'COMPONENT').length;
    const before = count();
    const again = await site.run();
    expect(again.kit).toMatchObject({ created: 0, updated: 0, removed: 0 });
    expect(again['swap:a1']).toMatchObject({ swapped: 0, undone: 0 });
    expect(count()).toBe(before);
  });
});
