import { describe, expect, it } from 'vitest';
import { resolveFlows } from '../../src/structure/flows.js';
import type { Edge, Role, RouteInfo } from '../../src/structure/types.js';

const r = (id: string, path: string, depth = 1): RouteInfo => ({
  id,
  canonical: `https://s.test${path}`,
  path,
  template: path,
  title: id,
  depth,
  httpStatus: 200,
  signals: null,
  templateCount: 1,
});
const routes = [
  r('home', '/', 0),
  r('shop', '/shop'),
  r('lamp', '/shop/lamp', 2),
  r('cart', '/cart'),
  r('login', '/login'),
  r('contact', '/contact'),
];
const roles = new Map<string, Role>([
  ['home', 'home'],
  ['shop', 'listing'],
  ['lamp', 'product'],
  ['cart', 'cart'],
  ['login', 'auth'],
  ['contact', 'contact'],
]);
const e = (from: string, to: string, region: Edge['region'] = 'main'): Edge => ({
  from,
  to,
  region,
  cta: false,
  n: 1,
});
const edges = [
  e('home', 'shop', 'nav'),
  e('shop', 'lamp'),
  e('lamp', 'cart'),
  e('home', 'login', 'header'),
  e('home', 'contact', 'footer'),
];
const base = { kind: 'ecommerce' as const, routes, roles, startId: 'home', maxFlows: 8, maxSteps: 8 };

describe('resolveFlows', () => {
  const flows = resolveFlows({ ...base, edges });
  it('builds the shop flow from real links and drops missing optional steps', () => {
    const buy = flows.find((f) => f.name === 'Browse and buy')!;
    expect(buy.steps.map((s) => s.route)).toEqual(['home', 'shop', 'lamp', 'cart']);
    expect(buy.linked).toEqual([true, true, true, true]);
  });
  it('adds the common flows that exist on this site', () => {
    expect(flows.map((f) => f.name)).toEqual(['Browse and buy', 'Sign in', 'Get in touch']);
    expect(flows.map((f) => f.id)).toEqual(['f1', 'f2', 'f3']);
  });
  it('marks required steps with no link path and skips unlinked optional ones', () => {
    const noLinks = resolveFlows({ ...base, edges: [] });
    const buy = noLinks.find((f) => f.name === 'Browse and buy')!;
    expect(buy.steps.map((s) => s.route)).toEqual(['home', 'lamp', 'cart']);
    expect(buy.linked).toEqual([true, false, false]);
  });
  it('inserts the one page a visitor passes through', () => {
    const viaShop = resolveFlows({
      ...base,
      edges: [e('home', 'shop', 'nav'), e('shop', 'lamp'), e('lamp', 'cart')],
      routes: routes.filter((x) => x.id !== 'shop').concat([{ ...r('shop', '/shop'), id: 'shop' }]),
      roles: new Map([...roles, ['shop', 'content' as Role]]),
    });
    expect(viaShop[0]!.steps.map((s) => s.route)).toEqual(['home', 'shop', 'lamp', 'cart']);
  });
  it('respects limits', () => {
    const one = resolveFlows({ ...base, edges, maxFlows: 1, maxSteps: 2 });
    expect(one).toHaveLength(1);
    expect(one[0]!.steps).toHaveLength(2);
  });

  it('gives a small site one short visit flow per main page instead of nothing', () => {
    const small = [
      r('home', '/', 0),
      r('pricing', '/pricing'),
      r('about', '/about'),
      r('team', '/about/team', 2),
    ];
    const smallRoles = new Map<string, Role>([
      ['home', 'home'],
      ['pricing', 'pricing'],
      ['about', 'about'],
      ['team', 'about'],
    ]);
    const smallEdges = [e('home', 'pricing', 'nav'), e('home', 'about', 'nav'), e('about', 'team')];
    const out = resolveFlows({
      kind: 'marketing',
      routes: small,
      roles: smallRoles,
      edges: smallEdges,
      startId: 'home',
      maxFlows: 8,
      maxSteps: 8,
      navOrder: ['pricing', 'about'],
    });
    expect(out.map((f) => f.name)).toEqual(['Visit pricing', 'about → team']);
    expect(out[1]!.steps.map((s) => s.route)).toEqual(['home', 'about', 'team']);
    expect(out.every((f) => f.linked.every(Boolean))).toBe(true);
  });

  it('keeps visit flow names within 40 characters and adds at most four', () => {
    const long = (id: string) => r(id, `/${'religion-spirituality-'.repeat(2)}${id}`);
    const pages = ['a', 'b', 'c', 'd', 'e', 'f'].map(long);
    const all = [r('home', '/', 0), ...pages];
    const edges2 = [
      ...pages.map((p) => e('home', p.id, 'nav')),
      ...pages.map((p, i) => e(p.id, pages[(i + 1) % pages.length]!.id)),
    ];
    const out = resolveFlows({
      kind: 'marketing',
      routes: all,
      roles: new Map<string, Role>([['home', 'home']]),
      edges: edges2,
      startId: 'home',
      maxFlows: 8,
      maxSteps: 8,
      navOrder: pages.map((p) => p.id),
    });
    expect(out.length).toBe(4);
    expect(out.every((f) => f.name.length <= 40)).toBe(true);
  });

  it('does not add visit flows when recipes already gave three or more', () => {
    const withNav = resolveFlows({ ...base, edges, navOrder: ['shop'] });
    expect(withNav.some((f) => f.name.startsWith('Visit'))).toBe(false);
  });
});
