import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { renderScript } from '../../src/figma/organizer.js';
import { layout, layoutRoot, type Measure } from './figma-layout.js';

/**
 * Real Figma throws when a script reads a property the node does not have ("no such property 'x' on FRAME node").
 * The mock does the same: a read of a name that is neither set on the node nor in the Plugin API typings throws.
 * `figma-api-names.json` is every member name of the Plugin API typings (a name valid on some node types is
 * allowed on all, so the mock is still looser than Figma, but a typo or an invented property fails the test).
 */
const API_NAMES = new Set<string>(
  JSON.parse(readFileSync(new URL('./figma-api-names.json', import.meta.url), 'utf8')) as string[],
);
const PASS = new Set(['then', 'toJSON', 'asymmetricMatch', '$$typeof', 'nodeType', 'tagName', 'inspect']);
/** Set by `mockFigma({ measure })`: sizes and places are then worked out like Figma's Auto Layout does. */
let measure: Measure | null = null;
let busy = false;
let version = 0;
const done = new WeakMap<object, number>();
const PLACED = new Set<string | symbol>(['x', 'y', 'width', 'height', 'absoluteBoundingBox']);
function settle(n: N) {
  if (!measure || busy) return;
  busy = true;
  try {
    const root = layoutRoot(n);
    if (done.get(root) !== version) {
      layout(root, measure);
      done.set(root, version);
    }
  } finally {
    busy = false;
  }
}
function strict<T extends object>(target: T, label: (t: T) => string): T {
  return new Proxy(target, {
    set(t, prop, value, receiver) {
      if (!busy) version++;
      return Reflect.set(t, prop, value, receiver);
    },
    get(t, prop, receiver) {
      if (measure && !busy && PLACED.has(prop) && t instanceof N) settle(receiver as N);
      if (typeof prop === 'symbol' || prop in t || API_NAMES.has(prop) || PASS.has(prop))
        return Reflect.get(t, prop, receiver);
      throw new Error(`no such property '${prop}' on ${label(t)}`);
    },
  });
}

