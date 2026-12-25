import { chromium, type Browser } from 'playwright';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { callUi, probeUiStates } from '../../src/capture/ui-states.js';
import type { UiFacts } from '../../src/design/kit-types.js';
import { auditData, AuditPartSchema, verdictOf, type AuditPart } from '../../src/figma/audit.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { runScript, type MockFigma, type N } from '../unit/figma-mock.js';
import { scene } from '../unit/organize-scene.js';

/** What a capture puts in Figma for one element of a page. */
interface Layer {
  t: 'frame' | 'text' | 'icon' | 'image';
  name: string;
  b: [number, number, number, number];
  fill?: number[];
  stroke?: number[];
  sw?: number;
  r?: number;
  s?: string;
  size?: number;
  weight?: number;
  lh?: number;
  color?: number[];
  under?: boolean;
  path?: string;
  k: Layer[];
}

/** Reads a page the way a capture does: painted boxes, texts, icons and pictures, at their places. */
function readLayers(): Layer {
  const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const seen = (c: number[]) => (c[3] ?? 1) > 0;
  const walk = (el: Element): Layer => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const out: Layer = {
      t: 'frame',
      name: el.tagName.toLowerCase(),
      b: [r.x, r.y + scrollY, r.width, r.height],
      r: Math.min(parseFloat(cs.borderTopLeftRadius) || 0, 9999),
      k: [],
    };
    const bg = rgba(cs.backgroundColor);
    if (seen(bg)) out.fill = bg;
    const sw = parseFloat(cs.borderTopWidth);
    if (sw) {
      out.stroke = rgba(cs.borderTopColor);
      out.sw = sw;
    }
    if (el.tagName.toLowerCase() === 'svg')
      return {
        ...out,
        t: 'icon',
        path: [...el.querySelectorAll('path')].map((p) => p.getAttribute('d')).join(' '),
        color: rgba(cs.color),
      };
    if (el.tagName === 'IMG') return { ...out, t: 'image' };
    const font = {
      size: parseFloat(cs.fontSize),
      weight: Number(cs.fontWeight),
      lh: parseFloat(cs.lineHeight) || Math.round(parseFloat(cs.fontSize) * 1.2),
      under: cs.textDecorationLine.includes('underline'),
    };
    const input = el as HTMLInputElement;
    const words = el.tagName === 'SELECT' ? 'Stable' : input.placeholder;
    if (words && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
      const c = document.createElement('canvas').getContext('2d')!;
      c.font = `${font.weight} ${font.size}px ${cs.fontFamily}`;
      const left = parseFloat(cs.paddingLeft) + sw;
      const h = font.lh;
      out.k.push({
        t: 'text',
        name: 'placeholder',
        b: [r.x + left, r.y + scrollY + (r.height - h) / 2, c.measureText(words).width, h],
        s: words,
        color: rgba(el.tagName === 'SELECT' ? cs.color : getComputedStyle(el, '::placeholder').color),
        ...font,
        k: [],
      });
      return out;
    }
    for (const n of el.childNodes) {
      if (n.nodeType === 1 && getComputedStyle(n as Element).display !== 'none') {
        const c = n as Element;
        const cr = c.getBoundingClientRect();
        const some = (cr.width && cr.height) || c.children.length;
        if (some && c.checkVisibility() && !['SCRIPT', 'STYLE'].includes(c.tagName)) out.k.push(walk(c));
      } else if (n.nodeType === 3 && n.textContent!.trim()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        const b = range.getBoundingClientRect();
        if (!b.width) continue;
        const lines = Math.max(1, Math.round(b.height / font.lh));
        const h = lines * font.lh;
        out.k.push({
          t: 'text',
          name: 'text',
          // Text layers of a capture sit on their line box: a whole number of pixels below the top of its element.
          b: [b.x, r.y + scrollY + Math.round(b.y + (b.height - h) / 2 - r.y), b.width, h],
          s: n.textContent!.trim().replace(/\s+/g, ' '),
          color: rgba(cs.color),
          ...font,
          k: [],
        });
      }
    }
    return out;
  };
  return walk(document.body);
}

const STYLE: Record<number, string> = { 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold' };
const solid = ([r = 0, g = 0, b = 0, a = 1]: number[]) => [
  { type: 'SOLID', color: { r: r / 255, g: g / 255, b: b / 255 }, opacity: a },
];

function build(figma: MockFigma, parent: N, l: Layer, from: [number, number]) {
  const n =
    l.t === 'text' ? figma.createText() : l.t === 'image' ? figma.createRectangle() : figma.createFrame();
  parent.appendChild(n);
  n.name = l.name;
  if (l.t === 'text') {
    n.fontName = { family: 'Inter', style: STYLE[l.weight!] ?? 'Regular' };
    n.characters = l.s!;
    n.fontSize = l.size;
    n.lineHeight = { unit: 'PIXELS', value: l.lh };
    n.letterSpacing = { unit: 'PIXELS', value: 0 };
    n.fills = solid(l.color!);
    if (l.under) n.textDecoration = 'UNDERLINE';
  }
  n.resize(l.b[2], l.b[3]);
  n.x = l.b[0] - from[0];
  n.y = l.b[1] - from[1];
  if (l.t === 'image') n.fills = [{ type: 'IMAGE', imageHash: 'photo' }];
  if (l.t === 'frame') {
    n.fills = l.fill ? solid(l.fill) : [];
    n.strokes = l.stroke ? solid(l.stroke) : [];
    n.strokeWeight = l.sw ?? 0;
  }
  if (l.t !== 'text') n.cornerRadius = l.r ?? 0;
  if (l.t === 'icon') {
    const v = figma.createVector();
    v.vectorPaths = [{ windingRule: 'NONE', data: l.path }];
    v.strokes = solid(l.color!);
    n.appendChild(v);
    v.resize(l.b[2] * 0.8, l.b[3] * 0.8);
    v.x = l.b[2] * 0.1;
    v.y = l.b[3] * 0.1;
  }
  for (const k of l.k) build(figma, n, k, [l.b[0], l.b[1]]);
}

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
  const widths = new Map<string, number>();
  const learn = (l: Layer) => {
    if (l.t === 'text' && l.b[3] === l.lh) widths.set(`${l.s}|${l.size}|${l.weight}`, l.b[2]);
    l.k.forEach(learn);
  };
  learn(layers);
  const x = scene(undefined, undefined, {
    measure: (chars, size, weight) =>
      widths.get(`${chars}|${size}|${weight}`) ?? chars.length * size * (weight > 500 ? 0.56 : 0.52),
  });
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
