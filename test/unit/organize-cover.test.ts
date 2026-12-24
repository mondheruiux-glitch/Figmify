import { describe, expect, it } from 'vitest';
import { N, mockFigma, runScript, type MockFigma } from './figma-mock.js';

const FONT = { family: 'Inter', style: 'Regular' };

function text(figma: MockFigma, name: string, chars: string, w = 100, h = 20) {
  const t = figma.createText();
  t.name = name;
  t.characters = chars;
  t.fontName = FONT;
  t.resize(w, h);
  return t;
}

/** The two cover templates as the user keeps them on the "for claude" page. Returns the ids a run is given. */
function templates(figma: MockFigma) {
  const page = figma.createPage();
  const section = figma.createFrame();
  page.appendChild(section);
  const base = (name: string) => {
    const f = figma.createFrame();
    f.name = name;
    f.resize(1920, 1080);
    section.appendChild(f);
    const ids = {
      name: text(figma, 'Project Name', 'Project Name', 800, 113),
      meta: text(figma, 'host', 'host / date', 760, 72),
      logo: text(figma, 'Logo here', 'Logo here', 800, 75),
    };
    for (const t of Object.values(ids)) f.appendChild(t);
    const stats = ['Screens', 'Pages', 'Flows'].map((label, i) => {
      const box = figma.createFrame();
      box.name = label;
      const l = text(figma, label, label);
      const v = text(figma, String(i + 1), String(i + 1));
      box.appendChild(l);
      box.appendChild(v);
      f.appendChild(box);
      return [l.id, v.id] as [string, string];
    });
    return { f, tpl: { frame: f.id, name: ids.name.id, meta: ids.meta.id, logo: ids.logo.id, stats } };
  };
  const web = base('cover for websiite');
  const laptop = figma.createFrame();
  const photo = figma.createRectangle();
  photo.name = 'image here';
  photo.resize(1060, 651);
  laptop.appendChild(photo);
  web.f.appendChild(laptop);
  const mobile = base('cover for Mobile');
  const devices = [0, 1, 2].map(() => {
    const d = figma.createFrame();
    d.name = 'Device 13PM';
    const shot = figma.createFrame();
    shot.name = 'Screenshot';
    shot.resize(266, 575);
    d.appendChild(shot);
    mobile.f.appendChild(d);
    return d.id;
  });
  // what `template install` does: every piece carries the id it has in the template files
  for (const root of [web.f, mobile.f])
    for (const n of [root, ...root.findAll()]) n.setSharedPluginData('lmcap', 'tpl', n.id);
  return {
    page,
    web: web.f,
    mobile: mobile.f,
    tpl: { web: { ...web.tpl, photo: photo.id }, mobile: { ...mobile.tpl, devices } },
  };
}

function data(figma: MockFigma, extra: Record<string, unknown> = {}) {
  const cover = figma.createPage();
  const readme = figma.createPage();
  const t = templates(figma);
  return {
    cover,
    readme,
    t,
    data: {
      mode: 'cover',
      runId: 'run_1',
      coverPageId: cover.id,
      readmePageId: readme.id,
      thumbnail: true,
      exportable: false,
      tpl: t.tpl,
      phones: [],
      logo: null,
      cover: {
        site: 's.test',
        name: 'Shop',
        title: 'Website capture',
        date: '2026-12-18',
        stats: [
          ['Screens', '24'],
          ['Pages', '9'],
          ['Flows', '3'],
        ],
        status: 'Captured · as built',
      },
      readme: [
        {
          heading: 'About this file',
          lines: [{ text: 'Screens captured from https://s.test/ on 2026-12-18.' }],
        },
        {
          heading: 'Pages',
          lines: [{ text: 'Site map: every page by area', link: { type: 'NODE', value: '1:1' } }],
        },
      ],
      ...extra,
    },
  };
}
const textsOf = (n: N) => n.findAll((x) => x.type === 'TEXT').map((x) => x.characters);