let nextId = 1;
/** Styles by ID, shared by every node of the mock. */
const styles = new Map<string, unknown>();
/** Minimal Plugin API node: enough of SceneNode for the lmcap use_figma scripts. */
export class N {
  [k: string]: unknown;
  id = `1:${nextId++}`;
  name = '';
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  children: N[] = [];
  parent: N | null = null;
  private paintsFill: unknown[] = [];
  private paintsStroke: unknown[] = [];
  get fills(): unknown[] {
    return this.paintsFill;
  }
  set fills(v: unknown[]) {
    this.paintsFill = N.settle(v, this.paintsFill);
  }
  get strokes(): unknown[] {
    return this.paintsStroke;
  }
  set strokes(v: unknown[]) {
    this.paintsStroke = N.settle(v, this.paintsStroke);
  }
  /** A newly bound colour variable resets the paint's opacity to 1; assigning it again keeps what is set. */
  private static settle(v: unknown[], before: unknown[]) {
    return v.map((p, i) => {
      const id = (p as { boundVariables?: { color?: { id: string } } })?.boundVariables?.color?.id;
      const was = (before[i] as { boundVariables?: { color?: { id: string } } } | undefined)?.boundVariables
        ?.color?.id;
      return id && id !== was ? { ...(p as object), opacity: 1 } : p;
    });
  }
  /** Page-relative box: the sum of the offsets of the node and its ancestors, like Figma's absoluteBoundingBox. */
  get absoluteBoundingBox() {
    let x = 0;
    let y = 0;
    for (let n: N | null = this; n && n.type !== 'PAGE' && n.type !== 'DOCUMENT'; n = n.parent) {
      x += n.x;
      y += n.y;
    }
    return { x, y, width: this.width, height: this.height };
  }
  addComponentProperty(name: string, type: string, value: string | boolean) {
    if (this.type === 'COMPONENT' && this.parent?.type === 'COMPONENT_SET')
      throw new Error('Can only add component properties to a component set or a component outside one');
    const key = `${name}#${Object.keys((this.componentPropertyDefinitions as object) ?? {}).length}:0`;
    this.componentPropertyDefinitions = {
      ...((this.componentPropertyDefinitions as object) ?? {}),
      [key]: { type, defaultValue: value },
    };
    return key;
  }
  editComponentProperty(key: string, change: { defaultValue: string | boolean }) {
    Object.assign((this.componentPropertyDefinitions as Record<string, object>)[key]!, change);
    return key;
  }
  /** The component's properties with the values of this instance. */
  get componentProperties(): Record<string, { type: string; value: unknown }> {
    if (this.type !== 'INSTANCE') throw new Error('componentProperties is only on instances');
    const main = this.mainComponent as N;
    const owner = main.parent?.type === 'COMPONENT_SET' ? main.parent : main;
    const defs = (owner.componentPropertyDefinitions ?? {}) as Record<
      string,
      { type: string; defaultValue: unknown }
    >;
    return Object.fromEntries(
      Object.entries(defs).map(([k, d]) => [
        k,
        { type: d.type, value: this.propertyValues.has(k) ? this.propertyValues.get(k) : d.defaultValue },
      ]),
    );
  }
  private propertyValues = new Map<string, unknown>();
  async getInstancesAsync(): Promise<N[]> {
    let top: N = this;
    while (top.parent) top = top.parent;
    return top.findAll((n) => n.type === 'INSTANCE' && n.mainComponent === this);
  }
  swapComponent(main: N) {
    const fresh = main.createInstance();
    this.children = fresh.children;
    for (const c of this.children) c.parent = this;
    this.mainComponent = main;
  }
  private sizing: Record<string, string> = {};
  private setSizing(axis: string, v: string) {
    const auto = (n: N | null) => !!n?.layoutMode && n.layoutMode !== 'NONE';
    if (v === 'FILL' && !auto(this.parent)) throw new Error('FILL needs an auto-layout parent');
    if (v === 'HUG' && !auto(this) && this.type !== 'TEXT')
      throw new Error('HUG can only be set on auto-layout frames and text');
    this.sizing[axis] = v;
  }
  /** What Figma does with a frame that just got Auto Layout: it hugs what is in it. */
  private hugs(axis: 'x' | 'y') {
    if (this.type === 'TEXT') return this.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'HUG' : 'FIXED';
    if (!this.layoutMode || this.layoutMode === 'NONE') return 'FIXED';
    const primary = (this.layoutMode === 'HORIZONTAL') === (axis === 'x');
    return (primary ? this.primaryAxisSizingMode : this.counterAxisSizingMode) === 'FIXED' ? 'FIXED' : 'HUG';
  }
  get layoutSizingHorizontal(): string {
    return this.sizing.x ?? this.hugs('x');
  }
  set layoutSizingHorizontal(v: string) {
    this.setSizing('x', v);
  }
  get layoutSizingVertical(): string {
    return this.sizing.y ?? this.hugs('y');
  }
  set layoutSizingVertical(v: string) {
    this.setSizing('y', v);
  }
  boundVariables: Record<string, { type: 'VARIABLE_ALIAS'; id: string }> = {};
  textStyleId = '';
  effectStyleId = '';
  annotations: unknown[] = [];
  reactions: unknown[] = [];
  clipsContent = false;
  characters = '';
  hyperlinks: unknown[] = [];
  /** The link of the whole text; lmcap never links a part of one. */
  get hyperlink(): unknown {
    return (this.hyperlinks.at(-1) as { link: unknown } | undefined)?.link ?? null;
  }
  // Real Figma refuses two starting points for one node ("Found duplicate input nodeIds").
  private _starts: Array<{ nodeId: string; name: string }> = [];
  get flowStartingPoints(): Array<{ nodeId: string; name: string }> {
    return this._starts;
  }
  set flowStartingPoints(v: Array<{ nodeId: string; name: string }>) {
    if (new Set(v.map((s) => s.nodeId)).size !== v.length)
      throw new Error('in set_flowStartingPoints: Found duplicate input nodeIds');
    this._starts = v;
  }
  devStatus: unknown = null;
  removed = false;
  private data = new Map<string, string>();
  constructor(
    public type: string,
    w = 0,
    h = 0,
  ) {
    this.width = w;
    this.height = h;
    return strict(this, (t) => `${t.type} node`);
  }
  appendChild(c: N) {
    if (c.parent) c.parent.children = c.parent.children.filter((x) => x !== c);
    c.parent = this;
    this.children.push(c);
  }
  insertChild(i: number, c: N) {
    if (c.parent) c.parent.children = c.parent.children.filter((x) => x !== c);
    c.parent = this;
    this.children.splice(i, 0, c);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this);
    this.parent = null;
    this.removed = true;
  }
  getSharedPluginData(ns: string, k: string) {
    return this.data.get(`${ns}:${k}`) ?? '';
  }
  setSharedPluginData(ns: string, k: string, v: string) {
    // Figma forgets a key that is set to an empty string.
    if (v === '') this.data.delete(`${ns}:${k}`);
    else this.data.set(`${ns}:${k}`, v);
  }
  getSharedPluginDataKeys(ns: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(`${ns}:`)).map((k) => k.slice(ns.length + 1));
  }
  resizeWithoutConstraints(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.sizing = { x: 'FIXED', y: 'FIXED' };
  }
  /** Like Figma: resizing pins an auto-layout frame (and a text node) to a fixed size. */
  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    if (this.layoutMode && this.layoutMode !== 'NONE') {
      this.primaryAxisSizingMode = 'FIXED';
      this.counterAxisSizingMode = 'FIXED';
    }
    this.sizing = { x: 'FIXED', y: 'FIXED' };
    if (this.type === 'TEXT') this.textAutoResize = 'NONE';
  }
  rescale(k: number) {
    this.width *= k;
    this.height *= k;
  }
  async loadAsync() {}
  async setReactionsAsync(r: unknown[]) {
    this.reactions = r;
  }
  async setVectorNetworkAsync(v: unknown) {
    this.vectorNetwork = v;
  }
  async exportAsync() {
    return new Uint8Array([1, 2, 3]);
  }
  /** Deep copy, placed next to the original like Figma does. */
  clone(): N {
    const c = this.copyTree();
    if (this.parent) this.parent.appendChild(c);
    return c;
  }
  copyTree(type = this.type): N {
    const c = new N(type, this.width, this.height);
    for (const k of Object.keys(this)) {
      if (['id', 'parent', 'children', 'removed', 'data', 'type', 'mainComponent'].includes(k)) continue;
      c[k] = structuredClone(this[k]);
    }
    if (this.type === 'INSTANCE') c.mainComponent = this.mainComponent;
    c.data = new Map(this.data);
    for (const ch of this.children) {
      const cc = ch.copyTree();
      cc.parent = c;
      c.children.push(cc);
    }
    return c;
  }
  setBoundVariable(field: string, v: { id: string }) {
    this.boundVariables[field] = { type: 'VARIABLE_ALIAS', id: v.id };
  }
  async setTextStyleIdAsync(id: string) {
    const st = styles.get(id) as Record<string, unknown> | undefined;
    if (!st || this.type !== 'TEXT') throw new Error('not a text style');
    Object.assign(
      this,
      structuredClone({
        fontName: st.fontName,
        fontSize: st.fontSize,
        lineHeight: st.lineHeight,
        letterSpacing: st.letterSpacing,
      }),
    );
    this.textStyleId = id;
  }
  async setEffectStyleIdAsync(id: string) {
    const st = styles.get(id) as { effects: unknown[] } | undefined;
    if (!st) throw new Error('not an effect style');
    this.effects = structuredClone(st.effects);
    this.effectStyleId = id;
  }
  setProperties(props: Record<string, string | boolean>) {
    const defs = this.componentProperties;
    for (const [key, value] of Object.entries(props)) {
      if (!defs[key]) throw new Error(`Could not find a component property with name: ${key}`);
      this.propertyValues.set(key, value);
      for (const n of this.findAll()) {
        const refs = (n.componentPropertyReferences ?? {}) as Record<string, string>;
        // Only layers of this component: a nested instance has properties of its own.
        let owner = n.parent;
        while (owner && owner.type !== 'INSTANCE') owner = owner.parent;
        if (owner !== this) continue;
        if (refs.characters === key) n.characters = value as string;
        if (refs.visible === key) n.visible = value;
        if (refs.mainComponent === key) {
          let top: N = n;
          while (top.parent) top = top.parent;
          const main = (top.findAll((x) => x.id === value)[0] ?? this.findMain(value as string)) as N | null;
          if (main) n.swapComponent(main);
        }
      }
    }
  }
  private findMain(id: string): N | null {
    let top = this.mainComponent as N;
    while (top.parent) top = top.parent;
    return top.findOne((x) => x.id === id);
  }
  createInstance(): N {
    if (this.type !== 'COMPONENT') throw new Error('createInstance is only on components');
    const i = this.copyTree('INSTANCE');
    i.mainComponent = this;
    delete i.description;
    return i;
  }
  findAllWithCriteria(o: { types: string[] }): N[] {
    return this.findAll((n) => o.types.includes(n.type));
  }
  async getMainComponentAsync(): Promise<N | null> {
    return (this.mainComponent as N | undefined) ?? null;
  }
  findOne(fn: (n: N) => boolean): N | null {
    return this.findAll(fn)[0] ?? null;
  }
  setRangeHyperlink(start: number, end: number, link: unknown) {
    this.hyperlinks.push({ start, end, link });
  }
  setRangeTextDecoration() {}
  findAll(fn: (n: N) => boolean = () => true): N[] {
    const out: N[] = [];
    const walk = (n: N) =>
      n.children.forEach((c) => {
        if (fn(c)) out.push(c);
        walk(c);
      });
    walk(this);
    return out;
  }
}

