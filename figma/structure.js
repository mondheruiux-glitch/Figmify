// lmcap organize · structure: probe Plugin API capabilities, create and order pages,
// move route Sections into areas, move replaced frames to Archive. `lmcap figma-script organize` injects JSON data.
const DATA = __DATA__;
const TAG = 'lmcap';
const tagged = (n, k, v) => n.getSharedPluginData(TAG, k) === v;

async function probe() {
  const caps = {
    annotations: false,
    categories: false,
    reactions: false,
    devStatus: false,
    export: false,
    thumbnail: false,
  };
  const page = await figma.getNodeByIdAsync(DATA.runPageId);
  await page.loadAsync();
  const a = figma.createFrame();
  const b = figma.createFrame();
  const s = figma.createSection();
  a.name = 'lmcap probe a';
  b.name = 'lmcap probe b';
  s.name = 'lmcap probe s';
  page.appendChild(a);
  page.appendChild(b);
  page.appendChild(s);
  try {
    try {
      a.annotations = [{ labelMarkdown: 'probe' }];
      caps.annotations = true;
    } catch (e) {}
    caps.categories = !!(figma.annotations && figma.annotations.addAnnotationCategoryAsync);
    try {
      await a.setReactionsAsync([
        {
          trigger: { type: 'ON_CLICK' },
          actions: [
            {
              type: 'NODE',
              destinationId: b.id,
              navigation: 'NAVIGATE',
              transition: null,
              preserveScrollPosition: false,
            },
          ],
        },
      ]);
      caps.reactions = true;
    } catch (e) {}
    try {
      s.devStatus = { type: 'READY_FOR_DEV' };
      caps.devStatus = !!s.devStatus && s.devStatus.type === 'READY_FOR_DEV';
    } catch (e) {}
    caps.export = typeof a.exportAsync === 'function' && typeof figma.createImage === 'function';
    caps.thumbnail = typeof figma.setFileThumbnailNodeAsync === 'function';
  } finally {
    a.remove();
    b.remove();
    s.remove();
  }
  return caps;
}

async function categories(enabled) {
  const out = {};
  if (!enabled) return out;
  const existing = await figma.annotations.getAnnotationCategoriesAsync();
  for (const c of DATA.categories) {
    const found = existing.find((e) => e.label === c.label);
    out[c.label] = (found || (await figma.annotations.addAnnotationCategoryAsync(c))).id;
  }
  return out;
}

async function pages() {
  const runPage = await figma.getNodeByIdAsync(DATA.runPageId);
  const reuse = DATA.layout === 'single' ? 'screens' : 'inbox';
  const ids = {};
  const ordered = [];
  for (const def of DATA.pages) {
    const tag = `${DATA.runId}:${def.key}`;
    let p = figma.root.children.find((x) => tagged(x, 'page', tag));
    if (!p && def.key === reuse && !runPage.getSharedPluginData(TAG, 'page')) p = runPage;
    if (!p) p = figma.createPage();
    p.name = def.name;
    p.setSharedPluginData(TAG, 'page', tag);
    ids[def.key] = p.id;
    ordered.push(p);
  }
  ordered.forEach((p, i) => figma.root.insertChild(i, p));
  return ids;
}

async function areas(pageIds) {
  const containers = {};
  let moved = 0;
  const nextY = {};
  for (const area of DATA.areas) {
    const page = await figma.getNodeByIdAsync(pageIds[area.page]);
    await page.loadAsync();
    let container = page;
    if (DATA.layout === 'single') {
      const tag = `${DATA.runId}:${area.key}`;
      container = page.children.find((c) => c.type === 'SECTION' && tagged(c, 'area', tag));
      if (!container) {
        container = figma.createSection();
        page.appendChild(container);
        container.setSharedPluginData(TAG, 'area', tag);
      }
      container.name = area.name;
    }
    containers[area.key] = container.id;
    const inset = DATA.layout === 'single' ? DATA.pad : 0;
    let y = inset;
    let w = 0;
    for (const r of area.routes) {
      const s = await figma.getNodeByIdAsync(r.sectionId);
      if (!s) continue;
      if (s.parent !== container) {
        container.appendChild(s);
        moved++;
      }
      s.name = r.name;
      s.setSharedPluginData(TAG, 'code', r.code);
      s.x = inset;
      s.y = y;
      y += s.height + DATA.gap;
      w = Math.max(w, s.width);
    }
    if (DATA.layout === 'single') {
      container.x = 0;
      container.y = nextY[area.page] || 0;
      container.resizeWithoutConstraints(Math.max(w + inset * 2, 800), Math.max(y - DATA.gap + inset, 400));
      nextY[area.page] = container.y + container.height + DATA.gap * 2;
    }
  }
  return { containers, moved };
}

async function archive(pageIds) {
  const archivePage = await figma.getNodeByIdAsync(pageIds.archive);
  await archivePage.loadAsync();
  let archived = 0;
  let y = archivePage.children.length
    ? Math.max(...archivePage.children.map((n) => n.y + n.height + DATA.gap))
    : 0;
  for (const area of DATA.areas)
    for (const r of area.routes) {
      const s = await figma.getNodeByIdAsync(r.sectionId);
      if (!s) continue;
      const stale = s.children.filter((c) => c.name.startsWith('[replaced]'));
      let x = 0;
      for (const f of stale) {
        archivePage.appendChild(f);
        f.name = f.name.replace('[replaced] ', `[replaced] ${r.code} `);
        f.setSharedPluginData(TAG, 'archived', DATA.runId);
        f.x = x;
        f.y = y;
        x += f.width + DATA.gap;
        archived++;
      }
      if (stale.length) y += Math.max(...stale.map((f) => f.height)) + DATA.gap;
    }
  return archived;
}

const caps = await probe();
const pageIds = await pages();
const cats = await categories(caps.categories && caps.annotations);
const { containers, moved } = await areas(pageIds);
const archived = await archive(pageIds);
return { pages: pageIds, containers, moved, archived, caps, categories: cats };
