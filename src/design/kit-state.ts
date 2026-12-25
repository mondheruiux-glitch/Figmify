import type { RunConfig } from '../config/schema.js';
import type { Store } from '../store/db.js';
import { paletteOf, type Palette } from './contrast.js';
import { deriveKit, type KitScreen } from './kit.js';
import { KitSchema, type Box, type Kit } from './kit-types.js';
import { snapKit } from './kit-tokens.js';
import { TokenSetSchema, type TokenSet } from './types.js';

/** Completed screens with their UI facts. `missing` counts completed screens captured without them. */
export function kitScreens(
  store: Store,
  runId: string,
): { screens: KitScreen[]; missing: number; total: number } {
  const screens: KitScreen[] = [];
  let total = 0;
  for (const j of store.listJobs(runId)) {
    if (j.status !== 'completed' || !j.nodeId) continue;
    total++;
    const ui = store.getScreenFacts(j.id)?.ui;
    // Without layers there is nothing to draw a component from: captured before 0.5.0.
    if (ui && (!ui.els.length || ui.els.some((e) => e.tree)))
      screens.push({
        jobId: j.id,
        frameId: j.nodeId,
        viewport: j.viewportId,
        stateKey: j.stateKey || null,
        ui,
      });
  }
  return { screens, missing: total - screens.length, total };
}

/** Icon boxes with the names the page gave them, per captured frame. */
export function iconList(store: Store, runId: string): Array<{ frameId: string; box: Box; name: string }> {
  const out: Array<{ frameId: string; box: Box; name: string }> = [];
  for (const { frameId, ui } of kitScreens(store, runId).screens.map((s) => ({
    frameId: s.frameId,
    ui: s.ui,
  })))
    for (const i of ui.icons ?? []) out.push({ frameId, box: i.box, name: i.name });
  return out;
}

export interface KitState {
  kit: Kit;
  edited: boolean;
  missing: number;
  total: number;
}

function tokenSetOf(store: Store, runId: string): TokenSet | undefined {
  const last = store.listEvents(runId, 'design.tokenset').at(-1);
  const parsed = last ? TokenSetSchema.safeParse(last.data?.set) : null;
  return parsed?.success && parsed.data.colors.length ? parsed.data : undefined;
}
/** The site's own lightest and darkest colours, from the run's token set when there is one. */
export function paletteOfRun(store: Store, runId: string): Palette | undefined {
  const set = tokenSetOf(store, runId);
  return set && paletteOf(set.colors.map((c) => c.hex));
}

/** The kit as measured, before its values are moved to tokens. The tokens are made from it, so it cannot need them. */
export function measuredKit(store: Store, runId: string, config: RunConfig, colors: string[] = []): Kit {
  return deriveKit(kitScreens(store, runId).screens, {
    maxSets: config.design.maxKitSets,
    states: config.design.kitStates,
    ...(colors.length ? { palette: paletteOf(colors), colors } : {}),
  });
}

/** The edited kit if there is one (until --reset); otherwise derived from the screens' UI facts. */
export function currentKit(store: Store, runId: string, config: RunConfig): KitState {
  const { missing, total } = kitScreens(store, runId);
  const set = store.listEvents(runId, 'design.kit.set').at(-1);
  const reset = store.listEvents(runId, 'design.kit.reset').at(-1);
  if (set && (!reset || reset.at < set.at)) {
    const parsed = KitSchema.safeParse(set.data?.kit);
    if (parsed.success) return { kit: parsed.data, edited: true, missing, total };
  }
  const tokens = tokenSetOf(store, runId);
  const kit = measuredKit(
    store,
    runId,
    config,
    tokens?.colors.map((c) => c.hex),
  );
  return { kit: tokens ? snapKit(kit, tokens) : kit, edited: false, missing, total };
}

export function saveKit(store: Store, runId: string, kit: Kit) {
  store.event(runId, 'design.kit.set', { kit });
}
export function resetKit(store: Store, runId: string) {
  store.event(runId, 'design.kit.reset', {});
}

/** The captured frames a picture or icon of the kit may come from. */
export const allowedFrames = (store: Store, runId: string): Set<string> =>
  new Set(kitScreens(store, runId).screens.map((s) => s.frameId));
