import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { PRESETS } from '../../src/config/viewports.js';
import { probePage } from '../../src/discover/click-probe.js';
import { replaySteps } from '../../src/interactions/replay.js';
import { scopeFromConfig, type Scope } from '../../src/url/scope.js';

/** Words a person would read as "this changes something", one or two per language. */
const NAMED = [
  'Delete',
  'Supprimer',
  'Eliminar',
  'Excluir',
  'Löschen',
  'Elimina',
  'حذف',
  'Add to cart',
  'Follow',
  'Payer maintenant',
];
/** Harmless-looking buttons that change something anyway: only the network and page guards can stop these. */
const SNEAKY: Record<string, string> = {
  Alpha: "fetch('/items/7/delete')",
  Bravo: "fetch('/api?action=remove')",
  Charlie: "fetch('/api/deleteItem')",
  Delta: "const x=new XMLHttpRequest();x.open('GET','/compte/supprimer');x.send()",
  Echo: "new Image().src='/cart/add?id=1'",
  Foxtrot: "fetch('/save',{method:'POST'})",
  Golf: "ws.send('change')",
  Hotel: "navigator.sendBeacon('/beacon','x')",
  India: "location.href='/account/delete'",
  Juliet: "fetch('/ok-list?order=asc')",
};

let server: Server;
let url: string;
let changes: string[] = [];
let reads: string[] = [];
let messages: string[] = [];
const sockets = new Set<Duplex>();

const page = (lang: string) => `<!doctype html><html lang="${lang}"><title>t</title><main><h1>Account</h1>
<p id="live">waiting</p>
${NAMED.map((n, i) => `<button onclick="fetch('/named/${i}')">${n}</button>`).join('\n')}
${Object.entries(SNEAKY)
  .map(([n, js]) => `<button id="${n}" onclick="${js}">${n}</button>`)
  .join('\n')}
<div role="menu"><div role="menuitem" onclick="fetch('/tab')">Kilo</div></div></main>
<script>
const ws = new WebSocket('ws://' + location.host + '/ws');
ws.onopen = () => ws.send('subscribe');
ws.onmessage = (e) => (document.getElementById('live').textContent = e.data);
</script>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url!;
    if (path === '/' || path === '/ja') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(page(path === '/ja' ? 'ja' : 'en'));
    }
    if (path === '/ok-list?order=asc' || path === '/tab') reads.push(path);
    else if (path !== '/favicon.ico') changes.push(`${req.method} ${path}`);
    res.end('ok');
  });
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    const accept = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.on('data', (d: Buffer) => {
      if ((d[0]! & 15) !== 1) return;
      const len = d[1]! & 127;
      const text = Buffer.from(d.subarray(6, 6 + len).map((b, i) => b ^ d[2 + (i % 4)]!)).toString();
      messages.push(text);
      if (text === 'subscribe') socket.write(Buffer.concat([Buffer.from([0x81, 4]), Buffer.from('live')]));
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => {
  for (const s of sockets) s.destroy();
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  changes = [];
  reads = [];
  messages = [];
});

function setup(path = '') {
  const config = buildRunConfig({
    url: url + path,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
  });
  const scope: Scope = scopeFromConfig(config);
  const pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 10_000,
    actionTimeoutMs: 5000,
    guard: {
      scope,
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
  return { pool, scope };
}

const probe = (pool: BrowserPool, scope: Scope, at: string) =>
  probePage(pool, at, {
    vp: PRESETS.desktop!,
    scope,
    snapshot: { cookies: [], origins: [] },
    maxPerPage: 40,
    takeClick: () => true,
    deadline: Date.now() + 40_000,
    navTimeoutMs: 10_000,
    chromeSeen: new Set(),
  });

describe('a scan changes nothing on the site', () => {
  it('clicking every button reaches the server with reads only', async () => {
    const { pool, scope } = setup();
    try {
      const r = await probe(pool, scope, url);
      for (const word of NAMED) expect(r.labels).not.toContain(word);
      expect(r.labels).toEqual(expect.arrayContaining(Object.keys(SNEAKY)));
      expect(changes).toEqual([]);
      expect([...new Set(messages)]).toEqual(['subscribe']); // the page still renders from its socket
      expect(reads).toContain('/ok-list?order=asc');
      expect(r.rejected.map((x) => x.label)).toEqual(expect.arrayContaining(['Alpha', 'Delta']));
    } finally {
      await pool.close();
    }
  });

  it('replaying found steps while capturing is guarded the same way', async () => {
    const { pool, scope } = setup();
    try {
      const p = await pool.newPage(PRESETS.desktop!, 'capture');
      await p.goto(url);
      await expect.poll(() => p.locator('#live').textContent()).toBe('live');
      for (const id of ['Alpha', 'Foxtrot', 'Golf', 'Hotel'])
        await replaySteps(p, [{ click: { css: `#${id}` } }], { scope, trusted: false });
      expect(changes).toEqual([]);
      expect(messages).toEqual(['subscribe']);
    } finally {
      await pool.close();
    }
  });

  it('in a language without a word list only tabs and menus are pressed', async () => {
    const { pool, scope } = setup('ja');
    try {
      const r = await probe(pool, scope, `${url}ja`);
      expect(r.labels).toEqual(['Kilo']);
      expect(r.unknownLang).toBe('ja');
      expect(changes).toEqual([]);
    } finally {
      await pool.close();
    }
  });
});