const DEFAULT_FONTS = ['Regular', 'Medium', 'Semi Bold', 'Bold'].map((style) => ({
  fontName: { family: 'Inter', style },
}));

export function mockFigma(
  opts: {
    devStatus?: boolean;
    annotations?: boolean;
    fonts?: Array<{ family: string; style: string }>;
    measure?: Measure;
  } = {},
) {
  measure = opts.measure ?? null;
  const fonts = (opts.fonts ?? DEFAULT_FONTS.map((f) => f.fontName)).map((f) => `${f.family}|${f.style}`);
  const collections: Array<Record<string, unknown>> = [];
  const variables = new Map<string, Record<string, unknown>>();
  const textStyles: Array<Record<string, unknown>> = [];
  const effectStyles: Array<Record<string, unknown>> = [];
  let seq = 1;
  const root = new N('DOCUMENT');
  const categories: Array<{ id: string; label: string; color: string }> = [];
  const all = () => [root, ...root.findAll()];
  const figma = {
    root,
    thumbnail: null as string | null,
    createPage: () => {
      const p = new N('PAGE');
      root.appendChild(p);
      return p;
    },
    createSection: () => {
      const s = new N('SECTION');
      if (!opts.devStatus)
        Object.defineProperty(s, 'devStatus', {
          configurable: true,
          get: () => null,
          set: () => {
            throw new Error('set node.devStatus is not yet supported');
          },
        });
      return s;
    },
    createFrame: () => new N('FRAME', 100, 100),
    createComponent: () => {
      const c = new N('COMPONENT', 100, 100);
      root.children[0]?.appendChild(c); // Figma puts it on the current page
      return c;
    },
    group: (nodes: N[], parent: N) => {
      const g = new N('GROUP');
      parent.appendChild(g);
      for (const n of nodes) g.appendChild(n);
      return g;
    },
    createLine: () => new N('LINE'),
    createRectangle: () => new N('RECTANGLE'),
    createVector: () => new N('VECTOR'),
    createEllipse: () => new N('ELLIPSE'),
    createText: () => new N('TEXT', 100, 16),
    createImage: () => ({ hash: 'img' }),
    mixed: Symbol('mixed'),
    loadFontAsync: async (f: { family: string; style: string }) => {
      if (!fonts.includes(`${f.family}|${f.style}`))
        throw new Error(`The font "${f.family} ${f.style}" could not be loaded`);
    },
    listAvailableFontsAsync: async () =>
      fonts.map((k) => ({ fontName: { family: k.split('|')[0], style: k.split('|')[1] } })),
    createComponentFromNode: (n: N) => {
      const c = n.copyTree('COMPONENT');
      const at = n.parent ? n.parent.children.indexOf(n) : -1;
      const parent = n.parent;
      n.remove();
      if (parent) parent.insertChild(at, c);
      return c;
    },
    combineAsVariants: (nodes: N[], parent: N) => {
      const set = new N('COMPONENT_SET');
      parent.appendChild(set);
      for (const n of nodes) set.appendChild(n);
      return set;
    },
    createTextStyle: () => {
      const st = {
        id: `S:t${seq++}`,
        name: '',
        fontName: { family: 'Inter', style: 'Regular' },
        fontSize: 12,
        lineHeight: { unit: 'AUTO' } as { unit: string; value?: number },
        letterSpacing: { unit: 'PIXELS', value: 0 },
        remove() {
          textStyles.splice(textStyles.indexOf(st), 1);
          styles.delete(st.id);
        },
      };
      textStyles.push(st);
      styles.set(st.id, st);
      return st;
    },
    createEffectStyle: () => {
      const st = {
        id: `S:e${seq++}`,
        name: '',
        effects: [] as unknown[],
        remove() {
          effectStyles.splice(effectStyles.indexOf(st), 1);
          styles.delete(st.id);
        },
      };
      effectStyles.push(st);
      styles.set(st.id, st);
      return st;
    },
    getLocalTextStylesAsync: async () => textStyles,
    getLocalEffectStylesAsync: async () => effectStyles,
    getStyleByIdAsync: async (id: string) => styles.get(id) ?? null,
    variables: {
      createVariableCollection: (name: string) => {
        const col = {
          id: `VC:${seq++}`,
          name,
          modes: [{ modeId: `m${seq++}`, name: 'Mode 1' }],
          variableIds: [] as string[],
          renameMode(id: string, n: string) {
            col.modes.find((m) => m.modeId === id)!.name = n;
          },
          remove() {
            collections.splice(collections.indexOf(col), 1);
            for (const id of col.variableIds) variables.delete(id);
          },
        };
        collections.push(col);
        return col;
      },
      getLocalVariableCollectionsAsync: async () => collections,
      getVariableCollectionByIdAsync: async (id: string) => collections.find((c) => c.id === id) ?? null,
      getVariableByIdAsync: async (id: string) => variables.get(id) ?? null,
      createVariable: (name: string, col: { id: string; variableIds: string[] } | string, type: string) => {
        const c = (typeof col === 'string' ? collections.find((x) => x.id === col) : col) as {
          id: string;
          variableIds: string[];
        };
        const v: Record<string, unknown> = {
          id: `V:${seq++}`,
          name,
          resolvedType: type,
          variableCollectionId: c.id,
          valuesByMode: {} as Record<string, unknown>,
          scopes: ['ALL_SCOPES'],
          codeSyntax: {} as Record<string, string>,
          setValueForMode(mode: string, value: unknown) {
            (v.valuesByMode as Record<string, unknown>)[mode] = value;
          },
          setVariableCodeSyntax(platform: string, value: string) {
            (v.codeSyntax as Record<string, string>)[platform] = value;
          },
          remove() {
            variables.delete(v.id as string);
          },
        };
        variables.set(v.id as string, v);
        c.variableIds.push(v.id as string);
        return v;
      },
      createVariableAlias: (v: { id: string }) => ({ type: 'VARIABLE_ALIAS', id: v.id }),
      setBoundVariableForPaint: (
        paint: Record<string, unknown>,
        field: string,
        v: { id: string },
      ): Record<string, unknown> => ({
        ...paint,
        boundVariables: { [field]: { type: 'VARIABLE_ALIAS', id: v.id } },
      }),
    },
    getNodeByIdAsync: async (id: string) => all().find((n) => n.id === id) ?? null,
    setCurrentPageAsync: async () => {},
    // use_figma does not support it: real Figma throws, so the mock throws too.
    loadAllPagesAsync: async () => {
      throw new Error('not implemented: loadAllPagesAsync');
    },
    setFileThumbnailNodeAsync: async (n: N) => {
      figma.thumbnail = n.id;
    },
    annotations:
      opts.annotations === false
        ? undefined
        : {
            getAnnotationCategoriesAsync: async () => categories,
            addAnnotationCategoryAsync: async (c: { label: string; color: string }) => {
              const cat = { id: `cat${categories.length + 1}`, ...c };
              categories.push(cat);
              return cat;
            },
          },
    all,
  };
  return strict(figma, () => 'the figma global object');
}
export type MockFigma = ReturnType<typeof mockFigma>;

