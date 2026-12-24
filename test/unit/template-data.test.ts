import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTALL, TEMPLATE_PAGE, fnv, templateData } from '../../src/figma/template-data.js';
import { renderScript } from '../../src/figma/organizer.js';
import { mockFigma, runScript } from './figma-mock.js';

type Tree = { id?: string; kids?: Tree[]; ids?: string[] };
const collect = (t: Tree, out: string[] = []): string[] => {
  if (t.id) out.push(t.id);
  out.push(...(t.ids ?? []));
  for (const k of t.kids ?? []) collect(k, out);
  return out;
};

describe('template data', () => {
  it('check is small and names the root of each piece', () => {
    const check = templateData('check') as { roots: Record<string, string> };
    expect(check).toMatchObject({ mode: 'check', pageName: TEMPLATE_PAGE });
    expect('trees' in check).toBe(false);
    expect(check.roots.components).toBe('10731:4858');
  });

  it('install carries one piece, no picture, and the hash of what it carries', () => {
    const d = templateData('install', ['components']) as { trees: object; sum: number; bezel?: string };
    expect(Object.keys(d.trees)).toEqual(['components']);
    expect(d.bezel).toBeUndefined();
    expect(d.sum).toBe(fnv(JSON.stringify(d.trees)));
    expect(DEFAULT_INSTALL).toEqual(['components', 'cover']);
  });

  it('every install script a run needs fits one use_figma call', () => {
    for (const t of DEFAULT_INSTALL) {
      const code = renderScript('figma/template-install.js', templateData('install', [t]));
      expect(code.length).toBeLessThan(25_000);
    }
  });

  it('tag carries every tree and each piece id appears once', () => {
    const { trees } = templateData('tag') as { trees: Record<string, Tree> };
    expect(Object.keys(trees)).toEqual(['cover', 'sitemap', 'flows', 'components']);
    const ids = Object.values(trees).flatMap((t) => collect(t));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('10721:3358');
  });
});

describe('figma/template-install.js', () => {
  it('refuses a damaged copy and builds nothing', async () => {
    const figma = mockFigma();
    const d = templateData('install', ['components']) as { sum: number };
    const r = (await runScript(figma, 'figma/template-install.js', { ...d, sum: d.sum + 1 })) as {
      state: string;
    };
    expect(r.state).toBe('corrupt');
    expect(figma.root.children.some((p) => p.name === TEMPLATE_PAGE)).toBe(false);
  });

  it('adds one piece per call to the same page and skips a piece the page has', async () => {
    const figma = mockFigma();
    const run = (t: 'components' | 'cover') =>
      runScript(figma, 'figma/template-install.js', templateData('install', [t])) as Promise<{
        state: string;
        built: string[];
        skipped: string[];
        pageId: string;
      }>;
    const a = await run('components');
    expect(a).toMatchObject({ state: 'installed', built: ['components'] });
    const b = await run('cover');
    expect(b).toMatchObject({ state: 'installed', built: ['cover'], pageId: a.pageId });
    const c = await run('components');
    expect(c).toMatchObject({ built: [], skipped: ['components'] });
    expect(figma.root.children.filter((p) => p.name === TEMPLATE_PAGE)).toHaveLength(1);
    const check = (await runScript(figma, 'figma/template-install.js', templateData('check'))) as {
      has: string[];
    };
    expect(check.has.sort()).toEqual(['components', 'cover']);
    // the phone frame is drawn, not a picture
    const page = figma.root.children.find((p) => p.name === TEMPLATE_PAGE)!;
    const phone = page.findOne((n) => n.name === 'iPhone 13pm')!;
    expect((phone.fills as Array<{ type: string }>).some((f) => f.type === 'IMAGE')).toBe(false);
  });
});
