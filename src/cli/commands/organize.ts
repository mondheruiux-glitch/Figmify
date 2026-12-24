import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import type { RunConfig } from '../../config/schema.js';
import { AppError } from '../../errors.js';
import { engineOf, renderStep } from '../../figma/organizer.js';
import {
  bindData,
  componentsData,
  foundationsData,
  iconsData,
  kitData,
  profileData,
  swapData,
  tokensData,
} from '../../figma/design-data.js';
import { ProfileSchema } from '../../design/types.js';
import {
  areaData,
  coverData,
  flowsData,
  sitemapData,
  structureData,
  type Caps,
} from '../../figma/organize-data.js';
import type { Store } from '../../store/db.js';
import { loadBlueprint, type Blueprint } from '../../structure/blueprint.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

const Id = z.string().regex(/^\d+:\d+$/);
const CapsSchema = z.object({
  annotations: z.boolean(),
  categories: z.boolean(),
  reactions: z.boolean(),
  devStatus: z.boolean(),
  export: z.boolean(),
  thumbnail: z.boolean(),
});
const Pair = z.tuple([z.number().int().min(0), z.number().int().min(0)]);
const RESULTS = {
  structure: z.object({
    pages: z.record(z.string(), Id),
    containers: z.record(z.string(), Id),
    moved: z.number(),
    archived: z.number(),
    caps: CapsSchema,
    categories: z.record(z.string(), z.string()),
  }),
  area: z.object({
    named: z.number(),
    cards: z.number(),
    annotations: z.number(),
    hotspots: z.number(),
    starts: z.number(),
    ready: z.number(),
  }),
  sitemap: z.object({ sectionId: Id, cards: z.number() }),
  flows: z.object({ sections: z.record(z.string(), Id), cards: z.number(), thumbnails: z.number() }),
  cover: z.object({ coverId: Id, readmeId: Id, thumbnail: z.boolean() }),
  profile: ProfileSchema,
  tokens: z.object({
    collectionId: z.string().max(80),
    variables: z.record(z.string(), z.string().max(80)),
    textStyles: z.record(z.string(), z.string().max(80)),
    effectStyles: z.record(z.string(), z.string().max(80)),
    sheetId: Id,
    skippedFonts: z.array(z.string().max(80)).max(50),
    stale: z.array(z.string().max(60)).max(200),
  }),
  bind: z.object({
    fills: Pair,
    strokes: Pair,
    spacing: Pair,
    radius: Pair,
    text: Pair,
    effects: Pair,
    unmatched: z.array(z.string().max(7)).max(10),
  }),
  components: z.object({
    sectionId: Id,
    components: z.number(),
    sets: z.number(),
    occurrences: z.number(),
    names: z.array(z.string().max(60)).max(40),
  }),
  swap: z.object({
    swapped: z.number(),
    skipped: z.number(),
    reverted: z.number(),
    kit: z.number().optional(),
  }),
  kit: z.object({
    sections: z.record(z.string().max(30), Id),
    sets: z.number(),
    variants: z.number(),
    states: z.number(),
    labels: z.number(),
    renamed: z.number().optional(),
    autoApplied: z.number().optional(),
    autoAbsolute: z.number().optional(),
    booleans: z.number().optional(),
    clipped: z.number().optional(),
    notFoundRows: z.number().optional(),
    bands: z.number().optional(),
    removed: z.number().optional(),
    refused: z.number().optional(),
    lowContrast: z.array(z.string().max(80)).max(20).optional(),
    blank: z.array(z.string().max(80)).max(20).optional(),
    missing: z.array(z.string().max(80)).max(20),
  }),
  foundations: z.object({
    sectionId: Id,
    swatches: z.number(),
    textSamples: z.number(),
    scales: z.number(),
    effects: z.number(),
    icons: z.number(),
    bound: z.number(),
  }),
  icons: z.object({
    sectionId: Id,
    icons: z.number(),
    created: z.number(),
    named: z.number(),
    occurrences: z.number(),
  }),
};

export interface DesignSteps {
  tokens?: boolean;
  components?: boolean;
  swap?: boolean;
  kit?: boolean;
  icons?: boolean;
}

