import { describe, expect, it } from 'vitest';
import { mockFigma, runScript, type MockFigma, type N } from './figma-mock.js';

const solid = (r: number, g: number, b: number) => ({ type: 'SOLID', color: { r, g, b }, opacity: 1 });
let FONT = { family: 'Inter', style: 'Regular' };

function text(figma: MockFigma, chars: string) {
  const t = figma.createText();
  t.characters = chars;
  t.fontName = FONT;
  t.fontSize = 14;
  t.width = 40 + chars.length * 3; // hugging text: the width follows the words
  t.fills = [solid(1, 1, 1)];
  return t;
}
function button(figma: MockFigma, label: string, fill = solid(0, 198 / 255, 133 / 255)) {
  const b = figma.createFrame();
  b.name = 'Button';
  b.resize(120, 40);
  b.fills = [fill];
  b.cornerRadius = 8;
  const icon = figma.createVector();
  icon.resize(16, 16);
  b.appendChild(icon);
  b.appendChild(text(figma, label));
  return b;
}
function card(figma: MockFigma, title: string, withButton = true) {
  const c = figma.createFrame();
  c.name = 'Card';
  c.resize(300, 200);
  c.fills = [solid(1, 1, 1)];
  c.appendChild(text(figma, title));
  c.appendChild(text(figma, 'Body text of the card'));
  if (withButton) c.appendChild(button(figma, 'Buy'));
  return c;
}

function site(figma: MockFigma, build: (screen: N, i: number) => void, screens = 3) {
  const page = figma.createPage();
  const comps = figma.createPage();
  const frames: N[] = [];
  for (let i = 0; i < screens; i++) {
    const f = figma.createFrame();
    f.name = `Screen ${i}`;
    f.resize(1440, 900);
    page.appendChild(f);
    build(f, i);
    frames.push(f);
  }
  const data = (extra = {}) => ({
    mode: 'components',
    runId: 'r',
    host: 'a.test',
    pageId: comps.id,
    frameIds: frames.map((f) => f.id),
    minRepeats: 3,
    maxComponents: 40,
    ...extra,
  });
  return { page, comps, frames, data };
}

