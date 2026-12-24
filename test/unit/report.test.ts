import { describe, expect, it } from 'vitest';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { buildReport, nodeLink } from '../../src/cli/commands/report.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { runScript } from './figma-mock.js';
import { scene } from './organize-scene.js';

describe('nodeLink', () => {
  const url = 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site?node-id=1-2&t=xyz';
  it('keeps the file path, drops the rest and turns 0:12 into 0-12', () => {
    expect(nodeLink(url, 'AbCdEfGhIjKlMnOpQrStUv', '0:12')).toBe(
      'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site?node-id=0-12',
    );
  });
  it('falls back to the file key when the stored URL is not a URL', () => {
    expect(nodeLink('u', 'AbCdEfGhIjKlMnOpQrStUv', '3:4')).toBe(
      'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv?node-id=3-4',
    );
  });
});

describe('report', () => {
  it('lists every page of the file with a link, the counts, and only the sampled template as a gap after a clean run', async () => {
    const x = scene();
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    for (const step of organizeSteps(bp)) {
      const { file, data } = stepData(x.store, x.run.id, x.config, step);
      recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
    }
    const r = buildReport(x.store, x.run, x.config);
    expect(r.organized).toBe(true);
    expect(r.pages.map((p) => p.name)).toEqual(['Cover', 'Read me', 'Site map', 'Flows', 'Screens']);
    for (const p of r.pages) expect(p.link).toMatch(/\?node-id=\d+-\d+$/);
    expect(r.counts.screens).toBe(x.store.listJobs(x.run.id).filter((j) => j.status === 'completed').length);
    expect(r.counts.flows).toBe(bp.flows.length);
    expect(r.gaps.map((g) => g.label)).toEqual(['/blog/:item']);
    expect(r.followUps[0]).toMatch(/thumbnail/);
  });

  it('reports what was not captured with a reason and a fix, at most 20 lines, and counts the rest', () => {
    const x = scene();
    for (let i = 0; i < 25; i++)
      x.store.setCoverage(x.run.id, {
        key: `g${i}`,
        label: `/team/:id-${i}`.padEnd(80, 'x'),
        status: 'not-captured',
        reason: 'needs-example',
        detail: null,
      });
    // Not gaps: captured, and a soft-404 that was never a screen.
    x.store.setCoverage(x.run.id, { key: 'c', label: '/ok', status: 'captured', reason: '', detail: null });
    x.store.setCoverage(x.run.id, {
      key: 's',
      label: '/old',
      status: 'skipped',
      reason: 'soft-404',
      detail: null,
    });
    const r = buildReport(x.store, x.run, x.config);
    expect(r.organized).toBe(false);
    expect(r.gaps).toHaveLength(20);
    expect(r.moreGaps).toBe(6); // 25 + 1 sampled template - 20
    expect(r.gaps[0]).toMatchObject({
      reason: expect.stringContaining('placeholder'),
      fix: expect.stringContaining('--include'),
    });
    expect(r.gaps.every((g) => g.label.length <= 60)).toBe(true);
  });

  it('counts the screens nobody links to as hidden screens, and says nothing when there are none', () => {
    expect(
      (() => {
        const none = scene();
        return buildReport(none.store, none.run, none.config).counts;
      })(),
    ).not.toHaveProperty('hiddenScreens');
    const x = scene();
    const [a, b, c] = x.store.listRoutes(x.run.id, 'keep');
    x.store.updateRoute(a!.id, { hidden: true });
    x.store.updateRoute(b!.id, { hidden: true });
    x.store.updateRoute(c!.id, { hidden: true, status: 'skipped', skipReason: 'soft-404' });
    expect(buildReport(x.store, x.run, x.config).counts.hiddenScreens).toBe(2);
  });
});
