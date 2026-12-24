import { describe, expect, it } from 'vitest';
import { mockFigma, runScript } from './figma-mock.js';

describe('figma/foundations.js', () => {
  it('without tokens, says so instead of leaving the section empty', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    page.name = 'Components';
    const out = await runScript(figma, 'figma/foundations.js', {
      mode: 'foundations',
      runId: 'run1',
      pageId: page.id,
      maxIcons: 40,
      tokens: null,
    });
    expect(out).toMatchObject({ swatches: 0, icons: 0, bound: 0 });
    const texts = figma
      .all()
      .filter((n) => n.type === 'TEXT')
      .map((t) => t.characters);
    expect(texts.some((t) => t.startsWith('Run with design tokens on'))).toBe(true);
  });

  it('is rebuilt, not duplicated, on a second run', async () => {
    const figma = mockFigma();
    const page = figma.createPage();
    const data = { mode: 'foundations', runId: 'run1', pageId: page.id, maxIcons: 40, tokens: null };
    await runScript(figma, 'figma/foundations.js', data);
    await runScript(figma, 'figma/foundations.js', data);
    expect(page.children.filter((c) => c.name === '01 · Foundations')).toHaveLength(1);
  });
});
