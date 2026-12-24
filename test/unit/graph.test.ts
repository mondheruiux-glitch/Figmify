import { describe, expect, it } from 'vitest';
import { adjacency, buildEdges, shortestPath } from '../../src/structure/graph.js';
import { persistStructureFacts } from '../../src/structure/persist.js';
import { Store } from '../../src/store/db.js';
import type { AnchorFact } from '../../src/structure/types.js';

const a = (href: string, region: AnchorFact['region'], cta = false): AnchorFact => ({ href, region, cta });
const routes = [
  {
    id: 'r_home',
    canonical: 'https://s.test/',
    anchors: [
      a('https://s.test/shop', 'nav'),
      a('https://s.test/shop', 'nav'),
      a('https://s.test/shop?utm_source=x', 'main', true),
      a('https://other.test/', 'footer'),
      a('https://s.test/', 'header'),
    ],
  },
  { id: 'r_shop', canonical: 'https://s.test/shop', anchors: [a('https://s.test/p/1', 'main')] },
  { id: 'r_p1', canonical: 'https://s.test/p/1', anchors: [a('https://s.test/cart', 'main', true)] },
  { id: 'r_cart', canonical: 'https://s.test/cart' },
];
const resolve = (href: string) => {
  const u = new URL(href);
  return u.host === 's.test' ? `https://s.test${u.pathname}` : null;
};

describe('graph', () => {
  it('aggregates edges per region and drops off-site and self links', () => {
    const edges = buildEdges(routes, resolve);
    expect(edges).toContainEqual({ from: 'r_home', to: 'r_shop', region: 'nav', cta: false, n: 2 });
    expect(edges).toContainEqual({ from: 'r_home', to: 'r_shop', region: 'main', cta: true, n: 1 });
    expect(edges.some((e) => e.to === 'r_home')).toBe(false);
  });
  it('finds the shortest path within a limit', () => {
    const adj = adjacency(buildEdges(routes, resolve));
    expect(shortestPath(adj, 'r_home', 'r_cart')).toEqual(['r_home', 'r_shop', 'r_p1', 'r_cart']);
    expect(shortestPath(adj, 'r_home', 'r_cart', 2)).toBeNull();
    expect(shortestPath(adj, 'r_cart', 'r_home')).toBeNull();
  });
});

describe('store and persist', () => {
  it('stores edges and facts, adding counts on conflict', () => {
    const store = new Store(':memory:');
    const run = store.createRun({ startUrl: 'https://s.test/', fileKey: 'k', fileUrl: 'u', config: {} });
    store.addLinks(run.id, [{ from: 'r_a', to: 'r_b', region: 'nav', cta: false, n: 2 }]);
    store.addLinks(run.id, [{ from: 'r_a', to: 'r_b', region: 'nav', cta: false, n: 1 }]);
    expect(store.listLinks(run.id)).toEqual([{ from: 'r_a', to: 'r_b', region: 'nav', cta: false, n: 3 }]);
    store.setRouteFacts(run.id, 'r_a', { signals: null, navOrder: ['r_b'] });
    expect(store.listRouteFacts(run.id).get('r_a')).toEqual({ signals: null, navOrder: ['r_b'] });
  });

  it('persists discovery anchors as edges and nav order', () => {
    const store = new Store(':memory:');
    const run = store.createRun({ startUrl: 'https://s.test/', fileKey: 'k', fileUrl: 'u', config: {} });
    routes.forEach((r, i) =>
      store.upsertRoute(run.id, {
        canonical: r.canonical,
        fetchUrl: r.canonical,
        depth: 1,
        source: 'link',
        template: '/',
        ord: i,
      }),
    );
    const sig = {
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
    };
    const out = persistStructureFacts(
      store,
      run.id,
      routes.map((r) => ({ ...r, signals: sig })),
      false,
    );
    expect(out.edges).toBe(4);
    const ids = new Map(store.listRoutes(run.id).map((r) => [r.canonical, r.id]));
    expect(store.listRouteFacts(run.id).get(ids.get('https://s.test/')!)!.navOrder).toEqual([
      ids.get('https://s.test/shop'),
    ]);
  });
});
