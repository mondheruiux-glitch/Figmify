// lmcap file probe: can this file be edited, and does it already hold lmcap pages for this site?
// `lmcap figma-script probe-file` injects { host, nonce }. It reads the page names and makes one change that it
// undoes at once (a marker in the file's shared plugin data), then reports whether the change really happened.
// A view-only file either throws on the write or silently ignores it; both give canEdit: false.
const DATA = __DATA__;
const pages = figma.root.children.map((p) => p.name);
const hostPages = pages.filter((n) => n.startsWith('LMCAP') && n.includes(DATA.host)).length;
let canEdit = false;
let why = null;
try {
  const before = figma.root.getSharedPluginData('lmcap', 'probe');
  figma.root.setSharedPluginData('lmcap', 'probe', DATA.nonce);
  canEdit = figma.root.getSharedPluginData('lmcap', 'probe') === DATA.nonce;
  figma.root.setSharedPluginData('lmcap', 'probe', before || '');
  if (!canEdit) why = 'the change was ignored';
} catch (e) {
  why = String((e && e.message) || e).slice(0, 120);
}
return { pages: pages.length, hostPages, canEdit, why };