export const runScript = async (figma: MockFigma, file: string, data: unknown, token = '__DATA__') =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await vm.runInNewContext(`(async () => { ${renderScript(file, data, token)} })()`, {
    figma,
    Uint8Array,
  })) as any;

/** The two cover templates, found by the IDs the run is given. Loose on purpose, like installPieces. */
export function installCoverTemplates(
  figma: MockFigma,
  tpl: {
    web: {
      frame: string;
      name: string;
      meta: string;
      logo: string;
      stats: Array<[string, string]>;
      photo?: string;
    };
    mobile: {
      frame: string;
      name: string;
      meta: string;
      logo: string;
      stats: Array<[string, string]>;
      devices?: string[];
    };
  },
) {
  const byId = new Map<string, N>();
  const text = (id: string, name: string, w: number, h: number, parent: N) => {
    const t = figma.createText();
    t.name = name;
    t.fontName = { family: 'Inter', style: 'Regular' };
    t.characters = name;
    t.resize(w, h);
    parent.appendChild(t);
    t.setSharedPluginData('lmcap', 'tpl', id);
    byId.set(id, t);
  };
  for (const [kind, t] of Object.entries(tpl) as Array<[string, typeof tpl.web & typeof tpl.mobile]>) {
    const f = figma.createFrame();
    f.name = kind === 'web' ? 'cover for websiite' : 'cover for Mobile';
    f.resize(1920, 1080);
    f.setSharedPluginData('lmcap', 'tpl', t.frame);
    byId.set(t.frame, f);
    text(t.name, 'Project Name', 800, 113, f);
    text(t.meta, 'host', 760, 72, f);
    text(t.logo, 'Logo here', 800, 75, f);
    for (const [l, v] of t.stats) {
      const box = figma.createFrame();
      f.appendChild(box);
      text(l, 'label', 50, 20, box);
      text(v, 'value', 50, 40, box);
    }
    if (t.photo) {
      const laptop = figma.createFrame();
      const r = figma.createRectangle();
      r.name = 'image here';
      r.resize(1060, 651);
      laptop.appendChild(r);
      f.appendChild(laptop);
      r.setSharedPluginData('lmcap', 'tpl', t.photo);
      byId.set(t.photo, r);
    }
    for (const id of t.devices ?? []) {
      const d = figma.createFrame();
      d.name = 'Device 13PM';
      const s = figma.createFrame();
      s.name = 'Screenshot';
      s.resize(266, 575);
      d.appendChild(s);
      f.appendChild(d);
      d.setSharedPluginData('lmcap', 'tpl', id);
      byId.set(id, d);
    }
  }
  const was = figma.getNodeByIdAsync;
  figma.getNodeByIdAsync = async (id: string) => byId.get(id) ?? was(id);
}
