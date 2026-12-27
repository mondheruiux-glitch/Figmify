import { createServer, type IncomingMessage, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  path: string;
  body: string;
}
export interface Fixture {
  base: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
  server: Server;
}

const ROOT = join(import.meta.dirname, 'site');
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.css': 'text/css',
  '.js': 'text/javascript',
};

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => resolve(b));
  });

export async function startFixtureServer(port = 0): Promise<Fixture> {
  const requests: RecordedRequest[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const body = req.method === 'GET' ? '' : await readBody(req);
    requests.push({ method: req.method ?? 'GET', path: url.pathname + url.search, body });
    const path = url.pathname;

    if (path === '/sitemap.xml') {
      const xml = (await readFile(join(ROOT, 'sitemap.xml'), 'utf8')).replaceAll(
        'http://__FIXTURE_ORIGIN__',
        `http://${req.headers.host}`,
      );
      res.writeHead(200, { 'content-type': TYPES['.xml'] }).end(xml);
      return;
    }
    if (path.startsWith('/img/')) {
      await new Promise((r) => setTimeout(r, 150));
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=3600' }).end(PNG_1PX);
      return;
    }
    if (path === '/api/chunk') {
      await new Promise((r) => setTimeout(r, 700));
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (path === '/font/slow.woff2') {
      await new Promise((r) => setTimeout(r, 4000));
      res.writeHead(200, { 'content-type': 'font/woff2' }).end(Buffer.alloc(16));
      return;
    }
    if (path === '/api/ping') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return;
    }
    if (path === '/api/items') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"items":[1,2,3]}');
      return;
    }
    if (path === '/api/graphql' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":{"products":[{"id":1}]}}');
      return;
    }
    if (path === '/api/mutate') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return;
    }
    if (/^\/blog\/post-\d+$/.test(path)) {
      const n = path.split('-')[1];
      res
        .writeHead(200, { 'content-type': TYPES['.html'] })
        .end(
          `<!doctype html><title>Post ${n} | Shop</title><header><nav><a href="/">Home</a><a href="/blog">Blog</a></nav></header><main><article><h1>Post ${n}</h1><p>Body ${n}</p></article></main><footer>©</footer>`,
        );
      return;
    }
    if (path === '/blog') {
      const links = Array.from(
        { length: 12 },
        (_, i) => `<li><a href="/blog/post-${i + 1}">Post ${i + 1}</a></li>`,
      ).join('');
      res
        .writeHead(200, { 'content-type': TYPES['.html'] })
        .end(`<!doctype html><title>Blog | Shop</title><main><ul>${links}</ul></main>`);
      return;
    }
    if (path.startsWith('/protected')) {
      if (!/session=ok/.test(req.headers.cookie ?? '')) {
        res.writeHead(302, { location: '/login' }).end();
        return;
      }
      res
        .writeHead(200, { 'content-type': TYPES['.html'] })
        .end('<!doctype html><title>Dashboard | Shop</title><main><h1>Dashboard</h1></main>');
      return;
    }
    if (path === '/login') {
      res
        .writeHead(200, { 'content-type': TYPES['.html'] })
        .end('<!doctype html><title>Login</title><form><input type="password" name="p"></form>');
      return;
    }
    if (path.startsWith('/shared-menu/')) {
      // One header menu on every page, and a button in the content with the same name everywhere.
      const n = path.split('/')[2];
      const toggle = (id: string) =>
        `onclick="const t=document.getElementById('${id}');t.hidden=!t.hidden;this.setAttribute('aria-expanded',!t.hidden)"`;
      res.writeHead(200, { 'content-type': TYPES['.html'] }).end(
        `<!doctype html><title>${n} | Shop</title>
        <header><button aria-haspopup="true" aria-expanded="false" ${toggle('m')}>Products</button>
          <ul id="m" hidden><li><a href="/pricing">Pricing</a></li><li><a href="/about">About</a></li><li><a href="/blog">Blog</a></li></ul></header>
        <main><h1>${n}</h1>${'<p>Some words.</p>'.repeat(n === 'two' ? 3 : 1)}
          <button aria-expanded="false" ${toggle('d')}>Details</button>
          <div id="d" hidden><p>About ${n}</p><p>More on ${n}</p><p>And the rest of ${n}</p></div></main>`,
      );
      return;
    }
    if (path === '/redirect-to') {
      // To a chosen address (another fixture server is another origin).
      res.writeHead(302, { location: url.searchParams.get('to') ?? '/' }).end();
      return;
    }
    if (path === '/redirect-away') {
      res.writeHead(302, { location: 'https://example.org/' }).end();
      return;
    }
    if (path === '/csp') {
      const html = await readFile(join(ROOT, 'csp.html'));
      res
        .writeHead(200, {
          'content-type': TYPES['.html'],
          'content-security-policy':
            "default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self'",
        })
        .end(html);
      return;
    }
    // A single-page site: every /spa path that is not its script answers with the app shell and status 200.
    if ((path === '/spa' || path.startsWith('/spa/')) && path !== '/spa/app.js') {
      const html = await readFile(join(ROOT, 'spa', 'index.html'));
      res.writeHead(200, { 'content-type': TYPES['.html'] }).end(html);
      return;
    }
    const file = normalize(
      join(
        ROOT,
        path === '/'
          ? 'index.html'
          : path.endsWith('/')
            ? `${path}index.html`
            : extname(path)
              ? path
              : `${path}.html`,
      ),
    );
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data);
    } catch {
      res.writeHead(404, { 'content-type': TYPES['.html'] }).end('<!doctype html><title>Not found</title>');
    }
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  const { port: p } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${p}`,
    requests,
    server,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
