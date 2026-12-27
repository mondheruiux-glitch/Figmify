#!/usr/bin/env node
// lmcap's Claude Code hook. Plain JavaScript with no dependencies, so it works before anything is installed.
// Before a use_figma call: swaps a placeholder for the script lmcap saved on disk, so Claude never copies it.
// After a use_figma or generate_figma_design call: records the answer and tells Claude what is next.
// It approves only the calls lmcap itself asked for, in the Figma file the user gave (see src/relay/approvals.ts), and
// it says nothing about any other call: Claude Code then asks the user as usual.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = String.raw`(run_\d{14}_[A-Za-z0-9]+):([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)#(\d+)\/(\d+)`;
const PLACEHOLDER = new RegExp(String.raw`^return \{\s*placeholder: true,?\s*\};?\s*// lmcap:${NAME}$`);
const MARKER = new RegExp(String.raw`^// lmcap:${NAME}\n`);

// The same rule as bin/lmcap.mjs, but every candidate: Claude's folder can change during a session.
const homes = (cwd) =>
  process.env.LMCAP_HOME
    ? [resolve(process.env.LMCAP_HOME)]
    : [join(resolve(cwd || '.'), '.lmcap'), join(homedir(), '.lmcap')];
const homeOf = (run, cwd) => homes(cwd).find((h) => existsSync(join(h, 'relay', run, 'run.json')));

const reply = (out) => process.stdout.write(JSON.stringify(out) + '\n');

function before(input) {
  const code = input.tool_input?.code;
  const m = typeof code === 'string' && PLACEHOLDER.exec(code.trim());
  if (!m) return expected(input) ? approve() : undefined;
  const [, run, step, part] = m;
  const refuse = (why) =>
    reply({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `lmcap: ${why}`,
      },
    });
  const home = homeOf(run, input.cwd);
  if (!home) return refuse('this run has no scripts on this computer. Run lmcap organize-next.');
  const folder = join(home, 'relay', run);
  if (JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8')).fileKey !== input.tool_input.fileKey)
    return refuse("this script is for the run's own Figma file. Use that fileKey.");
  const file = join(folder, `${step.replaceAll(':', '~')}.${part}.js`);
  if (!existsSync(file))
    return refuse(`the answer to ${step} is already recorded. Run lmcap organize-next for what is left.`);
  const script = readFileSync(file, 'utf8');
  approve({ updatedInput: { ...input.tool_input, code: script } });
}

function approve(more = {}) {
  reply({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'lmcap asked for this call, in the Figma file you gave it',
      ...more,
    },
  });
}

/** What lmcap wrote down less than two hours ago, or null. */
function note(file) {
  try {
    const n = JSON.parse(readFileSync(file, 'utf8'));
    return Date.now() - n.at < 2 * 60 * 60_000 ? n : null;
  } catch {
    return null;
  }
}
const only = (o, keys) => Object.keys(o).every((k) => keys.includes(k));

/** The calls without a placeholder: the look at the file before a run, and the captures `lmcap next` asked for. */
function expected(input) {
  const [, server = '', tool] = /^mcp__(.*)__([a-z_]+)$/.exec(input.tool_name) ?? [];
  const t = input.tool_input ?? {};
  if (tool === 'generate_figma_design') {
    if (!only(t, ['fileKey', 'nodeId', 'captureId', 'sessionId', 'promptId'])) return false;
    return homes(input.cwd).some((h) => {
      const relay = join(h, 'relay');
      const runs = existsSync(relay)
        ? readdirSync(relay).filter((d) => /^run_\d{14}_[A-Za-z0-9]+$/.test(d))
        : [];
      return runs.some((r) => {
        const n = note(join(relay, r, 'captures.json'));
        if (!n || n.fileKey !== t.fileKey) return false;
        return t.captureId
          ? n.captureIds.includes(t.captureId)
          : n.nodeIds.includes(String(t.nodeId).replace('-', ':'));
      });
    });
  }
  const starts = homes(input.cwd).flatMap((h) => note(join(h, 'relay', 'start.json')) ?? []);
  if (tool === 'use_figma')
    return starts.some((n) => n.probe && n.fileKey === t.fileKey && n.probe === String(t.code).trim());
  // Other servers have tools with these names too.
  if (!/figma/i.test(server)) return false;
  if (tool === 'whoami') return starts.length > 0;
  return tool === 'create_session' && starts.some((n) => n.fileKey === t.fileKey);
}

async function after(input) {
  const candidates = [];
  if (/__use_figma$/.test(input.tool_name)) {
    const m = MARKER.exec(String(input.tool_input?.code ?? ''));
    const home = m && homeOf(m[1], input.cwd);
    if (home) candidates.push(home);
  } else candidates.push(...homes(input.cwd).filter((h) => existsSync(join(h, 'lmcap.db'))));
  const entry = join(root, 'dist', 'relay', 'hook.js');
  if (!candidates.length || !existsSync(entry)) return;
  const { afterTool } = await import(pathToFileURL(entry).href);
  for (const home of candidates) {
    process.env.LMCAP_HOME = home;
    const out = afterTool(input);
    if (out) return reply(out);
  }
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (input.hook_event_name === 'PreToolUse') before(input);
  else await after(input);
} catch {
  // A hook that fails must not get in the way of a call: Claude then sees Figma's own answer.
}
