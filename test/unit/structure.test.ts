import { describe, expect, it } from 'vitest';
import { buildAreas, displayName, screenCodes } from '../../src/structure/areas.js';
import { collectionParents, roleOf } from '../../src/structure/roles.js';
import { siteKind } from '../../src/structure/site-kind.js';
import type { PageSignals, Role, RouteInfo } from '../../src/structure/types.js';

const sig = (p: Partial<PageSignals> = {}): PageSignals => ({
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
let n = 0;
const route = (path: string, title: string, p: Partial<RouteInfo> = {}): RouteInfo => ({
  id: `r_${++n}`,
  canonical: `https://s.test${path}`,
  path,
  template: path,
  title,
  depth: path.split('/').filter(Boolean).length,
  httpStatus: 200,
  signals: sig(),
  templateCount: 1,
  ...p,
});

const home = route('/', 'Lamps & Co');
const shop = route('/shop', 'Shop | Lamps & Co');
const prod = route('/shop/brass-lamp', 'Brass lamp | Lamps & Co', {
  template: '/shop/:item',
  templateCount: 40,
  signals: sig({ product: true, prices: 1 }),
});
const cart = route('/cart', 'Your bag');
const login = route('/account/login', 'Sign in', { signals: sig({ password: true, forms: 1, inputs: 2 }) });
const orders = route('/account/orders', 'Orders', { signals: sig({ table: true }) });
const privacy = route('/privacy', 'Privacy policy');
const terms = route('/terms', 'Terms');
const journal = route('/journal', 'Journal');
const post = route('/journal/how-to-pick-a-lamp-for-your-desk', 'How to pick', {
  template: '/journal/:item',
  templateCount: 12,
  signals: sig({ article: true }),
});
const all = [home, shop, prod, cart, login, orders, privacy, terms, journal, post];
const parents = collectionParents(all);
const roles = new Map<string, Role>(all.map((r) => [r.id, roleOf(r, parents)]));

describe('roles and site kind', () => {
  it('classifies pages from URL patterns and signals', () => {
    expect(Object.fromEntries(all.map((r) => [r.path, roles.get(r.id)]))).toEqual({
      '/': 'home',
      '/shop': 'listing',
      '/shop/brass-lamp': 'product',
      '/cart': 'cart',
      '/account/login': 'auth',
      '/account/orders': 'account',
      '/privacy': 'legal',
      '/terms': 'legal',
      '/journal': 'listing',
      '/journal/how-to-pick-a-lamp-for-your-desk': 'article',
    });
  });
  it('detects an online shop', () => {
    expect(siteKind(all, roles, 0)).toBe('ecommerce');
  });
  it('detects docs and apps', () => {
    const docs = ['/docs', '/docs/install', '/docs/api', '/docs/cli'].map((p) => route(p, p));
    const dr = new Map(docs.map((r) => [r.id, roleOf(r, new Set())] as const));
    expect(siteKind(docs, dr, 0)).toBe('docs');
    const app = [
      route('/dashboard', 'Dashboard'),
      route('/settings', 'Settings'),
      route('/login', 'Login', { signals: sig({ password: true }) }),
    ];
    const ar = new Map(app.map((r) => [r.id, roleOf(r, new Set())] as const));
    expect(siteKind(app, ar, 2)).toBe('app');
  });
  it('falls back to marketing and detects saas', () => {
    const m = [route('/', 'Home'), route('/about', 'About'), route('/work', 'Work')];
    const mr = new Map(m.map((r) => [r.id, roleOf(r, new Set())] as const));
    expect(siteKind(m, mr, 0)).toBe('marketing');
    const s = [...m, route('/pricing', 'Pricing'), route('/signup', 'Sign up')];
    const sr = new Map(s.map((r) => [r.id, roleOf(r, new Set())] as const));
    expect(siteKind(s, sr, 0)).toBe('saas');
  });
});

describe('areas', () => {
  const areas = buildAreas(all, roles, home.id, [shop.id, journal.id, cart.id]);
  it('follows the header navigation first, then roles, then leftovers', () => {
    expect(areas.map((a) => a.name)).toEqual(['Home', 'Shop', 'Journal', 'Your bag', 'Account', 'Legal']);
    expect(areas.find((a) => a.name === 'Shop')!.routes).toEqual([shop.id, prod.id]);
    expect(areas.find((a) => a.name === 'Account')!.routes).toEqual([login.id, orders.id]);
  });
  it('places every route exactly once', () => {
    const placed = areas.flatMap((a) => a.routes);
    expect(new Set(placed).size).toBe(all.length);
    expect(placed).toHaveLength(all.length);
  });
  it('numbers screens by area and order', () => {
    const codes = screenCodes(areas);
    expect(codes.get(home.id)).toBe('1.01');
    expect(codes.get(prod.id)).toBe('2.02');
  });
  it('caps the number of areas by merging the smallest into Other pages', () => {
    const few = buildAreas(all, roles, home.id, [shop.id, journal.id, cart.id], 3);
    expect(few).toHaveLength(3);
    expect(few[0]!.name).toBe('Home');
    expect(few.at(-1)!.name).toBe('Other pages');
    expect(few.flatMap((a) => a.routes)).toHaveLength(all.length);
  });
  it('makes short display names', () => {
    expect(displayName('Brass lamp | Lamps & Co', '/shop/brass-lamp')).toBe('Brass lamp');
    expect(displayName('', '/shop/brass-lamp')).toBe('Brass Lamp');
    expect(displayName('', '/')).toBe('Home');
  });
});
