import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import type { FigmaContract } from '../../src/figma/contract.js';
import { readLayers, type Layer } from './layers.js';

export interface Submission {
  captureId: string;
  url: string;
  width: number;
  bytes: number;
  revealOpacity: string;
  bannerVisible: boolean;
  text: string;
  stateMarker?: string;
  /** The page as layers, with `startFakeFigma({ layers: true })`. */
  layers?: Layer;
}
export interface FakeFigma {
  base: string;
  contract: FigmaContract;
  submissions: Submission[];
  /** Delay before answering an upload, to test waits. */
  delayMs: number;
  issue(): string;
  status(captureId: string): { status: 'pending' | 'completed' | 'unknown'; nodeId?: string };
  close(): Promise<void>;
}

const script = (layers: boolean) => `
window.figma = window.figma || {};
window.figma.captureForDesign = async function ({ captureId, endpoint, selector }) {
  const root = document.querySelector(selector) || document.body;
  const reveal = document.querySelector('.reveal');
  const banner = document.querySelector('#cookie-banner');
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      // A page can ask to be heavy: <body data-fixture-bytes="30000000">.
      pad: 'x'.repeat(Number(document.body.dataset.fixtureBytes || 0)),
      ${layers ? `layers: (${readLayers.toString()})(),` : ''}
      captureId, url: location.href, width: innerWidth, bytes: root.outerHTML.length,
      revealOpacity: reveal ? getComputedStyle(reveal).opacity : 'n/a',
      bannerVisible: !!banner && getComputedStyle(banner).display !== 'none',
      text: document.body.innerText.slice(0, 2000),
      stateMarker: [
        document.querySelector('[aria-expanded="true"]')?.textContent?.trim(),
        document.querySelector('[aria-selected="true"]')?.textContent?.trim(),
        document.querySelector('details[open] > summary')?.textContent?.trim(),
        document.querySelector('dialog[open]') ? 'dialog' : '',
      ].filter(Boolean).join('|'),
    }),
  });
  return res.ok;
};`;

export async function startFakeFigma(opts: { layers?: boolean } = {}): Promise<FakeFigma> {
  const submissions: Submission[] = [];
  const issued = new Set<string>();
  const done = new Map<string, string>();
  let node = 100;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
    if (url.pathname === '/capture.js')
      return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(script(opts.layers === true));
    const m = /^\/capture\/([^/]+)\/submit$/.exec(url.pathname);
    if (m && req.method === 'POST') {
      const id = decodeURIComponent(m[1]!);
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (!issued.has(id)) return void res.writeHead(404, cors).end();
        if (done.has(id)) return void res.writeHead(409, cors).end();
        submissions.push(JSON.parse(body) as Submission);
        done.set(id, `1:${node++}`);
        setTimeout(() => res.writeHead(200, cors).end('{}'), api.delayMs);
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api: FakeFigma = {
    base,
    submissions,
    delayMs: 0,
    contract: {
      version: 1,
      recordedAt: 'test',
      scriptUrl: `${base}/capture.js`,
      endpointTemplate: `${base}/capture/{captureId}/submit`,
      strategy: 'api',
      apiCall: 'figma.captureForDesign',
      selector: 'body',
      completion: 'response',
      submitMethod: 'POST',
      maxBytes: 50 * 1024 * 1024,
      pollIntervalMs: 10,
      maxPolls: 10,
      nodeIdAccepts: ['SECTION', 'PAGE'],
      pollReturnsNodeId: true,
      captureIdPattern: '^[A-Za-z0-9_-]{8,128}$',
    },
    issue: () => {
      const id = randomBytes(9).toString('base64url');
      issued.add(id);
      return id;
    },
    status: (id) =>
      done.has(id)
        ? { status: 'completed', nodeId: done.get(id)! }
        : issued.has(id)
          ? { status: 'pending' }
          : { status: 'unknown' },
    close: () => new Promise((r) => server.close(() => r())),
  };
  return api;
}
