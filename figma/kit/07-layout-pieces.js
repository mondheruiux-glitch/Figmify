// ---- layout: category header, block title per set, board (labels, bands, cells) like the iOS UI kit
// Template pieces. Found by tag on the "for claude" page lmcap installed (lmcap/tpl = the id the template files use).
// In the file the template came from (no tags yet) a piece is found by that id, but only if it sits on the "for claude" page.
let __tpl;
async function tplNode(id) {
  if (!__tpl) {
    const page = figma.root.children.find((p) => p.getSharedPluginData('lmcap', 'tplpage'));
    __tpl = { page, map: new Map() };
    if (page) {
      await page.loadAsync();
      for (const n of page.findAll((x) => x.getSharedPluginData('lmcap', 'tpl')))
        __tpl.map.set(n.getSharedPluginData('lmcap', 'tpl'), n);
    }
  }
  if (__tpl.page) return __tpl.map.get(id) || null;
  const n = await figma.getNodeByIdAsync(id);
  if (n && n.getSharedPluginData('lmcap', 'tpl') === id) return n;
  let p = n;
  while (p && p.type !== 'PAGE') p = p.parent;
  return p && p.name === 'for claude' ? n : null;
}
const P = DATA.pieces;
const pieceNodes = {};
// Pieces are copied from the template page when this file has it. In any other file they are drawn plain: the same
// layer names and text layers, so the layout code below does not care which it got.
const FALLBACK = {
  'category header': { w: 1030, texts: { Title: 28, Count: 14, Description: 14 } },
  'group divider': { w: 1030, texts: { Title: 14 } },
  'component block title': { w: 1030, texts: { Title: 20, Description: 14 } },
  'row label': { w: 150, texts: { Label: 12 } },
  'column label': { w: 100, texts: { Label: 12 } },
  'surface light': { w: 100, h: 100, fill: 1 },
  'surface dark': { w: 100, h: 100, fill: 0.1 },
};
const plainPiece = async (name) => {
  const spec = FALLBACK[name];
  if (!spec) throw new Error(`LMC-TPL-001 missing piece: ${name}`);
  const f = figma.createFrame();
  f.name = name;
  f.fills =
    spec.fill === undefined ? [] : [{ type: 'SOLID', color: { r: spec.fill, g: spec.fill, b: spec.fill } }];
  if (spec.texts) {
    f.layoutMode = 'VERTICAL';
    f.itemSpacing = 4;
    f.primaryAxisSizingMode = 'AUTO';
    f.counterAxisSizingMode = 'FIXED';
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
    for (const [layer, size] of Object.entries(spec.texts)) {
      const t = figma.createText();
      t.name = layer;
      t.fontName = { family: 'Inter', style: 'Regular' };
      t.fontSize = size;
      t.characters = layer;
      f.appendChild(t);
    }
  }
  f.resize(spec.w, spec.h || 40);
  return f;
};
const plainMade = [];
for (const name of Object.keys(FALLBACK)) {
  const id = P[name];
  pieceNodes[name] = id ? await tplNode(id) : null;
  if (!pieceNodes[name]) {
    pieceNodes[name] = await plainPiece(name);
    plainMade.push(pieceNodes[name]);
  }
}
