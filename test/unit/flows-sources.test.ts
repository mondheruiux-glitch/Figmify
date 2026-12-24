import { describe, expect, it } from 'vitest';
import { resolveFlowsDetailed, type FlowState } from '../../src/structure/flows.js';
import type { Edge, Role, RouteInfo } from '../../src/structure/types.js';

const r = (id: string, path: string, extra: Partial<RouteInfo> = {}): RouteInfo => ({
  id,
  canonical: `https://s.test${path}`,
  path,
  template: path,
  title: id[0]!.toUpperCase() + id.slice(1),
  depth: path === '/' ? 0 : 1,
  httpStatus: 200,
  signals: null,
  templateCount: 1,
  ...extra,
});
const click = (label: string, key = '#x') => ({ key, label });
const routes = [
  r('home', '/'),
  r('pricing', '/pricing'),
  r('signup', '/signup'),
  r('apply', '/apply'),
  r('vault', '/vault', { hidden: true, via: [{ route: 'home', click: click('Open the vault') }] }),
  r('deep', '/deep', {
    hidden: true,
    via: [
      { route: 'home', click: click('Open the vault') },
      { route: 'vault', click: click('Go deeper') },
    ],
  }),
  r('lonely', '/lonely', { hidden: true, via: [{ route: 'ghost', click: click('x') }] }),
];
const roles = new Map<string, Role>([
  ['home', 'home'],
  ['pricing', 'pricing'],
  ['signup', 'auth'],
  ['apply', 'form'],
  ['vault', 'content'],
  ['deep', 'content'],
  ['lonely', 'content'],
]);
const e = (from: string, to: string, extra: Partial<Edge> = {}): Edge => ({
  from,
  to,
  region: 'main',
  cta: false,
  n: 1,
  ...extra,
});
const edges = [
  e('home', 'pricing', { region: 'nav', trigger: 'See plans' }),
  e('pricing', 'signup', { cta: true, trigger: 'Start free' }),
  e('home', 'vault', { kind: 'click', trigger: 'Open the vault' }),
  e('vault', 'deep', { kind: 'click', trigger: 'Go deeper' }),
];
const adv = (as: string) => ({ advance: { css: '#next' }, as });
const states: FlowState[] = [
  {
    routeId: 'apply',
    key: 'w1',
    name: 'Step 2: Details',
    source: 'auto',
    steps: [adv('Continue'), { wait: 500 }],
  },
  {
    routeId: 'apply',
    key: 'w2',
    name: 'Step 3: Review',
    source: 'auto',
    steps: [adv('Continue'), { wait: 500 }, adv('Next')],
  },
  { routeId: 'home', key: 'a1', name: 'Sign in', source: 'anonymous', steps: [{ click: { css: '#in' } }] },
  { routeId: 'home', key: 'a3', name: 'Sign up', source: 'anonymous', steps: [{ click: { css: '#up' } }] },
  {
    routeId: 'home',
    key: 'a2',
    name: 'Sign in › Forgot password',
    source: 'anonymous',
    steps: [{ click: { css: '#in' } }, { click: { css: '#forgot' } }],
  },
];
const base = {
  kind: 'saas' as const,
  routes,
  roles,
  edges,
  startId: 'home',
  maxFlows: 12,
  maxSteps: 8,
  states,
};

describe('flow sources', () => {
  const { flows } = resolveFlowsDetailed(base);
  const named = (n: string) => flows.find((f) => f.name.startsWith(n))!;

  it('finds a recipe, a form, a sign-in and hidden-screen flows', () => {
    expect(flows.map((f) => f.name)).toEqual([
      'Evaluate and sign up',
      'Apply form (3 steps)',
      'Sign in › Forgot password',
      'Sign up',
      'Hidden: Deep',
    ]);
    expect(flows.map((f) => f.id)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
  });

  it('takes actions from recorded data only', () => {
    expect(named('Evaluate').steps.map((s) => s.action?.label)).toEqual([
      'See plans',
      'Start free',
      undefined,
    ]);
    expect(named('Apply').steps.map((s) => [s.state, s.action?.label])).toEqual([
      ['', 'Continue'],
      ['w1', 'Next'],
      ['w2', undefined],
    ]);
    expect(named('Sign up').steps.map((s) => [s.state, s.action?.label])).toEqual([
      ['', 'Sign up'],
      ['a3', undefined],
    ]);
    expect(named('Sign in ›').steps.map((s) => [s.state, s.action?.label])).toEqual([
      ['', 'Sign in'],
      ['a1', 'Forgot password'],
      ['a2', undefined],
    ]);
    expect(named('Hidden').steps).toEqual([
      { route: 'home', state: '', action: { kind: 'click', label: 'Open the vault' } },
      { route: 'vault', state: '', action: { kind: 'click', label: 'Go deeper' } },
      { route: 'deep', state: '' },
    ]);
  });

  it('keeps a journey to a hidden screen only when every page on it is captured', () => {
    expect(flows.some((f) => f.steps.some((s) => s.route === 'lonely'))).toBe(false);
  });

  it('does not repeat a flow with the same steps', () => {
    const twice = resolveFlowsDetailed({ ...base, states: [...states, ...states] }).flows;
    expect(twice.map((f) => f.name)).toEqual(flows.map((f) => f.name));
  });

  it('keeps every source when the page is full and lists what was left out', () => {
    const out = resolveFlowsDetailed({ ...base, maxFlows: 4 });
    expect(out.flows.map((f) => f.name)).toEqual([
      'Evaluate and sign up',
      'Apply form (3 steps)',
      'Sign in › Forgot password',
      'Hidden: Deep',
    ]);
    expect(out.omitted).toEqual(['Sign up']);
  });

  it('drops a journey that is only the start of a longer one', () => {
    // /vault is hidden too, but /deep goes through it.
    const withVault = routes.map((x) => (x.id === 'vault' ? x : x));
    const out = resolveFlowsDetailed({ ...base, routes: withVault, states: [] });
    expect(out.flows.filter((f) => f.name.startsWith('Hidden'))).toHaveLength(1);
  });
});
