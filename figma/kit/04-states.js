// ---- state variants: the Default layer plus what the site's CSS changes in that state
async function applyDelta(comp, d) {
  if ('bg' in d) {
    const fills = Array.isArray(comp.fills) ? [...comp.fills] : [];
    const i = firstSolid(fills);
    if (d.bg === null) comp.fills = fills.filter((p, k) => k !== i && p.type !== 'SOLID');
    else if (i >= 0) {
      fills[i] = await paintFor(d.bg, 'fill');
      comp.fills = fills;
    } else comp.fills = [await paintFor(d.bg, 'fill'), ...fills];
  }
  if ('fg' in d) {
    const texts = comp.findAll((x) => x.type === 'TEXT');
    const i0 = texts.length ? firstSolid(texts[0].fills) : -1;
    const was = i0 >= 0 ? hex(texts[0].fills[i0].color) : null;
    for (const n of comp.findAll((x) => ['TEXT', 'VECTOR', 'BOOLEAN_OPERATION'].includes(x.type))) {
      for (const key of n.type === 'TEXT' ? ['fills'] : ['fills', 'strokes']) {
        const ps = Array.isArray(n[key]) ? [...n[key]] : [];
        let changed = false;
        for (let i = 0; i < ps.length; i++)
          if (
            ps[i].type === 'SOLID' &&
            ps[i].visible !== false &&
            (was === null || hex(ps[i].color) === was)
          ) {
            ps[i] = await paintFor(d.fg, n.type === 'TEXT' ? 'text' : 'icon');
            changed = true;
          }
        if (changed) n[key] = ps;
      }
    }
  }
  if ('border' in d || 'borderW' in d) {
    if (d.border) {
      comp.strokes = [await paintFor(d.border, 'stroke')];
      comp.strokeWeight = d.borderW || comp.strokeWeight || 1;
    } else if ('border' in d) comp.strokes = [];
  }
  if (typeof d.outline === 'string') {
    const [h, w] = d.outline.split(' ');
    const c = rgb(h);
    comp.effects = [
      ...(comp.effects || []),
      {
        type: 'DROP_SHADOW',
        color: { r: c.r, g: c.g, b: c.b, a: 1 },
        offset: { x: 0, y: 0 },
        radius: 0,
        spread: Number(w) || 2,
        visible: true,
        blendMode: 'NORMAL',
      },
    ];
  }
  if ('opacity' in d) comp.opacity = d.opacity;
  if ('underline' in d) {
    try {
      for (const t of comp.findAll((x) => x.type === 'TEXT')) {
        if (t.fontName === figma.mixed) continue;
        await figma.loadFontAsync(t.fontName);
        t.setRangeTextDecoration(0, t.characters.length, d.underline ? 'UNDERLINE' : 'NONE');
      }
    } catch (e) {}
  }
}
