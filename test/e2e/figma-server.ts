/**
 * A stand-in for Figma's MCP server (stdio), for `node test/e2e/run.mjs`. `use_figma` runs scripts in the mock Figma;
 * `generate_figma_design` gives tickets, takes the uploads and adds a frame for each,
 * with the layers the page really had. It writes what it was asked to
 * `calls.jsonl`, and the pages it ended with to `file.json`, in E2E_DIR.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import vm from 'node:vm';
import { startFakeFigma } from '../fixtures/fake-figma.js';
import { build, measureOf } from '../fixtures/layers.js';
import { mockFigma } from '../unit/figma-mock.js';

const dir = process.env.E2E_DIR!;
const { learn, measure } = measureOf();
const figma = mockFigma({ measure });
figma.createPage().name = 'Page 1';
const uploads = await startFakeFigma({ layers: true });
writeFileSync(join(dir, 'contract.json'), JSON.stringify({ ...uploads.contract, pollIntervalMs: 500 }));
/** Capture ID → where its frame goes, and the frame once it is there. */
const tickets = new Map<string, { parent: string; frame?: string }>();

const text = (t: string) => ({ content: [{ type: 'text', text: t }] });
const nodeOf = (id: string) => figma.all().find((n) => n.id === id);

type Args = Record<string, string | undefined>;
const TOOLS: Record<string, { args: string[]; run: (a: Args) => Promise<object> | object }> = {
  whoami: { args: [], run: () => text('{"seat":"Full","plan":"test"}') },
  create_session: { args: ['fileKey', 'description'], run: () => text('{"sessionId":"session-1"}') },
  use_figma: {
    args: ['fileKey', 'sessionId', 'description', 'code'],
    run: async ({ code = '' }) => {
      if (code.length > 50_000) throw new Error('code is over 50,000 characters');
      const out: unknown = await vm.runInNewContext(`(async () => { ${code}\n })()`, { figma, Uint8Array });
      return text(JSON.stringify(out));
    },
  },
  generate_figma_design: {
    args: ['fileKey', 'nodeId', 'captureId', 'sessionId', 'promptId'],
    run: ({ captureId, nodeId }) => {
      if (!captureId) {
        const id = uploads.issue();
        tickets.set(id, { parent: nodeId ?? '' });
        return text(`Capture ID generated: \`${id}\`\nTarget file: test\n\n${'Instructions. '.repeat(200)}`);
      }
      const t = tickets.get(captureId);
      if (!t || uploads.status(captureId).status !== 'completed')
        return text('The capture is still pending.');
      const sent = uploads.submissions.find((s) => s.captureId === captureId)!;
      if (!t.frame) {
        const frame = figma.createFrame();
        frame.name = 'Capture';
        const page = sent.layers!;
        learn(page);
        frame.resize(sent.width, Math.max(900, page.b[3]));
        nodeOf(t.parent)?.appendChild(frame);
        build(figma, frame, page, [0, 0]);
        t.frame = frame.id;
      }
      const link = `https://www.figma.com/design/test/Site?node-id=${t.frame.replace(':', '-')}`;
      return text(`The design has been added to your existing file: ${link}`);
    },
  },
};

const reply = (id: unknown, body: object) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\n');

for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line) as { id?: number; method: string; params?: { name: string; arguments?: Args } };
  if (m.method === 'initialize')
    reply(m.id, {
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'figma', version: '0' },
      },
    });
  else if (m.method === 'tools/list')
    reply(m.id, {
      result: {
        tools: Object.entries(TOOLS).map(([name, t]) => ({
          name,
          description: `Figma ${name}`,
          inputSchema: {
            type: 'object',
            properties: Object.fromEntries(t.args.map((a) => [a, { type: 'string' }])),
          },
        })),
      },
    });
  else if (m.method === 'tools/call') {
    const { name, arguments: args = {} } = m.params!;
    let result: object;
    let error: string | undefined;
    try {
      result = await TOOLS[name]!.run(args);
    } catch (e) {
      error = String((e as Error).message);
      result = { isError: true, ...text(error) };
    }
    const code = args.code ?? '';
    appendFileSync(
      join(dir, 'calls.jsonl'),
      JSON.stringify({ name, chars: code.length, head: code.split('\n', 1)[0]!.slice(0, 90), error }) + '\n',
    );
    const pages = figma.root.children.map((p) => ({ name: p.name, layers: p.findAll().length }));
    writeFileSync(join(dir, 'file.json'), JSON.stringify(pages));
    reply(m.id, { result });
  } else if (m.id !== undefined) reply(m.id, { error: { code: -32601, message: 'not supported' } });
}
await uploads.close();
