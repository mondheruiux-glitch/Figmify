import type { BrowserPool } from '../browser/pool.js';
import { NetworkTracker } from '../browser/network-tracker.js';
import { navigate } from '../capture/navigate.js';
import { makeReady, readyOptionsFor } from '../capture/ready.js';
import type { RunConfig } from '../config/schema.js';
import type { Viewport } from '../config/viewports.js';
import { hamming, simhash64 } from '../discover/fingerprint.js';
import { AppError } from '../errors.js';
import type { RouteRow } from '../store/db.js';
import type { Scope } from '../url/scope.js';
import { collectControls, toLocator, type Region } from './candidates.js';
import type { Step } from './manifest.js';
import { collectAuthButtons } from './page-wizard.js';
import { replaySteps } from './replay.js';
import { classifyControl, type CandidateKind } from './safety.js';
import { visibleContent, visibleSet } from './visible-set.js';
import { walkWizard, type WizardScreen } from './wizard.js';

export interface ExploredState {
  name: string;
  kind: CandidateKind;
  steps: Step[];
  added: number;
  /** Set when a header, nav or footer control opened it: what it takes to know it again on another page. */
  shared?: SharedState;
}
export interface SharedState {
  region: Exclude<Region, 'other'>;
  /** simhash of the words, links and pictures it added. */
  content: string;
}

/** The entries of `after` that `before` does not have, counting repeats. */
function newIn(after: string[], before: string[]): string[] {
  const left = new Map<string, number>();
  for (const x of before) left.set(x, (left.get(x) ?? 0) + 1);
  return after.filter((x) => {
    const n = left.get(x) ?? 0;
    left.set(x, n - 1);
    return n <= 0;
  });
}

const LABEL: Record<CandidateKind, string> = {
  disclosure: 'Open',
  tab: 'Tab',
  menu: 'Menu',
  dialog: 'Dialog',
  details: 'Expanded',
  validation: 'Validation',
};

function loader(
  pool: BrowserPool,
  route: RouteRow,
  vp: Viewport,
  config: RunConfig,
  scope: Scope,
  anonymous = false,
) {
  return async () => {
    const page = await pool.newPage(vp, 'capture', anonymous);
    const tracker = new NetworkTracker(page);
    const nav = await navigate(page, route.fetchUrl, scope, { timeoutMs: config.run.navTimeoutMs });
    await makeReady(page, tracker, {
      ...readyOptionsFor(config, nav.finalUrl),
      scrollForLazy: false,
      maxTotalMs: 6000,
    });
    return page;
  };
}

/** The route's form steps (see walkWizard). */
export function exploreWizard(
  pool: BrowserPool,
  route: RouteRow,
  vp: Viewport,
  config: RunConfig,
  scope: Scope,
): Promise<{ screens: WizardScreen[]; notes: string[] }> {
  return walkWizard(loader(pool, route, vp, config, scope), scope);
}

/** Sign-in and sign-up dialogs, and the views inside them. Nothing is typed or submitted. */
export async function exploreAuth(
  pool: BrowserPool,
  route: RouteRow,
  vp: Viewport,
  config: RunConfig,
  scope: Scope,
): Promise<WizardScreen[]> {
  const load = loader(pool, route, vp, config, scope, true);
  const first = await load();
  const openers = await first.evaluate(collectAuthButtons, false);
  await first.close();
  const out: WizardScreen[] = [];
  const seen: string[] = [];
  const visit = async (name: string, steps: Step[], deeper: boolean) => {
    const page = await load();
    try {
      const before = new Set(await page.evaluate(visibleSet));
      const { urlChanged } = await replaySteps(page, steps, { scope, trusted: false });
      if (urlChanged) return;
      const added = (await page.evaluate(visibleSet)).filter((p) => !before.has(p));
      if (added.length < 3) return;
      const hash = simhash64(added);
      if (seen.some((h) => hamming(h, hash) <= 1)) return;
      seen.push(hash);
      out.push({ name: name.slice(0, 60), steps });
      if (!deeper) return;
      for (const b of await page.evaluate(collectAuthButtons, true))
        await visit(`${name} › ${b.name}`, [...steps, { click: { css: b.css } }], false);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
    } finally {
      await page.close().catch(() => {});
    }
  };
  for (const o of openers) await visit(o.name, [{ click: { css: o.css } }], true);
  return out;
}

export async function exploreStates(
  pool: BrowserPool,
  route: RouteRow,
  vp: Viewport,
  config: RunConfig,
  scope: Scope,
): Promise<ExploredState[]> {
  const load = loader(pool, route, vp, config, scope);
  const first = await load();
  const baseline = new Set(await first.evaluate(visibleSet));
  const said = await first.evaluate(visibleContent);
  const controls = (await first.evaluate(collectControls, 40)).filter((c) => classifyControl(c).safe);
  await first.close();

  const kept: Array<ExploredState & { hash: string }> = [];
  for (const c of controls.slice(0, config.interactions.maxStatesPerRoute * 3)) {
    if (kept.length >= config.interactions.maxStatesPerRoute) break;
    const steps: Step[] =
      c.kind === 'validation' ? [{ validate: { form: toLocator(c) } }] : [{ click: toLocator(c) }];
    const page = await load();
    try {
      const { urlChanged } = await replaySteps(page, steps, { scope, trusted: false });
      if (urlChanged) continue;
      const added = (await page.evaluate(visibleSet)).filter((p) => !baseline.has(p));
      if (added.length < 3) continue;
      const hash = simhash64(added);
      if (kept.some((k) => hamming(k.hash, hash) <= 3)) continue;
      const region = c.region ?? 'other';
      const words = region === 'other' ? [] : newIn(await page.evaluate(visibleContent), said);
      kept.push({
        ...(region !== 'other' && words.length ? { shared: { region, content: simhash64(words) } } : {}),
        name: `${LABEL[c.kind]}: ${c.name}`.slice(0, 60),
        kind: c.kind,
        steps,
        added: added.length,
        hash,
      });
    } catch (e) {
      if (e instanceof AppError && e.code === 'LMC-NAV-003') continue;
      if (!(e instanceof AppError)) throw e;
    } finally {
      await page.close().catch(() => {});
    }
  }
  return kept.map(({ hash: _h, ...s }) => s);
}
