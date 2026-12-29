#!/usr/bin/env node
// The whole skill with a real Claude Code session, the fixture site and a stand-in Figma server. Not part of
// `pnpm check`: it needs a signed-in `claude` and uses some of its quota.
//   pnpm build && node test/e2e/run.mjs [--no-hooks] [--model haiku] [--pages 3] [--port 4600] [--case-study]
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    'no-hooks': { type: 'boolean' },
    model: { type: 'string', default: 'haiku' },
    pages: { type: 'string', default: '3' },
    port: { type: 'string', default: '4600' },
    'case-study': { type: 'boolean', default: false },
  },
});
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = mkdtempSync(join(tmpdir(), 'lmcap-e2e-'));
const work = join(dir, 'work');
mkdirSync(work);

// The plugin as a user has it: hooks off means the same files without hooks/.
const plugin = join(dir, 'plugin');
mkdirSync(plugin);
for (const f of ['.claude-plugin', 'bin', 'skills', ...(values['no-hooks'] ? [] : ['hooks'])])
  cpSync(join(root, f), join(plugin, f), { recursive: true });
for (const f of ['dist', 'figma', 'templates', 'contract', 'node_modules', 'scripts'])
  symlinkSync(join(root, f), join(plugin, f));
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
cpSync(join(root, 'package.json'), join(plugin, 'package.json'));
writeFileSync(join(plugin, '.lmcap-built'), `${version}\n`);

const server = {
  command: process.execPath,
  args: [
    '--experimental-transform-types',
    '--no-warnings',
    '--import',
    join(root, 'test/e2e/ts-resolve.mjs'),
    join(root, 'test/e2e/figma-server.ts'),
  ],
  env: { E2E_DIR: dir },
};
writeFileSync(join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { figma: server } }));

const site = spawn(process.execPath, [join(root, 'test/fixtures/serve.ts')], {
  stdio: 'ignore',
  env: { ...process.env, FIXTURE_PORT: values.port },
});
const env = {
  ...process.env,
  PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
  LMCAP_HOME: join(dir, 'home'),
  LMCAP_CONTRACT: join(dir, 'contract.json'),
};
// What a user could tell about the project: not everything the case study has room for.
const CASE_STUDY = `
Yes, I want the case study. My notes: I am the product designer, alone, 2 to 27 March 2026, for my own product. The shop hid its prices
behind a login: on 2 March all 40 product pages said "sign in to see the price". The task was "make it look modern". The logo had to stay.
Decision 1: show prices to everyone; before, a login was asked; it costs us newsletter sign-ups. Decision 2: one menu instead of three; it is longer now.
I dropped a quiz that ended in one product, because it hid all the others. Result, counted on 27 March: steps to see a price went from 4 to 1.
No visitor data yet. It is live; nothing is simulated. I built it with Claude Code. Nobody was interviewed.`;
const prompt = `/lmcap:lmcap http://localhost:${values.port}/ https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Test --viewports desktop --max-pages ${values.pages}
I own localhost:${values.port} and give written permission to capture it. Ask me nothing. There is no figma-use skill here: go on without it.${values['case-study'] ? CASE_STUDY : ''}`;
console.log(`working in ${dir}`);
const started = Date.now();
const args = [
  '-p',
  prompt,
  '--plugin-dir',
  plugin,
  '--mcp-config',
  join(dir, 'mcp.json'),
  '--strict-mcp-config',
];
args.push('--model', values.model, '--output-format', 'stream-json', '--verbose', '--allowedTools');
// As a user has it: nothing is allowed beforehand, so every call lmcap does not approve itself shows up in `refused`.
args.push('ToolSearch', ...(values['no-hooks'] ? ['mcp__figma', 'Bash', 'Read', 'Write', 'Skill'] : []));
const r = spawnSync('claude', args, { cwd: work, env, encoding: 'utf8', maxBuffer: 1 << 28, input: '' });
site.kill();
writeFileSync(join(dir, 'transcript.jsonl'), r.stdout);
if (r.stderr) console.error(r.stderr.slice(0, 2000));

const lines = r.stdout.split('\n').flatMap((l) => (l ? [JSON.parse(l)] : []));
const calls = readFileSync(join(dir, 'calls.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));
const written = lines
  .filter((l) => l.type === 'assistant')
  .flatMap((l) => l.message.content)
  .filter((c) => c.type === 'tool_use' && c.name.endsWith('use_figma'))
  .map((c) => c.input.code?.length ?? 0);
const next = (a) =>
  spawnSync(process.execPath, [join(plugin, 'bin/lmcap.mjs'), ...a], { cwd: work, env, encoding: 'utf8' })
    .stdout;
console.log(
  JSON.stringify(
    {
      seconds: Math.round((Date.now() - started) / 1000),
      figmaCalls: calls.length,
      errors: calls.filter((c) => c.error).map((c) => `${c.head}: ${c.error}`),
      longestScriptRun: Math.max(...calls.map((c) => c.chars)),
      longestScriptWrittenByClaude: Math.max(0, ...written),
      charactersOfCodeWrittenByClaude: written.reduce((a, b) => a + b, 0),
      organize: JSON.parse(next(['organize-next']) || 'null'),
      audit: JSON.parse(next(['audit', '--show']) || 'null')
        ?.checks.filter((c) => !c.ok)
        .map((c) => `${c.level}: ${c.result}`),
      pages: JSON.parse(readFileSync(join(dir, 'file.json'), 'utf8')),
      refused: lines
        .find((l) => l.type === 'result')
        ?.permission_denials?.map((d) => `${d.tool_name} ${JSON.stringify(d.tool_input).slice(0, 160)}`),
      answer: lines.find((l) => l.type === 'result')?.result,
    },
    null,
    2,
  ),
);
next(['daemon', 'stop']);
