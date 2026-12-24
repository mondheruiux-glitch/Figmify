import { mockFigma, runScript, type MockFigma, type N } from './figma-mock.js';
import { gridData, gridOf } from '../../src/design/kit-grid.js';
import type { KitSet } from '../../src/design/kit-types.js';

const solid = (r: number, g: number, b: number) => ({ type: 'SOLID', color: { r, g, b }, opacity: 1 });

export function text(figma: MockFigma, chars: string, x: number, y: number, w: number, h: number) {
  const t = figma.createText();
  t.characters = chars;
  t.fontName = { family: 'Inter', style: 'Regular' };
  t.fontSize = 15;
  t.fills = [solid(0, 0, 0)];
  t.x = x;
  t.y = y;
  t.resize(w, h);
  return t;
}
/** A captured button: icon (frame with a vector) at the left, then the text, centred on one row. */
export function capturedButton(figma: MockFigma, parent: N, withIcon: boolean) {
  const b = figma.createFrame();
  b.name = 'Frame 12';
  b.x = 100;
  b.y = 200;
  b.resize(140, 40);
  b.fills = [solid(0, 0.78, 0.52)];
  let x = 20;
  if (withIcon) {
    const icon = figma.createFrame();
    icon.name = 'Frame 13';
    icon.resize(16, 16);
    icon.x = 20;
    icon.y = 12;
    const v = figma.createVector();
    v.name = 'Vector 3';
    v.resize(12, 12);
    icon.appendChild(v);
    b.appendChild(icon);
    x = 44; // 16 icon + 8 gap
  }
  b.appendChild(text(figma, 'Get a quote', x, 12, 90, 16));
  parent.appendChild(b);
  return b;
}
export function pieces(figma: MockFigma) {
  const page = figma.createPage();
  const out: Record<string, string> = {};
  for (const [name, texts, w] of [
    ['category header', ['Title', 'Count', 'Description'], 1030],
    ['group divider', ['Title'], 1030],
    ['component block title', ['Title', 'Description'], 1030],
    ['row label', ['Label'], 150],
    ['column label', ['Label'], 160],
    ['surface light', [], 880],
    ['surface dark', [], 880],
  ] as Array<[string, string[], number]>) {
    const f = figma.createFrame();
    f.name = name;
    f.resize(w, 40);
    for (const t of texts) {
      const x = text(figma, t, 0, 0, 100, 16);
      x.name = t;
      f.appendChild(x);
    }
    page.appendChild(f);
    out[name] = f.id;
  }
  return out;
}

export function run(
  withIcon: boolean,
  doc?: Record<string, string>,
  extra: Record<string, unknown> = {},
  page?: string,
) {
  const figma = mockFigma();
  const screens = figma.createPage();
  const comps = figma.createPage();
  const frame = figma.createFrame();
  frame.resize(1440, 900);
  screens.appendChild(frame);
  capturedButton(figma, frame, withIcon);
  const set: KitSet = {
    key: 'button:button-primary',
    category: 'Buttons',
    name: 'Button / Primary',
    description: 'Used once.',
    uses: 1,
    screens: 1,
    ...(doc ? { doc: doc as unknown as KitSet['doc'] } : {}),
    ...(page ? { page } : {}),
    variants: [
      {
        key: 'Size=Medium, State=Default',
        props: { Size: 'Medium', State: 'Default' },
        src: { frameId: frame.id, box: { x: 100, y: 200, w: 140, h: 40 } },
        label: 'Go',
      },
    ],
  };
  const data = {
    mode: 'kit',
    runId: 'r',
    pageId: comps.id,
    palette: { light: '#ffffff', dark: '#061510' },
    pieces: pieces(figma),
    levels: [],
    kit: { version: 1, sets: [{ ...set, level: 'Atoms', group: 'Buttons', grid: gridData(gridOf(set)) }] },
    colorVars: {},
    ...extra,
  };
  return { figma, comps, out: runScript(figma, 'figma/kit.js', data) };
}
