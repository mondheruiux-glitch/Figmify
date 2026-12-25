import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

/** A fixture page, asking for another font than it does when one is given. */
function url(name: string, font?: string): string {
  const page = new URL(`../fixtures/sites/${name}.html`, import.meta.url);
  if (!font) return page.href;
  const file = join(mkdtempSync(join(tmpdir(), 'lmcap-font-')), `${name}.html`);
  writeFileSync(file, readFileSync(fileURLToPath(page), 'utf8').replace(/Inter(?=,\s)/g, `'${font}'`));
  return pathToFileURL(file).href;
}
/** The variables that colour a layer, or the layers in it. */
const colours = (n: N): string[] =>
  [n, ...n.findAll(() => true)].flatMap((l) =>
    (
      (Array.isArray(l.fills) ? l.fills : []) as Array<{ boundVariables?: { color?: { id: string } } }>
    ).flatMap((p) => p.boundVariables?.color?.id ?? []),
  );

// Text is not equally wide or high in every font, and not every computer has the same ones.
describe.each([
  { name: 'shop' },
  { name: 'dashboard' },
  { name: 'docs' },
  { name: 'shop', font: 'Liberation Serif' },
])('components of the $name site, font $font', ({ name, font }) => {
  let site: Site;
  let first: Awaited<ReturnType<Site['run']>>;
  beforeAll(async () => {
    site = await siteScene(url(name, font), browser);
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
