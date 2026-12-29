import { describe, expect, it } from 'vitest';
import { mockFigma, runScript } from './figma-mock.js';

describe('sitemap.js and flows.js', () => {
  it('draws the site map once and replaces it on rerun', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    const data = {
      mode: 'sitemap',
      runId: 'run_1',
      pageId: page.id,
      home: { code: '1.01', title: 'Home', path: '/', badge: '', role: 'home', link: null, nav: false },
      columns: [
        {
          area: '2 Shop',
          cards: [
            {
              code: '2.01',
              title: 'Shop',
              path: '/shop',
              badge: '',
              role: 'listing',
              link: null,
              nav: true,
              indent: 0,
            },
          ],
        },
      ],
    };
    const first = await runScript(figma, 'figma/sitemap.js', data);
    const second = await runScript(figma, 'figma/sitemap.js', data);
    expect(first.cards).toBe(2);
    expect(page.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
    expect(second.sectionId).not.toBe(first.sectionId);
  });

  it('draws one Section per flow with thumbnails and links', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    const shot = figma.createFrame();
    shot.resize(1440, 3000);
    page.appendChild(shot);
    const data = {
      mode: 'flows',
      runId: 'run_1',
      pageId: page.id,
      thumbnails: true,
      thumbWidth: 320,
      thumbHeight: 200,
      gap: 200,
      pad: 120,
      others: [],
      flows: [
        {
          id: 'f1',
          name: 'F1 Browse and buy',
          rows: [
            {
              label: 'Desktop 1440',
              steps: [
                {
                  label: 'F1.1 · 1.01 Home',
                  title: 'Home',
                  via: 'start',
                  nodeId: shot.id,
                  width: 1440,
                  height: 3000,
                },
                {
                  label: 'F1.2 · 2.01 Shop',
                  title: 'Shop',
                  via: 'header nav',
                  nodeId: null,
                  width: 1440,
                  height: 2000,
                },
              ],
            },
          ],
        },
      ],
    };
    const out = await runScript(figma, 'figma/flows.js', data);
    expect(out).toMatchObject({ cards: 2, thumbnails: 1 });
    const section = page.children.find((c) => c.name === 'F1 Browse and buy')!;
    expect(section.type).toBe('SECTION');
    expect(section.findAll((n) => n.type === 'VECTOR')).toHaveLength(1);
    const again = await runScript(figma, 'figma/flows.js', data);
    expect(page.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
    expect(again.sections.f1).toBe(page.children.find((c) => c.type === 'SECTION')!.id);
  });

  it('draws site map cards that hug their text, with a preview, branches and a bus', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    const shot = figma.createFrame();
    shot.resize(1440, 5000);
    page.appendChild(shot);
    const card = (code: string, title: string, indent = 0) => ({
      code,
      title,
      path: `/${title.toLowerCase()}`,
      badge: '',
      role: 'content',
      link: shot.id,
      nav: true,
      size: { w: 1440, h: 5000 },
      indent,
    });
    const out = await runScript(figma, 'figma/sitemap.js', {
      mode: 'sitemap',
      runId: 'run_1',
      pageId: page.id,
      previews: true,
      home: { ...card('1.01', 'Home'), indent: undefined },
      columns: [
        { area: '2 Pricing', cards: [card('2.01', 'Pricing'), card('2.02', 'Plans', 1)] },
        { area: '3 About', cards: [card('3.01', 'About')] },
      ],
    });
    const section = page.children.find((c) => c.type === 'SECTION')!;
    const cards = section.children.filter((c) => /^\d\.\d\d /.test(c.name));
    expect(out.cards).toBe(4);
    expect(out.previews).toBe(4);
    expect(cards).toHaveLength(4);
    expect(cards.every((c) => c.primaryAxisSizingMode === 'AUTO')).toBe(true);
    expect(section.children.filter((c) => c.name === 'Branch')).toHaveLength(3);
    expect(section.children.filter((c) => c.name === 'Bus')).toHaveLength(1);
    expect(section.children.filter((c) => c.name === 'Drop')).toHaveLength(2);
  });

  it('explains an empty Flows page instead of leaving it blank', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    await runScript(figma, 'figma/flows.js', {
      mode: 'flows',
      runId: 'run_1',
      pageId: page.id,
      thumbnails: false,
      thumbWidth: 320,
      thumbHeight: 200,
      gap: 200,
      pad: 120,
      flows: [],
      others: [],
    });
    const note = page.children.find((c) => c.type === 'SECTION')!;
    expect(note.children.map((c) => c.characters).join(' ')).toContain('No flows yet');
  });
});