describe('figma/components.js', () => {
  it('builds one component for a repeated card, not for the button inside it', async () => {
    const figma = mockFigma();
    const { frames, comps, data } = site(figma, (f, i) => {
      f.appendChild(card(figma, `Title ${i}`));
      f.appendChild(card(figma, `A longer title ${i}!`));
    });
    const out = await runScript(figma, 'figma/components.js', data());
    expect(out).toMatchObject({ components: 1, sets: 0, occurrences: 6 });
    expect(out.names).toEqual(['Card']);
    const section = comps.children.find((c) => c.type === 'SECTION')!;
    const main = section.findAll((n) => n.type === 'COMPONENT');
    expect(main).toHaveLength(1);
    expect(main[0]!.description).toBe('Used 6 times on 3 screens');
    expect(main[0]!.getSharedPluginData('lmcap', 'sig')).not.toBe('');
    expect(frames[0]!.children).toHaveLength(2); // nothing is replaced by this step
  });
  it('puts look-alikes that differ only in colour into one variant set', async () => {
    const figma = mockFigma();
    const { comps, data } = site(figma, (f, i) => {
      f.appendChild(button(figma, `Go ${i}`));
      f.appendChild(button(figma, 'Cancel', solid(0.9, 0.9, 0.9)));
    });
    const out = await runScript(figma, 'figma/components.js', data());
    expect(out).toMatchObject({ components: 2, sets: 1, occurrences: 6 });
    const set = comps.findAll((n) => n.type === 'COMPONENT_SET')[0]!;
    expect(set.name).toBe('Button');
    expect(set.children.map((c) => c.name).sort()).toEqual(['Style=#00c685', 'Style=#e6e6e6']);
  });
  it('names generic "Container" layers by what they look like', async () => {
    const figma = mockFigma();
    const { data } = site(figma, (f, i) => {
      const c = card(figma, `T${i}`, false);
      c.name = 'Container';
      c.cornerRadius = 12;
      f.appendChild(c);
    });
    const out = await runScript(figma, 'figma/components.js', data());
    expect(out.names).toEqual(['Card 300×200']);
  });
  it('needs the minimum number of repeats and explains an empty page', async () => {
    const figma = mockFigma();
    const { comps, data } = site(figma, (f) => f.appendChild(card(figma, 'Only')), 2);
    const out = await runScript(figma, 'figma/components.js', data());
    expect(out.components).toBe(0);
    const note = comps.findAll((n) => n.type === 'TEXT').find((t) => t.characters.startsWith('No UI'))!;
    expect(note.characters).toContain('No UI repeats 3 or more times');
  });
  it('a rerun creates no duplicates', async () => {
    const figma = mockFigma();
    const { comps, data } = site(figma, (f, i) => f.appendChild(card(figma, `T${i}`)));
    await runScript(figma, 'figma/components.js', data());
    const again = await runScript(figma, 'figma/components.js', data());
    expect(again.components).toBe(1);
    expect(comps.findAll((n) => n.type === 'COMPONENT')).toHaveLength(1);
    expect(comps.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
  });
});

describe('figma/swap.js', () => {
  async function swapSetup(figma: MockFigma) {
    const s = site(figma, (f, i) => {
      f.appendChild(button(figma, `Go ${i}`));
      f.appendChild(button(figma, `Stop ${i}`));
    });
    const made = await runScript(figma, 'figma/components.js', s.data());
    const swapData = {
      mode: 'swap',
      runId: 'r',
      areaKey: 'area:a1',
      pageId: s.page.id,
      componentsSection: made.sectionId,
      frameIds: s.frames.map((f) => f.id),
    };
    return { ...s, swapData };
  }
  it('replaces repeats with instances that keep their own text', async () => {
    const figma = mockFigma();
    const { frames, swapData } = await swapSetup(figma);
    const out = await runScript(figma, 'figma/swap.js', swapData);
    expect(out).toEqual({ swapped: 6, skipped: 0, reverted: 0, kit: 0 });
    const first = frames[0]!.children;
    expect(first.map((c) => c.type)).toEqual(['INSTANCE', 'INSTANCE']);
    const label = (n: N) => (n.findAll((x) => x.type === 'TEXT')[0] as N).characters;
    expect(first.map(label)).toEqual(['Go 0', 'Stop 0']);
  });
  it('keeps the original when a font cannot be loaded', async () => {
    FONT = { family: 'Instrument Serif', style: 'Regular' };
    try {
      const figma = mockFigma();
      const { frames, swapData } = await swapSetup(figma);
      const out = await runScript(figma, 'figma/swap.js', swapData);
      expect(out).toEqual({ swapped: 0, skipped: 0, reverted: 6, kit: 0 });
      expect(frames[0]!.children.map((c) => c.type)).toEqual(['FRAME', 'FRAME']);
      expect(frames[0]!.children.every((c) => c.children.length === 2)).toBe(true);
    } finally {
      FONT = { family: 'Inter', style: 'Regular' };
    }
  });
  it('removes an instance whose size differs from the original', async () => {
    const figma = mockFigma();
    const { frames, comps, swapData } = await swapSetup(figma);
    comps.findAll((n) => n.type === 'COMPONENT')[0]!.width = 150;
    const out = await runScript(figma, 'figma/swap.js', swapData);
    expect(out.swapped).toBe(0);
    expect(out.reverted).toBe(6);
    expect(frames[0]!.children.map((c) => c.type)).toEqual(['FRAME', 'FRAME']);
  });
});

describe('figma/components.js with the UI kit', () => {
  it('names its section Patterns and leaves out layers the kit took and tiny icon pieces', async () => {
    const figma = mockFigma();
    const { comps, frames, data } = site(figma, (f, i) => {
      const c = card(figma, `T${i}`, true);
      f.appendChild(c);
      const icon = figma.createFrame();
      icon.name = 'Container';
      icon.resize(24, 24);
      icon.appendChild(figma.createVector());
      icon.appendChild(figma.createVector());
      f.appendChild(icon);
    });
    // the kit already took each card's button
    for (const f of frames)
      for (const b of f.findAll((n) => n.name === 'Button')) b.setSharedPluginData('lmcap', 'kit', 'button');
    const out = await runScript(figma, 'figma/components.js', data());
    expect(out.names).toEqual(['Card']); // no Button pattern, no 24×24 graphic
    expect(comps.children.find((c) => c.type === 'SECTION')!.name).toBe('Patterns');
  });
});
