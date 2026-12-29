import { z } from 'zod';
import type { RunConfig } from '../config/schema.js';
import { currentKit } from '../design/kit-state.js';
import { currentTokens } from '../design/state.js';
import type { UiKind } from '../design/kit-types.js';
import type { Store } from '../store/db.js';
import { caseStudyOf } from '../case-study/state.js';
import { screenCodes } from '../structure/areas.js';
import type { Blueprint } from '../structure/blueprint.js';
import { flowParts, flowsData, pageKeyOf, pageList, pagesOnFlows, type Caps } from './organize-data.js';

/** Screens one audit script reads: more would make the call slow. */
export const AUDIT_FRAMES = 40;
/** Controls that should be instances of a component on every screen. */
const CONTROLS = new Set<UiKind>([
  'button',
  'link',
  'input',
  'select',
  'textarea',
  'checkbox',
  'radio',
  'switch',
  'nav-item',
  'card',
]);

const capturedJobs = (store: Store, runId: string) =>
  store.listJobs(runId).filter((j) => j.status === 'completed' && j.nodeId);

/** The audit's steps: the pages lmcap draws, then the screens in groups. All only read, so they run together. */
export const auditSteps = (store: Store, runId: string) => [
  'audit:file',
  ...Array.from(
    { length: Math.ceil(capturedJobs(store, runId).length / AUDIT_FRAMES) },
    (_, i) => `audit:screens:${i * AUDIT_FRAMES}`,
  ),
];

/** What `figma/audit.js` needs for one of the steps above. */
export function auditData(store: Store, runId: string, config: RunConfig, bp: Blueprint, step: string) {
  const nodes = store.listFigmaNodes(runId);
  const jobs = capturedJobs(store, runId);
  const codes = screenCodes(bp.areas);
  if (step.startsWith('audit:screens')) {
    const from = Number(step.split(':')[2] ?? 0);
    const mine = jobs.slice(from, from + AUDIT_FRAMES);
    const areaOf = new Map(bp.areas.flatMap((a) => a.routes.map((r) => [r, a.id] as const)));
    const pageIds = mine.map((j) => nodes[`page:${pageKeyOf(bp, areaOf.get(j.routeId) ?? '')}`]);
    return {
      mode: 'audit' as const,
      scope: 'screens' as const,
      pageIds: [...new Set(pageIds)].filter((id) => id !== undefined),
      frames: mine.map((j) => ({
        id: j.nodeId!,
        code: codes.get(j.routeId) ?? '',
        controls: (store.getScreenFacts(j.id)?.ui?.els ?? []).filter((e) => CONTROLS.has(e.kind)).length,
      })),
    };
  }
  const tokens = store.listEvents(runId, 'design.tokens').at(-1)?.data as
    | {
        collectionId?: string;
        semanticId?: string;
        variables?: Record<string, string>;
        textStyles?: Record<string, string>;
      }
    | undefined;
  const first = config.viewports[0]!.id;
  return {
    mode: 'audit' as const,
    scope: 'file' as const,
    runId,
    pages: pageList(bp, config.design, caseStudyOf(store, runId) !== null)
      .filter((p) => !/^(sep\d|archive|inbox)$/.test(p.key))
      .map((p) => ({
        key: p.key,
        id: nodes[`page:${p.key}`] ?? '',
        screens: p.key === 'screens' || p.key.startsWith('area:'),
      })),
    // The Site map links every page to its first screen size.
    mapped: jobs
      .filter((j) => j.viewportId === first && !j.stateKey && codes.has(j.routeId))
      .map((j) => j.nodeId!),
    flows: flowParts(store, runId, config, bp),
    collections: [tokens?.collectionId, tokens?.semanticId].filter((id) => id !== undefined),
    // A fraction is fine when the site's own CSS declares it.
    declared: declaredFractions(store, runId, config).flatMap((n) => tokens?.variables?.[n] ?? []),
    textStyles: Object.values(tokens?.textStyles ?? {}),
  };
}

function declaredFractions(store: Store, runId: string, config: RunConfig): string[] {
  if (!store.listEvents(runId, 'design.tokens').length) return [];
  const { set } = currentTokens(store, runId, config);
  return [...set.space, ...set.radius].filter((t) => t.css && !Number.isInteger(t.v)).map((t) => t.name);
}

// ── answers ──────────────────────────────────────────────────────────────
const Count = z.number().int().min(0);
const Pair = z.tuple([Count, Count]);
const Tokens = z.object({ colors: Pair, text: Pair, spacing: Pair, radius: Pair });
const Shared = {
  links: z.object({ total: Count, dead: Count }),
  overlaps: Count,
  at: z.record(z.string().max(30), z.array(z.string().max(40)).max(3)),
};
const FilePart = z.object({
  scope: z.literal('file'),
  ...Shared,
  pages: z.object({ missing: z.array(z.string().max(40)), empty: z.array(z.string().max(40)) }),
  mapMissing: Count,
  flowsMissing: Count,
  components: z.object({
    components: Count,
    sets: Count,
    containers: Pair,
    names: Count,
    contrast: Count,
    variants: Count,
    alike: Count,
    properties: Count,
    copies: Count,
    sizing: Count,
    duplicates: Count,
    tokens: Tokens,
  }),
  variables: Count,
  textStyles: Count,
  fractions: Count,
  openScopes: Count,
});
const ScreensPart = z.object({
  scope: z.literal('screens'),
  ...Shared,
  screens: Count,
  missing: Count,
  blank: Count,
  names: Count,
  tokens: Tokens,
  instances: Pair,
});
export const AuditPartSchema = z.discriminatedUnion('scope', [FilePart, ScreensPart]);
export type AuditPart = z.infer<typeof AuditPartSchema>;