export function organizeSteps(bp: Pick<Blueprint, 'areas' | 'flows'>, design: DesignSteps = {}): string[] {
  const perArea = (prefix: string) => bp.areas.map((a) => `${prefix}:${a.id}`);
  return [
    'structure',
    ...(design.tokens ? [...perArea('profile'), 'tokens', ...perArea('bind')] : []),
    ...(design.kit ? ['kit'] : []),
    ...(design.icons ? ['icons'] : []),
    ...(design.components ? ['components', ...(design.swap ? perArea('swap') : [])] : []),
    // Section 01 of the Components page: last, so every sample it shows already exists.
    ...(design.components || design.kit || design.icons ? ['foundations'] : []),
    ...perArea('area'),
    'sitemap',
    ...(bp.flows.length ? ['flows'] : []),
    'cover',
  ];
}

/**
 * Steps grouped so that every step of a group can run as a parallel `use_figma` call in one message.
 * Steps of one group write different pages. Steps that share a page or need an earlier result start a new group.
 */
export function organizeBatches(
  steps: string[],
  layout: 'single' | 'per-area' = 'per-area',
  /** true when the step must run alone first: its code is not in the file yet, and it stores it there */
  lead?: (step: string) => boolean,
): string[][] {
  const kind = (s: string) => s.split(':')[0]!;
  // `profile` only reads, and `area` writes its own page when there is a page per area. `bind` shares one
  // variables file and `swap` changes shared components, so those, and everything else, run one at a time.
  const parallel = new Set(['profile', ...(layout === 'per-area' ? ['area'] : [])]);
  const out: string[][] = [];
  const alone = new Set<string[]>();
  const led = new Set<string>();
  for (const s of steps) {
    const last = out.at(-1);
    const k = kind(s);
    const joins = last && parallel.has(k) && kind(last[0]!) === k && !alone.has(last);
    if (joins) last.push(s);
    else {
      const g = [s];
      out.push(g);
      if (parallel.has(k) && !led.has(k) && lead?.(s)) alone.add(g);
      led.add(k);
    }
  }
  return out;
}

function lastCaps(store: Store, runId: string): { caps: Caps; categories: Record<string, string> } {
  const e = store.listEvents(runId, 'organize.structure').at(-1);
  if (!e?.data) throw new AppError('LMC-ORG-001', 'run the structure step first');
  return e.data as { caps: Caps; categories: Record<string, string> };
}

export interface StepOptions {
  /** kit only: remove the kit Sections lmcap made, then build again */
  rebuild?: boolean;
  /** kit only: rebuild even when screens use the components (they detach) */
  force?: boolean;
  /** send the step's code even when the file already holds it */
  withCode?: boolean;
}

interface Rendered {
  step: string;
  /** engine hash */
  code: string;
  /** hash of the step's data and engine */
  data: string;
}

const dataHash = (data: unknown, code: string) =>
  createHash('sha1').update(code).update(JSON.stringify(data)).digest('hex').slice(0, 16);

/** True when this run's file is known to hold the engine `hash` (the last word about it says present). */
function fileHasCode(store: Store, runId: string, hash: string): boolean {
  const last = store
    .listEvents(runId, 'organize.code')
    .filter((e) => (e.data as { hash: string }).hash === hash)
    .at(-1);
  return (last?.data as { present?: boolean } | undefined)?.present === true;
}

/**
 * Steps whose data changed since they last ran (or never ran). Run it after `structure` is recorded:
 * the other steps' data holds the page IDs that structure sets.
 */
export function changedSteps(store: Store, runId: string, config: RunConfig, steps: string[]): string[] {
  const applied = new Map<string, string>();
  for (const e of store.listEvents(runId, 'organize.applied')) {
    const d = e.data as { step: string; data: string };
    applied.set(d.step, d.data);
  }
  return steps.filter((step) => {
    if (step === 'structure') return true; // cheap, and it puts back pages someone deleted
    try {
      const { file, data } = stepData(store, runId, config, step);
      return applied.get(step) !== dataHash(data, engineOf(file)!.hash);
    } catch {
      return true;
    }
  });
}

