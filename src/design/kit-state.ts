import type { RunConfig } from '../config/schema.js';
import type { Store } from '../store/db.js';
import { paletteOf, type Palette } from './contrast.js';
import { deriveKit, type KitScreen } from './kit.js';
import { KitSchema, type Box, type Kit } from './kit-types.js';
import { TokenSetSchema } from './types.js';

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
    if (ui)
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

const boxKey = (frameId: string, b: Box) => `${frameId}|${b.x},${b.y},${b.w},${b.h}`;

export interface KitState {
  kit: Kit;
  edited: boolean;
  missing: number;
  total: number;
}

/** The site's own lightest and darkest colours, from the run's token set when there is one. */
export function paletteOfRun(store: Store, runId: string): Palette | undefined {
  const last = store.listEvents(runId, 'design.tokenset').at(-1);
  const parsed = last ? TokenSetSchema.safeParse(last.data?.set) : null;
  if (!parsed?.success || !parsed.data.colors.length) return undefined;
  return paletteOf(parsed.data.colors.map((c) => c.hex));
}

/** The edited kit if there is one (until --reset); otherwise derived from the screens' UI facts. */
export function currentKit(store: Store, runId: string, config: RunConfig): KitState {
  const { screens, missing, total } = kitScreens(store, runId);
  const set = store.listEvents(runId, 'design.kit.set').at(-1);
  const reset = store.listEvents(runId, 'design.kit.reset').at(-1);
  if (set && (!reset || reset.at < set.at)) {
    const parsed = KitSchema.safeParse(set.data?.kit);
    if (parsed.success) return { kit: parsed.data, edited: true, missing, total };
  }
  const kit = deriveKit(screens, {
    maxSets: config.design.maxKitSets,
    states: config.design.kitStates,
    palette: paletteOfRun(store, runId),
  });
  return { kit, edited: false, missing, total };
}

export function saveKit(store: Store, runId: string, kit: Kit) {
  store.event(runId, 'design.kit.set', { kit });
}
export function resetKit(store: Store, runId: string) {
  store.event(runId, 'design.kit.reset', {});
}

/** Every layer box an edit may point at: the elements the page reported. */
export function allowedSources(store: Store, runId: string): Set<string> {
  const out = new Set<string>();
  for (const s of kitScreens(store, runId).screens)
    for (const e of s.ui.els) out.add(boxKey(s.frameId, e.box));
  return out;
}
export { boxKey };

export interface KitResult {
  sections: Record<string, string>;
  sets: number;
  variants: number;
  states: number;
  labels: number;
  missing: string[];
  sourceIds: string[];
}
export function lastKitResult(store: Store, runId: string): KitResult | null {
  const e = store.listEvents(runId, 'design.kit').at(-1);
  return e?.data ? (e.data as unknown as KitResult) : null;
}