// ── verdict ──────────────────────────────────────────────────────────────
export interface Check {
  id: string;
  /** What is counted, in words a designer knows. */
  what: string;
  /**
   * `broken`: something is missing or does not work. `quality`: it is there but not yet as good as it should be.
   * `site`: the website itself has this problem. The file shows it as it is, so it does not count against the file.
   */
  level: 'broken' | 'quality' | 'site';
  found: number;
  /** `max`: found must not be above limit. `min`: found must not be below it. */
  rule: 'max' | 'min';
  limit: number;
  unit?: '%';
  ok: boolean;
  /** Layers to look at. */
  at: string[];
}
export interface Audit {
  ok: boolean;
  passed: number;
  of: number;
  checks: Check[];
}

/** Pages found on the site that are neither in the file nor listed as not captured. */
function unexplained(store: Store, runId: string): number {
  const jobs = store.listJobs(runId);
  // `failed` and `completed` screens are in the file or in the list of what is missing.
  const settled = new Set(
    jobs.filter((j) => j.status === 'completed' || j.status === 'failed').map((j) => j.routeId),
  );
  return (
    store.listRoutes(runId).filter((r) => (r.status === 'keep' ? !settled.has(r.id) : !r.skipReason)).length +
    store.listCoverage(runId).filter((c) => c.status !== 'captured' && !c.reason).length
  );
}

