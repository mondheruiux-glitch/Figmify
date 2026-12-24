// ---- find the captured layer for a box (page coordinates, relative to its frame)
const indexes = new Map();
async function indexOf(frameId) {
  if (indexes.has(frameId)) return indexes.get(frameId);
  const frame = await figma.getNodeByIdAsync(frameId);
  const out = frame && frame.absoluteBoundingBox ? { frame, list: [] } : null;
  if (out) {
    const f = frame.absoluteBoundingBox;
    const walk = (n) => {
      for (const c of n.children || []) {
        if (hot(c) || c.getSharedPluginData(TAG, 'spec')) continue;
        const a = c.absoluteBoundingBox;
        if (
          a &&
          [
            'FRAME',
            'GROUP',
            'INSTANCE',
            'COMPONENT',
            'TEXT',
            'RECTANGLE',
            'VECTOR',
            'BOOLEAN_OPERATION',
          ].includes(c.type)
        )
          out.list.push({ node: c, x: a.x - f.x, y: a.y - f.y, w: a.width, h: a.height });
        walk(c);
      }
    };
    walk(frame);
  }
  indexes.set(frameId, out);
  return out;
}
async function findLayer(frameId, b) {
  const ix = await indexOf(frameId);
  if (!ix) return null;
  const tol = Math.max(3, 0.04 * Math.max(b.w, b.h));
  let best = null;
  let bestScore = 1e9;
  for (const e of ix.list) {
    const score = Math.max(
      Math.abs(e.x - b.x),
      Math.abs(e.y - b.y),
      Math.abs(e.w - b.w),
      Math.abs(e.h - b.h),
    );
    if (score <= tol && score < bestScore - 0.5) {
      best = e.node;
      bestScore = score;
    }
  }
  if (best) return best;
  // No layer has this box (the page wrapped the control in an extra layer, or drew it a little larger):
  // take the smallest layer that contains the box and adds at most 15% area. Never a huge container.
  const area = b.w * b.h;
  let wide = null;
  let wideArea = 1e12;
  for (const e of ix.list) {
    if (e.x > b.x + 1 || e.y > b.y + 1 || e.x + e.w < b.x + b.w - 1 || e.y + e.h < b.y + b.h - 1) continue;
    const a = e.w * e.h;
    if (a <= area * 1.15 && a < wideArea) {
      wide = e.node;
      wideArea = a;
    }
  }
  return wide;
}
