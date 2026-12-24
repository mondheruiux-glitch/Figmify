import { describe, expect, it } from 'vitest';
import { mockFigma, N, runScript, type MockFigma } from './figma-mock.js';

const run = async (figma: MockFigma, data: unknown) => runScript(figma, 'figma/organize.js', data);

const base = { runId: 'run_1', pageName: 'LMCAP · shop.test', gap: 200, emptyWidth: 1600, emptyHeight: 400 };

describe('organize.js', () => {
  it('setup is idempotent', async () => {
    const figma = mockFigma();
    const data = {
      ...base,
      mode: 'setup',
      sections: [
        { key: 'section:r_a', name: 'Home' },
        { key: 'section:r_b', name: 'Pricing' },
      ],
    };
    const first = await run(figma, data);
    const second = await run(figma, data);
    expect(second).toEqual(first);
    expect(figma.root.children).toHaveLength(1);
    expect(figma.root.children[0]!.children.map((c) => c.name)).toEqual(['Home', 'Pricing']);
  });

  it('arrange matches untagged frames by width, names and lays them out by column', async () => {
    const figma = mockFigma();
    const { sections } = (await run(figma, {
      ...base,
      mode: 'setup',
      sections: [{ key: 'section:r_a', name: 'Home' }],
    })) as { sections: Record<string, string> };
    const section = await figma.getNodeByIdAsync(sections['section:r_a']!);
    const mobile = new N('FRAME', 390, 2000);
    const desktop = new N('FRAME', 1440, 3000);
    const stray = new N('FRAME', 999, 10);
    section!.appendChild(mobile);
    section!.appendChild(desktop);
    section!.appendChild(stray);
    const report = await run(figma, {
      ...base,
      mode: 'arrange',
      sectionOrder: ['section:r_a'],
      frames: [
        {
          jobId: 'j_d',
          sectionId: section!.id,
          nodeId: null,
          width: 1440,
          name: 'Home · Desktop 1440',
          col: 0,
          row: 0,
        },
        {
          jobId: 'j_m',
          sectionId: section!.id,
          nodeId: null,
          width: 390,
          name: 'Home · Mobile 390',
          col: 1,
          row: 0,
        },
      ],
    });
    expect(report).toMatchObject({ arranged: 2, byWidth: 2, missing: [], orphans: [stray.id] });
    // Captured frames clip like a web page, so overflowing decoration cannot widen exports and previews.
    expect([desktop.clipsContent, mobile.clipsContent]).toEqual([true, true]);
    expect([desktop.name, desktop.x, mobile.name, mobile.x]).toEqual([
      'Home · Desktop 1440',
      120,
      'Home · Mobile 390',
      120 + 1440 + 200,
    ]);
    expect(section!.width).toBe(120 + 1440 + 200 + 390 + 120);
    // second arrange finds frames by tag, not width
    const again = await run(figma, {
      ...base,
      mode: 'arrange',
      sectionOrder: ['section:r_a'],
      frames: [{ jobId: 'j_d', sectionId: section!.id, nodeId: null, width: 1, name: 'x', col: 0, row: 0 }],
    });
    expect(again).toMatchObject({ arranged: 1, byWidth: 0 });
  });

  it('prefers the new node over the old tagged frame after a recapture', async () => {
    const figma = mockFigma();
    const { sections } = (await run(figma, {
      ...base,
      mode: 'setup',
      sections: [{ key: 'section:r_a', name: 'Home' }],
    })) as { sections: Record<string, string> };
    const section = (await figma.getNodeByIdAsync(sections['section:r_a']!))!;
    const page = section.parent!;
    const old = new N('FRAME', 390, 7066);
    old.setSharedPluginData('lmcap', 'job', 'j_m');
    section.appendChild(old);
    const fresh = new N('FRAME', 390, 13510);
    page.appendChild(fresh); // Figma puts new captures on the page
    const report = await run(figma, {
      ...base,
      mode: 'arrange',
      sectionOrder: ['section:r_a'],
      frames: [
        {
          jobId: 'j_m',
          sectionId: section.id,
          nodeId: fresh.id,
          width: 390,
          name: 'Home · Mobile 390',
          col: 0,
          row: 0,
        },
      ],
    });
    expect(report).toMatchObject({ arranged: 1, replaced: [old.id] });
    expect(fresh.parent).toBe(section);
    expect(fresh.name).toBe('Home · Mobile 390');
    expect(old.name.startsWith('[replaced] ')).toBe(true);
    expect(old.getSharedPluginData('lmcap', 'job')).toBe('');
    expect(old.y).toBeGreaterThanOrEqual(fresh.y + fresh.height);
  });

  it('arrange leaves room for the spec card', async () => {
    const figma = mockFigma();
    const { sections } = await run(figma, {
      ...base,
      mode: 'setup',
      sections: [{ key: 'section:r_a', name: 'Home' }],
    });
    const section = (await figma.getNodeByIdAsync(sections['section:r_a']))!;
    const desktop = new N('FRAME', 1440, 3000);
    section.appendChild(desktop);
    await run(figma, {
      ...base,
      mode: 'arrange',
      leftInset: 560,
      sectionOrder: ['section:r_a'],
      frames: [
        {
          jobId: 'j_d',
          sectionId: section.id,
          nodeId: desktop.id,
          width: 1440,
          name: 'Home',
          col: 0,
          row: 0,
        },
      ],
    });
    expect(desktop.x).toBe(120 + 560);
  });

  it('setup finds a Section moved to another page by its stored id', async () => {
    const figma = mockFigma();
    const setupData = { ...base, mode: 'setup', sections: [{ key: 'section:r_a', name: 'Home' }] };
    const { sections } = await run(figma, setupData);
    const section = (await figma.getNodeByIdAsync(sections['section:r_a']))!;
    const areaPage = figma.createPage();
    areaPage.appendChild(section);
    const again = await run(figma, { ...setupData, known: { 'section:r_a': section.id } });
    expect(again.sections['section:r_a']).toBe(section.id);
    expect(figma.root.children[0]!.children).toHaveLength(0);
    expect(section.parent).toBe(areaPage);
  });
});