export function stepData(
  store: Store,
  runId: string,
  config: RunConfig,
  step: string,
  opts: StepOptions = {},
) {
  const bp = loadBlueprint(store, runId, config);
  if (step === 'structure')
    return { file: 'figma/structure.js', data: structureData(store, runId, config, bp) };
  const { caps, categories } = lastCaps(store, runId);
  const [kind, areaId = ''] = step.split(':');
  if (kind === 'profile') return { file: 'figma/profile.js', data: profileData(store, runId, bp, areaId) };
  if (kind === 'tokens') return { file: 'figma/tokens.js', data: tokensData(store, runId, config) };
  if (kind === 'bind') return { file: 'figma/bind.js', data: bindData(store, runId, config, bp, areaId) };
  if (kind === 'components')
    return { file: 'figma/components.js', data: componentsData(store, runId, config, bp) };
  if (kind === 'kit')
    return {
      file: 'figma/kit.js',
      data: {
        ...kitData(store, runId, config),
        ...(opts.rebuild ? { rebuild: true } : {}),
        ...(opts.force ? { force: true } : {}),
      },
    };
  if (kind === 'icons') return { file: 'figma/icons.js', data: iconsData(store, runId, bp) };
  if (kind === 'foundations')
    return { file: 'figma/foundations.js', data: foundationsData(store, runId, config) };
  if (kind === 'swap') return { file: 'figma/swap.js', data: swapData(store, runId, config, bp, areaId) };
  if (step.startsWith('area:'))
    return {
      file: 'figma/area.js',
      data: areaData(store, runId, config, bp, step.slice(5), caps, categories),
    };
  if (step === 'sitemap')
    return { file: 'figma/sitemap.js', data: sitemapData(store, runId, config, bp, caps) };
  if (step === 'flows') return { file: 'figma/flows.js', data: flowsData(store, runId, config, bp, caps) };
  if (step === 'cover') return { file: 'figma/cover.js', data: coverData(store, runId, config, bp, caps) };
  throw new AppError('LMC-RUN-002', `unknown organize step "${step.slice(0, 20)}"`);
}

export function recordStep(store: Store, runId: string, step: string, raw: unknown): Record<string, number> {
  const kind = step.split(':')[0] as keyof typeof RESULTS;
  const schema = RESULTS[kind];
  if (!schema) throw new AppError('LMC-RUN-002', 'unknown step');
  const missing = (raw as { lmcapMissingCode?: unknown } | null)?.lmcapMissingCode;
  if (typeof missing === 'string') {
    // The file does not hold this step's code (reverted, or another file). Nothing ran; forget it and resend it.
    store.event(runId, 'organize.code', { hash: missing.slice(0, 20), present: false });
    throw new AppError(
      'LMC-ORG-005',
      `nothing ran: get the script again with figma-script organize --step ${step.slice(0, 20)} --with-code`,
    );
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw new AppError(
      'LMC-ORG-001',
      parsed.error.issues
        .map((i) => i.path.join('.'))
        .slice(0, 3)
        .join(', '),
    );
  const r = parsed.data as Record<string, unknown>;
  const rendered = store
    .listEvents(runId, 'organize.rendered')
    .filter((e) => (e.data as unknown as Rendered).step === step)
    .at(-1)?.data as unknown as Rendered | undefined;
  return store.tx(() => {
    if (rendered) {
      // The step ran: the file now holds its code, and its data is applied (organize-plan --changed skips it).
      store.event(runId, 'organize.code', { hash: rendered.code, present: true });
      store.event(runId, 'organize.applied', { step, data: rendered.data });
    }
    if (kind === 'structure') {
      const s = parsed.data as z.infer<typeof RESULTS.structure>;
      for (const [k, id] of Object.entries(s.pages)) store.setFigmaNode(runId, `page:${k}`, id);
      for (const [k, id] of Object.entries(s.containers)) store.setFigmaNode(runId, k, id);
      store.event(runId, 'organize.structure', { caps: s.caps, categories: s.categories });
      return { pages: Object.keys(s.pages).length, moved: s.moved, archived: s.archived };
    }
    if (kind === 'profile') {
      store.event(runId, 'design.profile', { areaKey: `area:${step.split(':')[1]}`, profile: parsed.data });
      return { frames: (parsed.data as { frames: number }).frames };
    }
    if (kind === 'tokens') {
      const t = parsed.data as z.infer<typeof RESULTS.tokens>;
      store.setFigmaNode(runId, 'tokens:sheet', t.sheetId);
      store.event(runId, 'design.tokens', t);
      return {
        variables: Object.keys(t.variables).length,
        textStyles: Object.keys(t.textStyles).length,
        effectStyles: Object.keys(t.effectStyles).length,
      };
    }
    if (kind === 'bind') {
      store.event(runId, 'design.bind', {
        areaKey: `area:${step.split(':')[1]}`,
        ...(parsed.data as object),
      });
      const b = parsed.data as z.infer<typeof RESULTS.bind>;
      const pairs = [b.fills, b.strokes, b.spacing, b.radius, b.text, b.effects];
      const bound = pairs.reduce((n, p) => n + p[0], 0);
      const total = pairs.reduce((n, p) => n + p[1], 0);
      return { bound, total };
    }
    if (kind === 'kit') {
      if (typeof r.refused === 'number' && r.refused > 0)
        throw new AppError(
          'LMC-ORG-004',
          `${r.refused} instances on screens use it; add --force to rebuild anyway`,
        );
      store.event(runId, 'design.kit', r);
    }
    if (kind === 'icons') store.setFigmaNode(runId, 'icons:section', String(r.sectionId));
    if (kind === 'components')
      store.setFigmaNode(runId, 'components:section', String((r as { sectionId: string }).sectionId));
    if (kind === 'sitemap') store.setFigmaNode(runId, 'sitemap', String(r.sectionId));
    if (kind === 'flows')
      for (const [k, id] of Object.entries(r.sections as Record<string, string>))
        store.setFigmaNode(runId, `flow:${k}`, id);
    if (kind === 'cover') {
      store.setFigmaNode(runId, 'cover', String(r.coverId));
      store.event(runId, 'organize.done', {
        screens: store.listJobs(runId).filter((j) => j.status === 'completed').length,
      });
    }
    store.event(runId, `organize.${kind}`, { step, ...r });
    return Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number')) as Record<
      string,
      number
    >;
  });
}

export async function organizePlan(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, changed: { type: 'boolean' } },
    strict: true,
  });
  const { store, run, config } = openRun(values.run);
  try {
    if (!store.getFigmaNode(run.id, 'page'))
      throw new AppError('LMC-ORG-001', 'run figma-script setup and figma-bind first');
    const bp = loadBlueprint(store, run.id, config);
    const all = organizeSteps(bp, config.design);
    // --changed: only steps whose data differs from what last ran in the file.
    const steps = values.changed ? changedSteps(store, run.id, config, all) : all;
    emit({
      run: run.id,
      kind: bp.kind,
      layout: bp.layout,
      areas: bp.areas.length,
      flows: bp.flows.length,
      steps,
      ...(values.changed ? { unchanged: all.length - steps.length } : {}),
      batches: organizeBatches(steps, bp.layout === 'single' ? 'single' : 'per-area', (step) => {
        try {
          const { file } = stepData(store, run.id, config, step);
          return !fileHasCode(store, run.id, engineOf(file)!.hash);
        } catch {
          return true;
        }
      }),
    });
  } finally {
    store.close();
  }
}

