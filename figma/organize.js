// lmcap organizer for use_figma. `lmcap figma-script` injects JSON data.
// setup:   find or create the run page and one Section per route; returns their IDs.
// arrange: tag captured frames, name them, lay them out (rows = states, columns = sizes), fit Sections, stack Sections.
const DATA = __DATA__;
const TAG = 'lmcap';
const PAD = 120;

async function runPage() {
  let page = figma.root.children.find((p) => p.getSharedPluginData(TAG, 'run') === DATA.runId);
  if (!page) {
    page = figma.createPage();
    page.name = DATA.pageName;
    page.setSharedPluginData(TAG, 'run', DATA.runId);
  }
  await page.loadAsync();
  if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
  return page;
}

const sectionByKey = (page, key) =>
  page.children.find((n) => n.type === 'SECTION' && n.getSharedPluginData(TAG, 'key') === key);

async function setup() {
  const page = await runPage();
  const sections = {};
  let y = Math.max(0, ...page.children.map((n) => n.y + n.height + DATA.gap));
  for (const s of DATA.sections) {
    // A Section moved into an area by `organize` is found by its stored id, never recreated.
    let node = (DATA.known && DATA.known[s.key] && (await figma.getNodeByIdAsync(DATA.known[s.key]))) || null;
    if (node && node.type !== 'SECTION') node = null;
    if (!node) node = sectionByKey(page, s.key);
    if (!node) {
      node = figma.createSection();
      page.appendChild(node);
      node.setSharedPluginData(TAG, 'key', s.key);
      node.x = 0;
      node.y = y;
      node.resizeWithoutConstraints(DATA.emptyWidth, DATA.emptyHeight);
      y += DATA.emptyHeight + DATA.gap;
    }
    node.name = s.name;
    sections[s.key] = node.id;
  }
  return { pageId: page.id, sections };
}

async function arrange() {
  const page = await runPage();
  const report = { arranged: 0, byWidth: 0, missing: [], orphans: [], replaced: [] };
  const pools = new Map();
  const untaggedIn = (container) => {
    if (!pools.has(container.id)) {
      pools.set(
        container.id,
        container.children.filter((c) => c.type === 'FRAME' && !c.getSharedPluginData(TAG, 'job')),
      );
    }
    return pools.get(container.id);
  };
  const groups = new Map();
  for (const f of DATA.frames) {
    const section = await figma.getNodeByIdAsync(f.sectionId);
    if (!section) {
      report.missing.push(f.jobId);
      continue;
    }
    let node = f.nodeId ? await figma.getNodeByIdAsync(f.nodeId) : null;
    if (!node) node = section.children.find((c) => c.getSharedPluginData(TAG, 'job') === f.jobId) || null;
    if (!node) {
      for (const container of [section, page]) {
        const pool = untaggedIn(container);
        const i = pool.findIndex((c) => Math.abs(c.width - f.width) <= 2);
        if (i >= 0) {
          node = pool.splice(i, 1)[0];
          report.byWidth++;
          break;
        }
      }
    }
    if (!node) {
      report.missing.push(f.jobId);
      continue;
    }
    if (node.parent !== section) section.appendChild(node);
    node.name = f.name;
    // A web page clips what overflows its viewport. Without this, decorative layers sticking out of the frame
    // widen every export and preview and shift the page inside it.
    if ('clipsContent' in node) node.clipsContent = true;
    node.setSharedPluginData(TAG, 'job', f.jobId);
    node.setSharedPluginData(TAG, 'run', DATA.runId);
    for (const other of section.children) {
      if (other !== node && other.getSharedPluginData(TAG, 'job') === f.jobId) {
        other.setSharedPluginData(TAG, 'job', '');
        other.name = `[replaced] ${other.name}`;
        report.replaced.push(other.id);
        if (!groups.has(section.id)) groups.set(section.id, { section, items: [] });
        (groups.get(section.id).stale ||= []).push(other);
      }
    }
    if (!groups.has(section.id)) groups.set(section.id, { section, items: [] });
    groups.get(section.id).items.push({ node, f });
  }
  for (const group of groups.values()) {
    const { section, items } = group;
    const colW = [];
    const rowH = [];
    for (const { node, f } of items) {
      colW[f.col] = Math.max(colW[f.col] || 0, node.width);
      rowH[f.row] = Math.max(rowH[f.row] || 0, node.height);
    }
    const colX = [];
    let x = PAD + (DATA.leftInset || 0); // room for the spec card
    for (let c = 0; c < colW.length; c++) {
      colX[c] = x;
      if (colW[c]) x += colW[c] + DATA.gap;
    }
    const rowY = [];
    let y = PAD;
    for (let r = 0; r < rowH.length; r++) {
      rowY[r] = y;
      if (rowH[r]) y += rowH[r] + DATA.gap;
    }
    for (const { node, f } of items) {
      node.x = colX[f.col];
      node.y = rowY[f.row];
      report.arranged++;
    }
    let sx = PAD;
    const staleY = Math.max(PAD, ...items.map(({ node }) => node.y + node.height)) + DATA.gap;
    for (const s of group.stale || []) {
      s.x = sx;
      s.y = staleY;
      sx += s.width + DATA.gap;
    }
    const placed = [...items.map((i) => i.node), ...(group.stale || [])];
    const w = Math.max(...placed.map((n) => n.x + n.width)) + PAD;
    const h = Math.max(...placed.map((n) => n.y + n.height)) + PAD;
    section.resizeWithoutConstraints(Math.max(w, DATA.emptyWidth), Math.max(h, DATA.emptyHeight));
  }
  let y = 0;
  for (const key of DATA.sectionOrder) {
    const s = sectionByKey(page, key);
    if (!s) continue;
    s.x = 0;
    s.y = y;
    y += s.height + DATA.gap;
  }
  for (const pool of pools.values()) for (const n of pool) report.orphans.push(n.id);
  return report;
}

return DATA.mode === 'setup' ? await setup() : await arrange();
