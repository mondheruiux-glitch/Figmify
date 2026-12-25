import { buildRunConfig } from '../../src/config/load.js';
import { Store } from '../../src/store/db.js';
import type { PageSignals } from '../../src/structure/types.js';

export const sig = (p: Partial<PageSignals> = {}): PageSignals => ({
  password: false,
  email: false,
  search: false,
  product: false,
  article: false,
  table: false,
  forms: 0,
  inputs: 0,
  prices: 0,
  h1: '',
  jsonLd: [],
  ...p,
});

export function seedRun(db = ':memory:') {
  const store = new Store(db);
  const config = buildRunConfig({
    url: 'https://s.test/',
    figma: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site',
    authorized: true,
    viewports: 'desktop',
  });
  const run = store.createRun({ startUrl: config.startUrl, fileKey: 'k', fileUrl: 'u', config });
  const add = (path: string, title: string, ord: number, template = path, skip?: string, source = 'link') => {
    const row = store.upsertRoute(run.id, {
      canonical: `https://s.test${path}`,
      fetchUrl: `https://s.test${path}`,
      depth: path === '/' ? 0 : 1,
      source: source as 'link',
      template,
      ord,
    });
    store.updateRoute(row.id, {
      title,
      httpStatus: 200,
      ...(skip ? { status: 'skipped' as const, skipReason: skip, duplicateOf: 'https://s.test/blog/a' } : {}),
    });
    return row.id;
  };
  const home = add('/', 'Lamps', 0, '/', undefined, 'start');
  const pricing = add('/pricing', 'Pricing | Lamps', 1);
  const login = add('/login', 'Sign in', 2);
  const blogA = add('/blog/a', 'A', 3, '/blog/:item');
  const blogB = add('/blog/b', 'B', 4, '/blog/:item', 'template-sample-limit');
  store.addLinks(run.id, [
    { from: home, to: pricing, region: 'nav', cta: false, n: 1 },
    { from: pricing, to: login, region: 'main', cta: true, n: 1 },
    { from: home, to: blogB, region: 'main', cta: false, n: 1 },
  ]);
  store.setRouteFacts(run.id, home, { signals: sig(), navOrder: [pricing] });
  store.setRouteFacts(run.id, login, { signals: sig({ password: true, forms: 1, inputs: 1 }), navOrder: [] });
  for (const id of [home, pricing, login, blogA]) store.ensureJob(run.id, id, 'desktop', '', 0);
  return { store, run, config, home, pricing, login, blogA };
}