export async function figmaOrganized(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      step: { type: 'string' },
      json: { type: 'string' },
      results: { type: 'string' },
    },
    strict: true,
  });
  const { store, run } = openRun(values.run);
  try {
    if (values.results) {
      // Several results at once: a JSON file `{ "<step>": <result of that step's use_figma call>, … }`.
      let map: Record<string, unknown>;
      try {
        map = JSON.parse(readFileSync(values.results, 'utf8')) as Record<string, unknown>;
      } catch {
        throw new AppError('LMC-ORG-001', 'the results file is not JSON');
      }
      const recorded: Record<string, unknown> = {};
      for (const [step, raw] of Object.entries(map)) recorded[step] = recordStep(store, run.id, step, raw);
      emit({ recorded });
      return;
    }
    if (!values.step) throw new AppError('LMC-RUN-002', 'figma-organized needs --step');
    let raw: unknown;
    try {
      raw = JSON.parse(values.json ?? '');
    } catch {
      throw new AppError('LMC-ORG-001', 'the result is not JSON');
    }
    emit({ step: values.step, ...recordStep(store, run.id, values.step, raw) });
  } finally {
    store.close();
  }
}

export function organizeScript(
  store: Store,
  runId: string,
  config: RunConfig,
  step: string,
  opts: StepOptions = {},
): string {
  const { file, data } = stepData(store, runId, config, step, opts);
  const engine = engineOf(file)!;
  const cached = !opts.withCode && fileHasCode(store, runId, engine.hash);
  const out = renderStep(file, data, cached);
  store.event(runId, 'organize.rendered', { step, code: out.hash, data: dataHash(data, out.hash) });
  return out.code;
}
