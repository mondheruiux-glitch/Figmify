// ---- build
const missing = [];
const sources = [];
let variantsMade = 0;
let statesMade = 0;
const results = [];
const stateRank = (k) => {
  const i = STATE_ORDER.indexOf(k);
  return i < 0 ? 99 : i;
};
for (const set of DATA.kit.sets) {
  const section = sectionFor(catOf(set));
  const fresh = [];
  const ordered = [...set.variants].sort((a, b) => {
    const ka = Object.entries(a.props)
      .filter(([k]) => k !== 'State')
      .map(([, v]) => v)
      .join(' ');
    const kb = Object.entries(b.props)
      .filter(([k]) => k !== 'State')
      .map(([, v]) => v)
      .join(' ');
    return ka < kb ? -1 : ka > kb ? 1 : stateRank(a.props.State) - stateRank(b.props.State);
  });
  for (const v of ordered) {
    const key = set.key + '|' + v.key;
    if (haveComp.has(key)) continue;
    const src = await findLayer(v.src.frameId, v.src.box);
    if (!src) {
      if (missing.length < 20) missing.push(`${set.key}: ${v.key}`.slice(0, 80));
      continue;
    }
    const copy = src.clone();
    for (const h of copy.findAll ? copy.findAll((x) => hot(x)) : []) h.remove();
    section.appendChild(copy);
    const comp = figma.createComponentFromNode(copy);
    comp.name = v.key;
    comp.setSharedPluginData(TAG, 'kitVariant', key);
    src.setSharedPluginData(TAG, 'kit', set.key);
    if (v.delta) {
      await applyDelta(comp, v.delta);
      statesMade++;
    }
    shape(comp, set, v.props);
    haveComp.set(key, comp);
    fresh.push(comp);
    variantsMade++;
    sources.push(src.id);
  }
  let cs = haveSet.get(set.key) || null;
  if (!cs && fresh.length) {
    cs = figma.combineAsVariants(fresh, section);
    cs.setSharedPluginData(TAG, 'kitSet', set.key);
    haveSet.set(set.key, cs);
  } else if (cs) for (const c of fresh) cs.appendChild(c);
  if (!cs) continue;
  cs.name = set.name;
  cs.description = set.description;
  results.push({ set, cs });
}

// ---- Label property: one editable text per set, when every variant has a main text
let labels = 0;
for (const { set, cs } of results) {
  const comps = cs.children.filter((c) => c.type === 'COMPONENT');
  const mains = comps.map((c) => {
    const ts = c.findAll((x) => x.type === 'TEXT');
    let best = null;
    for (const t of ts)
      if (
        !best ||
        (typeof t.fontSize === 'number' ? t.fontSize : 0) >
          (typeof best.fontSize === 'number' ? best.fontSize : 0)
      )
        best = t;
    return best;
  });
  if (!comps.length || mains.some((t) => !t)) continue;
  try {
    for (const t of mains) {
      if (t.fontName === figma.mixed) throw new Error('mixed font');
      await figma.loadFontAsync(t.fontName);
    }
    const defs = cs.componentPropertyDefinitions || {};
    let key = Object.keys(defs).find((k) => k.startsWith('Label#'));
    if (!key) key = cs.addComponentProperty('Label', 'TEXT', mains[0].characters);
    for (const t of mains)
      t.componentPropertyReferences = { ...(t.componentPropertyReferences || {}), characters: key };
    labels++;
  } catch (e) {}
}

// ---- Leading Icon / Trailing Icon: a switch for every set whose variants have that icon layer
let booleans = 0;
for (const { cs } of results) {
  const comps = cs.children.filter((c) => c.type === 'COMPONENT');
  for (const nm of ['Leading Icon', 'Trailing Icon']) {
    const found = comps.map((c) => c.findOne((x) => x.name === nm));
    if (!found.some(Boolean)) continue;
    try {
      const defs = cs.componentPropertyDefinitions || {};
      let key = Object.keys(defs).find((k) => k.startsWith(nm + '#'));
      if (!key) key = cs.addComponentProperty(nm, 'BOOLEAN', true);
      for (const n of found)
        if (n) n.componentPropertyReferences = { ...(n.componentPropertyReferences || {}), visible: key };
      booleans++;
    } catch (e) {}
  }
}
// ---- a longer label must not be cut off: try three times the text on the first variant of each set, then put it back
let clipped = 0;
for (const { cs } of results) {
  const c = cs.children.find((x) => x.type === 'COMPONENT');
  const t = c && c.findOne((x) => x.type === 'TEXT' && x.name === 'Label');
  if (!t || t.fontName === figma.mixed) continue;
  try {
    await figma.loadFontAsync(t.fontName);
    const was = t.characters;
    t.characters = `${was} ${was} ${was}`;
    const ta = t.absoluteBoundingBox;
    const ca = c.absoluteBoundingBox;
    if (c.clipsContent && ta && ca && ta.x + ta.width > ca.x + ca.width + 1) clipped++;
    t.characters = was;
  } catch (e) {}
}
