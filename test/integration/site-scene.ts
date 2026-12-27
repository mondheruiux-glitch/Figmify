import { chromium, type Browser } from 'playwright';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { callUi, probeUiStates } from '../../src/capture/ui-states.js';
import type { UiFacts } from '../../src/design/kit-types.js';
import { auditData, AuditPartSchema, verdictOf, type AuditPart } from '../../src/figma/audit.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { runScript, type MockFigma, type N } from '../unit/figma-mock.js';
import { scene } from '../unit/organize-scene.js';
import { build, measureOf, readLayers } from '../fixtures/layers.js';

export interface Site {
  x: ReturnType<typeof scene> & { config: ReturnType<typeof scene>['config'] };
  figma: MockFigma;
  frame: N;
  ui: UiFacts;
  comps: () => N;
  step: (name: string) => Promise<Record<string, number>>;
  run: () => Promise<Record<string, Record<string, number>>>;
  audit: () => Promise<ReturnType<typeof verdictOf>>;
}

/** A page captured into the mock Figma, with every design step ready to run on it. */
export async function siteScene(url: string, browser?: Browser): Promise<Site> {
  const b = browser ?? (await chromium.launch());
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  const layers = await page.evaluate(readLayers);
  const found = await callUi(page, { op: 'collect', max: 400, probes: 24 });
  const ui = await probeUiStates(page, found, ['hover', 'focus', 'pressed']);
  await page.close();
  if (!browser) await b.close();

  // Texts are as wide in the mock as they were in the browser.
  const { learn, measure } = measureOf();
  learn(layers);
  const x = scene(undefined, undefined, { measure });
  const home = x.store.listJobs(x.run.id).find((j) => j.routeId === x.home)!;
  const frame = x.figma.all().find((n) => n.id === home.nodeId)!;
  frame.resize(1440, Math.max(900, layers.b[3]));
  build(x.figma, frame, layers, [0, 0]);
  x.store.setScreenFacts(x.run.id, home.id, { ...x.store.getScreenFacts(home.id)!, ui });
  const config = {
    ...x.config,
    design: { ...x.config.design, tokens: true, components: true, kit: true, icons: true, swap: true },
  };
  x.store.setRunConfig(x.run.id, config);
  const runId = x.run.id;
  const step = async (name: string) => {
    const { file, data } = stepData(x.store, runId, config, name);
    return recordStep(x.store, runId, name, await runScript(x.figma, file, JSON.parse(JSON.stringify(data))));
  };
  return {
    x: { ...x, config },
    figma: x.figma,
    frame,
    ui,
    comps: () => x.figma.root.children.find((p) => p.name === 'Components')!,
    step,
    run: async () => {
      const out: Record<string, Record<string, number>> = {};
      for (const s of organizeSteps(loadBlueprint(x.store, runId, config), config.design))
        out[s] = await step(s);
      return out;
    },
    audit: async () => {
      const bp = loadBlueprint(x.store, runId, config);
      const parts: AuditPart[] = [];
      for (const s of ['audit:file', 'audit:screens:0'])
        parts.push(
          AuditPartSchema.parse(
            JSON.parse(
              JSON.stringify(
                await runScript(x.figma, 'figma/audit.js', auditData(x.store, runId, config, bp, s)),
              ),
            ),
          ),
        );
      return verdictOf(parts, { store: x.store, runId, config, bp });
    },
  };
}