/** Every check with its number and its limit, from the parts of one audit and what the run itself knows. */
export function verdictOf(
  parts: AuditPart[],
  { store, runId, config, bp }: { store: Store; runId: string; config: RunConfig; bp: Blueprint },
): Audit {
  const file = parts.find((p) => p.scope === 'file')!;
  const screens = parts.filter((p) => p.scope === 'screens');
  const sum = (f: (p: (typeof screens)[number]) => number) => screens.reduce((n, p) => n + f(p), 0);
  const at = (key: string) => parts.flatMap((p) => p.at[key] ?? []).slice(0, 3);
  const checks: Check[] = [];
  const add = (
    level: Check['level'],
    id: string,
    what: string,
    found: number,
    rule: Check['rule'],
    limit: number,
    ids: string[] = [],
  ) => {
    const ok = rule === 'max' ? found <= limit : found >= limit;
    checks.push({ id, what, level, found, rule, limit, ok, at: ok ? [] : ids });
  };
  const none = (level: Check['level'], id: string, what: string, found: number, ids?: string[]) =>
    add(level, id, what, found, 'max', 0, ids);
  /** A share in whole percent, rounded down: 99.9% is not all. Nothing to count is not a check. */
  const share = (id: string, what: string, [ok, all]: [number, number], limit: number, ids: string[]) => {
    if (!all) return;
    add('quality', id, what, Math.floor((100 * ok) / all), 'min', limit, ids);
    checks.at(-1)!.unit = '%';
  };
  const pairOf = (f: (p: (typeof screens)[number]) => [number, number]): [number, number] => [
    sum((p) => f(p)[0]),
    sum((p) => f(p)[1]),
  ];
  const d = config.design;
  const c = file.components;

  // Is everything there?
  none('broken', 'pages.missing', 'pages missing from the file', file.pages.missing.length);
  none('broken', 'pages.empty', 'empty pages', file.pages.empty.length, at('empty'));
  add(
    'broken',
    'screens',
    'captured screens in the file',
    sum((p) => p.screens),
    'min',
    1,
  );
  none(
    'broken',
    'screens.missing',
    'captured screens deleted from the file',
    sum((p) => p.missing),
  );
  none(
    'broken',
    'screens.blank',
    'blank screens',
    sum((p) => p.blank),
    at('blank'),
  );
  none('broken', 'screens.failed', 'screens that could not be captured', failedJobs(store, runId));
  none('broken', 'ledger', 'pages found on the site with no result', unexplained(store, runId));
  none('broken', 'map.missing', 'captured pages not on the Site map', file.mapMissing);
  none('broken', 'flows.missing', 'flows not drawn', file.flowsMissing);
  none(
    'broken',
    'links.dead',
    'links that lead nowhere',
    file.links.dead + sum((p) => p.links.dead),
    at('links'),
  );
  if (d.tokens) {
    add('broken', 'tokens', 'design tokens', file.variables, 'min', 1);
    add('broken', 'tokens.text', 'text styles', file.textStyles, 'min', 1);
  }
  if (d.kit || d.components) add('broken', 'components', 'components', c.components, 'min', 1);

  // Is it clean?
  none('quality', 'overlaps', 'layers that overlap', file.overlaps + sum((p) => p.overlaps), at('overlaps'));
  none(
    'quality',
    'screens.names',
    'screens with an unclear or repeated name',
    sum((p) => p.names),
    at('screenNames'),
  );
  none(
    'quality',
    'flows.pages',
    'captured pages not on the Flows page',
    pagesInNoFlow(store, runId, config, bp),
  );
  none('quality', 'flows.steps', 'flow steps no link on the site supports', loose(store, runId, config, bp));
  none(
    'quality',
    'flows.names',
    'flows named "Hidden"',
    bp.flows.filter((f) => /^hidden/i.test(f.name)).length,
  );
  if (d.tokens) {
    none('quality', 'tokens.fractions', 'spacing or radius tokens with a fraction', file.fractions);
    none('quality', 'tokens.scopes', 'tokens offered for every property', file.openScopes);
    share(
      'screens.colors',
      'of colours on screens linked to a token',
      pairOf((p) => p.tokens.colors),
      90,
      at('screens.colors'),
    );
    share(
      'screens.text',
      'of text on screens linked to a text style',
      pairOf((p) => p.tokens.text),
      90,
      at('screens.text'),
    );
  }
  if (c.components) {
    share(
      'components.layout',
      'of component containers with Auto Layout',
      c.containers,
      100,
      at('containers'),
    );
    none(
      'quality',
      'components.names',
      'layers in components with a default or HTML name',
      c.names,
      at('names'),
    );
    none('quality', 'components.duplicates', 'components that share a name', c.duplicates, at('duplicates'));
    none(
      'quality',
      'components.variants',
      'component sets with missing, repeated or over 30 variants',
      c.variants,
      at('variants'),
    );
    none('site', 'components.contrast', 'component texts with low contrast', c.contrast, at('contrast'));
    if (d.kit) {
      none(
        'quality',
        'components.alike',
        'component sets with two variants that look the same',
        c.alike,
        at('alike'),
      );
      none(
        'quality',
        'components.properties',
        'component sets with other properties than Size, Variant and State',
        c.properties,
        at('properties'),
      );
      none(
        'quality',
        'components.copies',
        'copies inside components that should be instances',
        c.copies,
        at('copies'),
      );
      none('quality', 'components.sizing', 'components with the wrong resizing', c.sizing, at('sizing'));
      none(
        'site',
        'components.a11y',
        'other accessibility problems in components',
        a11yFindings(store, runId, config),
      );
    }
    if (d.tokens) {
      share(
        'components.colors',
        'of component colours linked to a token',
        c.tokens.colors,
        100,
        at('components.colors'),
      );
      share(
        'components.text',
        'of component text linked to a text style',
        c.tokens.text,
        100,
        at('components.text'),
      );
      share(
        'components.spacing',
        'of component spacing linked to a token',
        c.tokens.spacing,
        100,
        at('components.spacing'),
      );
      share(
        'components.radius',
        'of component corners linked to a token',
        c.tokens.radius,
        100,
        at('components.radius'),
      );
    }
    if (d.swap)
      share(
        'screens.instances',
        'of controls on screens connected to a component',
        pairOf((p) => p.instances),
        80,
        [],
      );
  }
  // The website's own problems are told, not counted.
  const own = checks.filter((x) => x.level !== 'site');
  const passed = own.filter((x) => x.ok).length;
  // What is broken comes first.
  const order = ['broken', 'quality', 'site'];
  checks.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { ok: passed === own.length, passed, of: own.length, checks };
}

const failedJobs = (store: Store, runId: string) =>
  store.listJobs(runId).filter((j) => j.status === 'failed').length;

function pagesInNoFlow(store: Store, runId: string, config: RunConfig, bp: Blueprint): number {
  const there = pagesOnFlows(store, runId, config, bp);
  const captured = new Set(capturedJobs(store, runId).map((j) => j.routeId));
  return [...captured].filter((id) => !there.has(id)).length;
}

/** Steps of the drawn flows that say "No direct link from the previous step". */
function loose(store: Store, runId: string, config: RunConfig, bp: Blueprint): number {
  const flows = flowsData(store, runId, config, bp, { export: false } as Caps).flows;
  return flows.reduce(
    (n, f) => n + (f.rows[0]?.steps.filter((s) => s.via === 'no direct link').length ?? 0),
    0,
  );
}

/** What lmcap measured on the site itself: focus, target size, borders, names. Text contrast is read from the file. */
function a11yFindings(store: Store, runId: string, config: RunConfig): number {
  const { kit } = currentKit(store, runId, config);
  return kit.sets.reduce((n, s) => n + (s.a11y ?? []).filter((f) => f.rule !== 'text-contrast').length, 0);
}

/** One line for a check, such as `3 empty pages (at most 0)`. */
export const describeCheck = (c: Check) =>
  `${c.found}${c.unit ?? ''} ${c.what} (${c.rule === 'max' ? 'at most' : 'at least'} ${c.limit}${c.unit ?? ''})`;
