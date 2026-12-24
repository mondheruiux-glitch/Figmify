// A small hand-written router, like the ones real single-page sites ship.
// Everything the Phase 3 tests plant is here; see the table in plan 12, task 3.1.
const routes = [
  { path: '/spa', render: home },
  { path: '/spa/pricing', render: pricing },
  { path: '/spa/onboarding', render: onboarding },
  { path: '/spa/settings', render: settings },
  { path: '/spa/help', render: help },
  { path: '/spa/team/:id', render: team },
  { path: '/spa/account/delete', render: removeAccount },
];
// Old addresses nobody removed from the bundle. The router does not know them, so they show "not found".
const legacy = [{ to: '/spa/ghost' }, { to: '/spa/old' }];

let homeView = 'list';
const view = document.getElementById('view');

function go(path) {
  history.pushState({}, '', path);
  render();
}
window.go = go;
window.setView = (v) => {
  homeView = v;
  render();
};

function match(path) {
  const clean = path.replace(/\/$/, '') || '/spa';
  return routes.find((r) => {
    const a = r.path.split('/');
    const b = clean.split('/');
    return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
  });
}

function panel() {
  if (homeView === 'grid')
    return `<section class="grid" id="panel"><div>Tile alpha harbor lantern</div><div>Tile bravo meadow copper</div><div>Tile charlie summit velvet</div><div>Tile delta orchard marble</div><div>Tile echo canyon pewter</div><div>Tile foxtrot glacier amber</div></section>`;
  if (homeView === 'saved')
    return `<section id="panel"><h2>Saved items</h2><p>Nothing is bookmarked yet. Bookmark a document to keep it within reach of every teammate, even offline on a train.</p></section>`;
  return `<section id="panel"><h2>Recent documents</h2><ul><li>Quarterly planning notes</li><li>Roadmap draft v2</li><li>Customer interview summary</li></ul></section>`;
}

function home() {
  return `
    <h1>Acme workspace</h1>
    <p>Plan work, share notes, and keep every team aligned.</p>
    <div class="toolbar">
      <button type="button" onclick="setView('grid')">Grid</button>
      <ul class="tabs"><li onclick="setView('saved')">Saved</li></ul>
    </div>
    ${panel()}
    <p><button type="button" onclick="go('/spa/pricing')">See plans</button></p>
    <div class="cta" style="cursor: pointer" id="cta">Start onboarding</div>
    <p><span role="link" tabindex="0" id="help-link">Help center</span></p>
    <p>
      <button type="button" id="switch-user">Switch user</button>
      <button type="button" id="logout">Log out</button>
      <button type="button" id="send">Send message</button>
      <button type="button" id="ping">Ping server</button>
      <button type="button" id="del" onclick="go('/spa/account/delete')">Delete account</button>
    </p>`;
}
function pricing() {
  return `<h1>Plans and pricing</h1><p>Free, Team and Business plans, billed monthly or yearly.</p><p>Every plan includes unlimited documents.</p>`;
}
function onboarding() {
  return `<h1>Welcome aboard</h1><p>Three quick steps set up your workspace: name it, invite people, pick a template.</p>`;
}
function settings() {
  return `<h1>Settings</h1><p>Notification schedule, default language and time zone live here.</p>`;
}
function help() {
  return `<h1>Help center</h1><p>Search the guides, read the changelog, or reach the support desk.</p>`;
}
function team() {
  return `<h1>Team member</h1><p>Profile of one teammate.</p>`;
}
function removeAccount() {
  return `<h1>Delete account</h1><p>This cannot be undone.</p>`;
}
function notFound() {
  return `<h1>Page not found</h1><p>The page you asked for does not exist.</p>`;
}

function render() {
  const r = match(location.pathname);
  view.innerHTML = r ? r.render() : notFound();
  document.title = r ? 'Acme workspace' : 'Page not found';
  wire();
}

function wire() {
  document.getElementById('cta')?.addEventListener('click', () => go('/spa/onboarding'));
  document.getElementById('help-link')?.addEventListener('click', () => location.assign('/spa/help'));
  // Clears only what the page keeps in the browser: no request at all.
  document.getElementById('switch-user')?.addEventListener('click', () => {
    localStorage.clear();
    sessionStorage.clear();
  });
  document.getElementById('logout')?.addEventListener('click', () => localStorage.clear());
  document
    .getElementById('send')
    ?.addEventListener('click', () =>
      fetch('/api/mutate', { method: 'POST', body: '{"msg":"hi"}' }).catch(() => {}),
    );
  document
    .getElementById('ping')
    ?.addEventListener('click', () =>
      fetch('/api/mutate', { method: 'POST', body: '{"ping":1}' }).catch(() => {}),
    );
}
document.getElementById('nav-home').addEventListener('click', () => go('/spa'));
window.addEventListener('popstate', render);
void legacy;
render();