describe('cover.js', () => {
  it('copies both templates, fills only the text, and leaves the originals alone', async () => {
    const figma = mockFigma();
    const { cover, t, data: d } = data(figma);
    const out = await runScript(figma, 'figma/cover.js', d);
    expect(cover.children.map((c) => c.name)).toEqual(['Cover', 'Cover · mobile']);
    const web = cover.children[0]!;
    expect(textsOf(web)).toEqual(
      expect.arrayContaining(['Shop', 's.test / 2026-12-18 · Captured · as built']),
    );
    expect(textsOf(web)).toEqual(expect.arrayContaining(['24', '9', '3']));
    expect(textsOf(web)).not.toContain('Project Name');
    expect(textsOf(web)).not.toContain('Logo here'); // no captured logo: the name takes its place
    expect(web.getSharedPluginData('lmcap', 'cover')).toBe('run_1');
    expect(out.coverId).toBe(web.id);
    expect(figma.thumbnail).toBe(web.id);
    // the template page is not changed
    expect(textsOf(t.web)).toContain('Project Name');
    expect(textsOf(t.web)).toContain('Logo here');
    expect(cover.children[1]!.x).toBe(1920 + 200);
  });

  it('rebuilds once: a second run replaces its own covers', async () => {
    const figma = mockFigma();
    const { cover, data: d } = data(figma);
    await runScript(figma, 'figma/cover.js', d);
    await runScript(figma, 'figma/cover.js', d);
    expect(cover.children).toHaveLength(2);
  });

  it('draws a plain cover and still builds the read me when the templates are gone', async () => {
    const figma = mockFigma();
    const a = data(figma);
    const out = await runScript(figma, 'figma/cover.js', {
      ...a.data,
      tpl: {
        web: { ...a.data.tpl.web, frame: '9:9' },
        mobile: { ...a.data.tpl.mobile, frame: '9:8' },
      },
    });
    expect(a.cover.children.map((c) => c.name)).toEqual(['Cover']);
    const plain = a.cover.children[0]!;
    expect(textsOf(plain)).toEqual(
      expect.arrayContaining(['Shop', 's.test / 2026-12-18 · Captured · as built', '24', 'Screens']),
    );
    expect(plain.getSharedPluginData('lmcap', 'cover')).toBe('run_1');
    expect(out).toMatchObject({ coverId: plain.id, mobileCoverId: null, template: false });
    expect(a.readme.children).toHaveLength(1);
    expect(figma.thumbnail).toBe(plain.id);
    // a rerun replaces the plain cover
    await runScript(figma, 'figma/cover.js', {
      ...a.data,
      tpl: { web: { frame: '9:9' }, mobile: { frame: '9:8' } },
    });
    expect(a.cover.children).toHaveLength(1);
  });

  it('stops with LMC-TPL-002 when a template slot is missing', async () => {
    const b = data(mockFigma());
    const f2 = mockFigma();
    const c = data(f2);
    await expect(
      runScript(f2, 'figma/cover.js', {
        ...c.data,
        tpl: { ...c.data.tpl, web: { ...c.data.tpl.web, logo: c.t.mobile.id } },
      }),
    ).rejects.toThrow(/LMC-TPL-002 cover-web has no Logo here/);
    expect(b).toBeDefined();
  });

  it('puts a copy of the captured logo in the slot, at the slot height', async () => {
    const figma = mockFigma();
    const captured = figma.createPage();
    const shot = figma.createFrame();
    captured.appendChild(shot);
    shot.resize(1440, 900);
    const logo = figma.createFrame();
    logo.name = 'brand';
    logo.resize(200, 50);
    logo.x = 40;
    logo.y = 20;
    shot.appendChild(logo);
    const { cover, data: d } = data(figma, {
      logo: { frameId: shot.id, box: { x: 40, y: 20, w: 200, h: 50 } },
    });
    const out = await runScript(figma, 'figma/cover.js', d);
    const web = cover.children[0]!;
    const g = web.findAll((n) => n.name === 'Logo')[0]!;
    expect(out.logo).toBe('captured');
    expect(g.height).toBeCloseTo(75 / 1); // scaled to the slot height 75 (capped by the 800 width)
    expect(textsOf(web)).not.toContain('Logo here');
  });

  it('puts the captured home screens in the laptop and the phones', async () => {
    const figma = mockFigma();
    const captured = figma.createPage();
    const desktop = figma.createFrame();
    const phone = figma.createFrame();
    captured.appendChild(desktop);
    captured.appendChild(phone);
    desktop.resize(1440, 6000);
    phone.resize(390, 5000);
    const { cover, data: d } = data(figma, {
      exportable: true,
      phones: [{ nodeId: phone.id, w: 390, h: 5000, label: 'Mobile' }],
    });
    (d.cover as Record<string, unknown>).hero = { nodeId: desktop.id, w: 1440, h: 6000, label: 'Desktop' };
    const out = await runScript(figma, 'figma/cover.js', d);
    const imaged = (n: N) =>
      n.findAll(
        (x) => Array.isArray(x.fills) && x.fills.some((f) => (f as { type?: string }).type === 'IMAGE'),
      );
    expect(imaged(cover.children[0]!).map((n) => n.name)).toEqual(['image here']);
    // the 3 phones all get a screen (one capture repeats)
    expect(imaged(cover.children[1]!).map((n) => n.name)).toEqual(['Screenshot', 'Screenshot', 'Screenshot']);
    expect(out.photos).toBe(4);
  });

  it('builds the read me once and hugs its height', async () => {
    const figma = mockFigma();
    const { readme, data: d } = data(figma);
    await runScript(figma, 'figma/cover.js', d);
    await runScript(figma, 'figma/cover.js', d);
    expect(readme.children).toHaveLength(1);
    const doc = readme.children[0]!;
    expect(doc.layoutMode).toBe('VERTICAL');
    expect(doc.primaryAxisSizingMode).toBe('AUTO');
    const block = doc.children.find((c) => c.name === 'Pages')!;
    const line = block.children.find((c) => c.characters.startsWith('Site map'))!;
    expect(line.layoutSizingHorizontal).toBe('FILL');
    expect(line.textAutoResize).toBe('HEIGHT');
  });
});
