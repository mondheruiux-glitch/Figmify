import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { review, type CaseStudy } from '../../case-study/content.js';
import { caseStudyOf, saveCaseStudy, validateCaseStudy } from '../../case-study/state.js';
import type { RunConfig } from '../../config/schema.js';
import { currentKit } from '../../design/kit-state.js';
import { currentTokens } from '../../design/state.js';
import { AppError } from '../../errors.js';
import { shotsOf } from '../../figma/data/case-study.js';
import { routeTitle } from '../../figma/data/shared.js';
import type { RunRow, Store } from '../../store/db.js';
import { loadBlueprint } from '../../structure/blueprint.js';
import { clean } from '../../structure/spec.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

/** Screens listed at once; on a larger run each page's first size comes first. */
const LISTED = 80;

/** What the run already knows, so the user is asked only for what they alone know. */
export function caseStudyFacts(store: Store, run: RunRow, config: RunConfig) {
  const bp = loadBlueprint(store, run.id, config);
  const shots = [...shotsOf(store, run.id, config, bp).values()].sort(
    (a, b) => Number(!!a.state) - Number(!!b.state) || a.code.localeCompare(b.code, 'en', { numeric: true }),
  );
  const measured = config.design.tokens && store.listEvents(run.id, 'design.tokens').length > 0;
  const set = measured ? currentTokens(store, run.id, config).set : null;
  const a11y =
    config.design.kit && store.listEvents(run.id, 'design.kit').length
      ? currentKit(store, run.id, config).kit.sets.flatMap((s) => (s.a11y ?? []).map((f) => f.rule))
      : null;
  return {
    site: new URL(run.startUrl).host,
    captured: run.createdAt.slice(0, 10),
    kind: bp.kind,
    sizes: config.viewports.map((v) => v.label),
    areas: bp.areas.map((a) => ({ name: a.name, pages: a.routes.length })),
    flows: bp.flows.map((f) => ({
      id: f.id,
      name: f.name,
      steps: f.steps.map((s) => clean(routeTitle(store, s.route), 40)),
    })),
    // `screen` is the id to write in the content.
    screens: shots.slice(0, LISTED).map((s) => ({
      screen: s.id,
      is: [s.code, s.title, s.size, s.state].filter(Boolean).join(' · ').slice(0, 120),
    })),
    ...(shots.length > LISTED ? { moreScreens: shots.length - LISTED } : {}),
    ...(set
      ? {
          type: [...new Set(set.text.map((t) => t.family))].slice(0, 4),
          colours: set.colors.length,
        }
      : {}),
    // Problems measured on the site's own components, by rule.
    ...(a11y
      ? {
          accessibility: Object.fromEntries(
            [...new Set(a11y)].map((r) => [r, a11y.filter((x) => x === r).length]),
          ),
        }
      : {}),
  };
}

export function setCaseStudy(store: Store, run: RunRow, config: RunConfig, input: unknown): CaseStudy {
  const bp = loadBlueprint(store, run.id, config);
  const content = validateCaseStudy(input, {
    screens: new Set(shotsOf(store, run.id, config, bp).keys()),
    flows: new Set(bp.flows.map((f) => f.id)),
  });
  saveCaseStudy(store, run.id, content);
  return content;
}

const NEXT = 'lmcap organize-next --again';

/**
 * Where Claude writes the content. The skill's `allowed-tools` names exactly this folder, so the user is not asked to
 * approve the file. It therefore ignores LMCAP_HOME.
 */
export const draftPath = (runId: string) => join(homedir(), '.lmcap', 'drafts', `${runId}.json`);

/**
 * lmcap case-study --run R [--set FILE | --remove]
 * Without an option: what the run knows, and `draft`, the file to write. A saved case study is put back in it.
 */
export async function caseStudy(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      set: { type: 'string' },
      remove: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const { store, run, config } = openRun(values.run);
  try {
    if (values.remove) {
      saveCaseStudy(store, run.id, null);
      return emit({ run: run.id, removed: true, note: 'The page stays in Figma: delete it there.' });
    }
    if (values.set) {
      let input: unknown;
      try {
        input = JSON.parse(readFileSync(values.set, 'utf8'));
      } catch {
        throw new AppError('LMC-CAS-001', 'the file is missing or not readable JSON');
      }
      return emit({
        run: run.id,
        saved: true,
        ...review(setCaseStudy(store, run, config, input)),
        next: NEXT,
      });
    }
    const content = caseStudyOf(store, run.id);
    const draft = draftPath(run.id);
    if (content) {
      mkdirSync(dirname(draft), { recursive: true });
      writeFileSync(draft, JSON.stringify(content, null, 2) + '\n');
    }
    emit({
      run: run.id,
      ...caseStudyFacts(store, run, config),
      saved: content ? review(content) : null,
      draft,
    });
  } finally {
    store.close();
  }
}
