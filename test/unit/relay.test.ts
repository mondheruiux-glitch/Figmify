import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildReport } from '../../src/cli/commands/report.js';
import { ticketPairs, expectTickets } from '../../src/relay/captures.js';
import {
  advance,
  setPiecesMode,
  settle,
  singleCalls,
  startPass,
  wholeScript,
} from '../../src/relay/driver.js';
import { afterTool, answerOf } from '../../src/relay/hook.js';
import { parseMarker, placeholder, markerLine } from '../../src/relay/marker.js';
import { PIECE_MAX, piecesOf } from '../../src/relay/pieces.js';
import { stage } from '../../src/relay/scripts.js';
import { before, endOf, follow, hook, useFigma } from './fake-claude.js';
import { mockFigma } from './figma-mock.js';
import { kitScene, scene } from './organize-scene.js';

let home = '';
const saved = process.env.LMCAP_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'lmcap-relay-'));
  process.env.LMCAP_HOME = home;
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  if (saved === undefined) delete process.env.LMCAP_HOME;
  else process.env.LMCAP_HOME = saved;
});
const db = () => join(home, 'lmcap.db');
/** A run whose file is this test's own mock file. */
function relay(x: ReturnType<typeof scene>) {
  return { store: x.store, run: x.store.getRun(x.run.id), config: x.config };
}
const callsOf = (n: ReturnType<typeof advance>) => ('calls' in n ? n.calls : []);

describe('placeholders and the hook before a call', () => {
  const run = 'run_20260101000000_abc123';
  const m = { run, step: 'template:install:cover', part: 1, total: 2 };

  it('the hook file and the code agree on the format', () => {
    expect(parseMarker(`${markerLine(m)}\nreturn 1;`)).toEqual(m);
    expect(before({ fileKey: 'k', code: placeholder(m) })?.hookSpecificOutput.permissionDecision).toBe(
      'deny',
    );
  });

  it('puts the saved script in the call, keeps every other field, and approves it', () => {
    stage({ id: run, fileKey: 'k' } as never, m.step, 'return "$& real";');
    const out = before({
      fileKey: 'k',
      sessionId: 's',
      description: 'x',
      code: placeholder({ ...m, total: 1 }),
    });
    expect(out).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'lmcap asked for this call, in the Figma file you gave it',
        updatedInput: {
          fileKey: 'k',
          sessionId: 's',
          description: 'x',
          code: `// lmcap:${run}:template:install:cover#1/1\nreturn "$& real";`,
        },
      },
    });
  });

  it('says nothing about any other use_figma call, even one that mentions lmcap', () => {
    stage({ id: run, fileKey: 'k' } as never, 'cover', 'return 1;');
    const p = placeholder({ run, step: 'cover', part: 1, total: 1 });
    for (const code of ['return figma.root.name;', `${p}\nfigma.root.name = 'x';`, `const a = 1; ${p}`, ''])
      expect(before({ fileKey: 'k', code })).toBeNull();
    expect(before({ fileKey: 'k' })).toBeNull();
    expect(
      hook({ hook_event_name: 'PostToolUse', tool_name: 'mcp__f__use_figma', tool_input: { code: 'x' } }),
    ).toBeNull();
  });

  it('refuses the script for another file, an unknown run and an answered step', () => {
    stage({ id: run, fileKey: 'k' } as never, 'cover', 'return 1;');
    const why = (input: object) => before(input)?.hookSpecificOutput.permissionDecisionReason;
    const code = placeholder({ run, step: 'cover', part: 1, total: 1 });
    expect(why({ fileKey: 'other', code })).toMatch(/own Figma file/);
    expect(why({ code })).toMatch(/own Figma file/);
    expect(why({ fileKey: 'k', code: code.replace('abc123', 'zzz') })).toMatch(/no scripts on this computer/);
    expect(why({ fileKey: 'k', code: code.replace('cover', 'flows') })).toMatch(/already recorded/);
  });

  it('finds the state folder of the project Claude works in, as the launcher does', () => {
    const project = join(home, 'project');
    process.env.LMCAP_HOME = join(project, '.lmcap');
    stage({ id: run, fileKey: 'k' } as never, 'cover', 'return 1;');
    const input = { fileKey: 'k', code: placeholder({ run, step: 'cover', part: 1, total: 1 }) };
    const out = hook(
      { hook_event_name: 'PreToolUse', tool_name: 'mcp__figma__use_figma', cwd: project, tool_input: input },
      { LMCAP_HOME: '', HOME: join(home, 'nobody') },
    );
    expect(out.hookSpecificOutput.updatedInput.code).toContain('return 1;');
  });
});

describe('organizing through the hook', () => {
  it('builds the whole file from placeholders; Claude never sees a script', async () => {
    const x = kitScene(db());
    const r = relay(x);
    const first = advance(r);
    expect(first).toMatchObject({ steps: ['structure'], calls: [expect.stringContaining(':structure#1/1')] });
    const seen = await follow(x.figma, x.run.fileKey, callsOf(first));

    expect(endOf(seen)).toMatchObject({ finished: true, failed: [], skipped: [], unchanged: 0 });
    const steps = seen.map((s) => s.out.step as string);
    expect(steps.slice(0, 2)).toEqual(['structure', 'profile:a1']);
    expect(steps).toEqual(
      expect.arrayContaining(['tokens', 'icons', 'kit', 'swap:a1', 'template:check', 'cover']),
    );
    expect(new Set(steps).size).toBe(steps.length); // nothing ran twice
    expect(seen.every((s) => s.out.lmcap === 'recorded')).toBe(true);
    // The scripts were big; what Claude read and wrote was not.
    expect(Math.max(...seen.map((s) => s.ran))).toBeGreaterThan(8_000);
    expect(Math.max(...seen.map((s) => JSON.stringify(s.out).length))).toBeLessThan(1_500);
    expect(x.figma.root.children.map((p) => p.name)).toEqual(expect.arrayContaining(['Cover', 'Components']));
    expect(readdirSync(join(home, 'relay', x.run.id))).toEqual(['run.json']);

    // Asked again, it is still finished. A new pass only runs what changed.
    expect(advance(r)).toMatchObject({ finished: true });
    startPass(r);
    const again = await follow(x.figma, x.run.fileKey, callsOf(advance(r)));
    expect(endOf(again)).toMatchObject({ finished: true, failed: [], skipped: [] });
    expect(endOf(again).unchanged).toBeGreaterThan(5);
  });

  it('leaves the slow mode by itself when a hook answers, and obeys a later --no-hooks', () => {
    const x = scene(undefined, db());
    const r = relay(x);
    setPiecesMode(r);
    expect(advance(r)).toHaveProperty('print');
    const nodeId = x.store.getFigmaNode(x.run.id, `section:${x.home}`)!;
    expectTickets(x.store, x.run.id, [nodeId]);
    const out = afterTool({
      hook_event_name: 'PostToolUse',
      tool_name: 'mcp__figma__generate_figma_design',
      tool_input: { fileKey: x.run.fileKey, nodeId },
      tool_response: [{ type: 'text', text: 'Capture ID generated: `AAAAbbbbCCCC`' }],
    });
    expect(JSON.stringify(out)).toContain('recorded');
    expect(advance(r)).toHaveProperty('calls');
    setPiecesMode(r);
    expect(advance(r)).toHaveProperty('print');
  });

  it('a step that keeps failing is tried three times; what does not need it still runs', async () => {
    const x = kitScene(db());
    const r = relay(x);
    const seen = await follow(x.figma, x.run.fileKey, callsOf(advance(r)), (code) =>
      /^\/\/ lmcap:[^:]+:tokens#/.test(code) ? 'in set_x: something broke' : null,
    );
    expect(seen.filter((s) => s.out.step === 'tokens')).toHaveLength(3);
    expect(seen.find((s) => s.out.step === 'tokens')!.out).toMatchObject({
      lmcap: 'failed',
      code: 'LMC-ORG-006',
    });
    const end = endOf(seen);
    expect(end.finished).toBe(true);
    expect(end.failed).toEqual([{ step: 'tokens', code: 'LMC-ORG-006' }]);
    expect(end.skipped.map((s: { step: string }) => s.step)).toEqual([
      'bind:a1',
      'bind:a2',
      'bind:a3',
      'bind:a4',
    ]);
    expect(end.skipped[0].code).toBe('LMC-ORG-007');
    expect(seen.map((s) => s.out.step)).toEqual(expect.arrayContaining(['kit', 'cover']));
    const { gaps, unavailable } = buildReport(r.store, r.run, r.config);
    expect(unavailable).toEqual(['devStatus']); // the mock file refuses it
    expect(gaps.map((g) => g.label)).toEqual(
      expect.arrayContaining(['organize step tokens', 'organize step bind:a1']),
    );
  });

  it('sends the code again when the file lost it, without counting a failed try', async () => {
    const x = scene(undefined, db());
    const r = relay(x);
    await follow(x.figma, x.run.fileKey, callsOf(advance(r)));
    for (const k of x.figma.root.getSharedPluginDataKeys('lmcap'))
      if (k.startsWith('code:')) x.figma.root.setSharedPluginData('lmcap', k, '');
    startPass(r);
    const seen = await follow(x.figma, x.run.fileKey, callsOf(advance(r)));
    expect(seen.slice(0, 2).map((s) => [s.out.step, s.out.lmcap])).toEqual([
      ['structure', 'failed'],
      ['structure', 'recorded'],
    ]);
    expect(seen[0]!.out.code).toBe('LMC-ORG-005');
    expect(endOf(seen)).toMatchObject({ finished: true, failed: [] });
  });

  it('an interrupted run goes on with the unanswered steps', async () => {
    const x = scene(undefined, db());
    const r = relay(x);
    const one = await useFigma(x.figma, x.run.fileKey, callsOf(advance(r))[0]!);
    const next = advance(r);
    expect(next).toMatchObject({ stillEmpty: ['Site map', 'Flows', 'Cover', 'Read me'] });
    const { gaps } = buildReport(r.store, r.run, r.config);
    expect(gaps[0]).toMatchObject({ reason: 'still empty: Site map, Flows, Cover, Read me' });
    expect(callsOf(next)).toEqual(one.out.calls);
    expect(callsOf(next)[0]).not.toContain(':structure#');
  });

  it('a Figma limit stops the run and does not count as a failure', async () => {
    const x = scene(undefined, db());
    const r = relay(x);
    const seen = await follow(
      x.figma,
      x.run.fileKey,
      callsOf(advance(r)),
      () => "You've reached the Figma MCP tool call limit on the Starter plan.",
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.out).toMatchObject({ lmcap: 'stop', code: 'LMC-FIG-006' });
    expect(advance(r)).toMatchObject({ steps: ['structure'] });
  });

  it('a script over the size limit goes in parts, one after another', async () => {
    const x = scene((s) => {
      for (let i = 0; i < 900; i++)
        s.store.upsertRoute(s.run.id, {
          canonical: `https://s.test/p/${i}`,
          fetchUrl: `https://s.test/p/${i}`,
          depth: 1,
          source: 'link',
          template: `/p/${i}`,
          ord: 10 + i,
        });
    }, db());
    const r = relay(x);
    const { sends } = singleCalls(r, 'setup');
    const calls = sends.flatMap((s) => ('calls' in s ? s.calls : []));
    expect(calls).toHaveLength(1);
    const seen = await follow(x.figma, x.run.fileKey, calls);
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.at(-1)!.out).toMatchObject({ lmcap: 'recorded', step: 'setup', result: { bound: 905 } });
  });
});

describe('answers', () => {
  it('reads JSON from every shape a client passes, and takes the rest as an error', () => {
    expect(answerOf(['{"a":1}'])).toEqual({ ok: true, value: { a: 1 } });
    expect(answerOf(['Result:\n[1,2]\nDone.'])).toEqual({ ok: true, value: [1, 2] });
    expect(answerOf(['Error: no node'])).toEqual({ ok: false, error: 'Error: no node' });
    expect(answerOf([])).toEqual({ ok: false, error: 'no answer' });
  });

  it('reads a long answer from the file Claude Code saved, only inside this session', () => {
    const x = scene(undefined, db());
    const r = relay(x);
    const { sends } = singleCalls(r, 'inspect');
    const call = 'calls' in sends[0]! ? sends[0]!.calls[0]! : '';
    const session = join(home, 'projects', 'abc');
    mkdirSync(join(session, 'tool-results'), { recursive: true });
    const ids = x.store.listJobs(x.run.id).map((j) => j.nodeId!);
    const file = join(session, 'tool-results', 'mcp-1.txt');
    writeFileSync(file, JSON.stringify(ids.map((id) => ({ id, total: 9, counts: { TEXT: 2 } }))));
    const input = before({ fileKey: x.run.fileKey, code: call }).hookSpecificOutput.updatedInput;
    const post = (transcript: string) =>
      JSON.stringify(
        afterTool({
          hook_event_name: 'PostToolUse',
          tool_name: 'mcp__figma__use_figma',
          tool_input: input,
          transcript_path: transcript,
          tool_response: `Error: result (213,800 characters across 1 line) exceeds maximum allowed tokens. Output has been saved to ${file}.\nFormat: Plain text`,
        }),
      );
    expect(post(join(home, 'projects', 'other.jsonl'))).toContain('failed');
    singleCalls(r, 'inspect');
    expect(post(`${session}.jsonl`)).toContain('\\"checked\\":4,\\"ok\\":4');
  });
});

describe('without hooks: checked pieces', () => {
  const runIn = async (figma: unknown, code: string) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (await vm.runInNewContext(`(async () => { ${code} })()`, { figma, Uint8Array })) as any;

  it('every piece is short; a damaged one says so and the script does not run', async () => {
    const code = `const s = ${JSON.stringify('"quoted" 🎬 \\ é\n'.repeat(1200))};\nreturn { n: s.length };`;
    const { pieces, run } = piecesOf(code);
    expect(pieces.length).toBeGreaterThan(3);
    for (const p of [...pieces, run]) expect(p.length).toBeLessThanOrEqual(PIECE_MAX);
    const figma = mockFigma();
    for (const [i, p] of pieces.entries()) {
      const sent = i === 1 ? p.replace('quoted', 'quotd') : p;
      expect(await runIn(figma, sent)).toEqual(
        i === 1 ? { piece: 2, damaged: true } : { piece: i + 1, ok: true },
      );
    }
    expect(await runIn(figma, run)).toEqual({ lmcapPieces: [2] });
    await runIn(figma, pieces[1]!);
    expect(await runIn(figma, run)).toEqual({ n: '"quoted" 🎬 \\ é\n'.length * 1200 });
    expect(
      figma.root
        .getSharedPluginDataKeys('lmcap')
        .filter((k: string) => figma.root.getSharedPluginData('lmcap', k)),
    ).toEqual([]);
  });

  it('organizes the whole file one step at a time', async () => {
    const x = kitScene(db());
    const r = relay(x);
    setPiecesMode(r);
    let next = advance(r) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    let n = 0;
    let lost = false;
    while (!next.finished) {
      if (n++ > 60) throw new Error('the loop does not end');
      const { pieces, run } = piecesOf(wholeScript(x.run.id, next.step));
      expect(pieces).toHaveLength(next.pieces);
      expect(next.print).toContain(`figma-piece --run ${x.run.id} --step ${next.step}`);
      if (pieces.length && !lost) {
        lost = true;
        // The last piece got lost: only that one is asked for again.
        for (const p of pieces.slice(0, -1)) await runIn(x.figma, p);
        const out = settle(r, next.step, { ok: true, value: await runIn(x.figma, run) });
        expect(out).toMatchObject({ lmcap: 'resend', pieces: [pieces.length] });
      }
      for (const p of pieces) await runIn(x.figma, p);
      next = settle(r, next.step, { ok: true, value: await runIn(x.figma, run) });
    }
    expect(next).toMatchObject({ failed: [], skipped: [] });
    expect(lost).toBe(true);
  });

  it('a short script is checked and run in one call', async () => {
    const { pieces, run } = piecesOf('return { a: "x" };');
    expect(pieces).toEqual([]);
    expect(await runIn(mockFigma(), run)).toEqual({ a: 'x' });
    expect(await runIn(mockFigma(), run.replace('\\"x', '\\"y'))).toEqual({ lmcapPieces: [] });
    const x = scene(undefined, db());
    const r = relay(x);
    expect(settle(r, 'cover', { ok: true, value: { lmcapPieces: [] } }).print).toBe(
      `lmcap figma-piece --run ${x.run.id} --step cover`,
    );
  });
});

describe('capture answers', () => {
  const ticketText = (id: string) =>
    `Capture ID generated: \`${id}\`\nTarget file: k\n\nIf a page fails to load, try again.`;
  const generate = (tool_input: object, text: string, error = false) => {
    const out = afterTool({
      hook_event_name: error ? 'PostToolUseFailure' : 'PostToolUse',
      tool_name: 'mcp__figma__generate_figma_design',
      tool_input: tool_input as Record<string, unknown>,
      ...(error ? { error: text } : { tool_response: [{ type: 'text', text }] }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;
    if (!out) return null;
    const o = out.hookSpecificOutput;
    return JSON.parse(o.updatedToolOutput?.[0].text ?? o.additionalContext);
  };
  const queued = () => {
    const x = scene(undefined, db());
    const jobs = x.store.listJobs(x.run.id);
    const L = { maxAttempts: 3, maxPolls: 60 };
    for (const j of jobs) {
      x.store.applyJobEvent(j.id, { type: 'recapture' }, L);
      x.store.setJobParent(j.id, `9:${j.routeId === x.home ? 1 : 2}`);
    }
    return { x, jobs, L };
  };

  it('keeps tickets for the sections that asked for them, and only as many as asked', () => {
    const { x, jobs } = queued();
    const base = { fileKey: x.run.fileKey, sessionId: 's' };
    expect(generate({ ...base, nodeId: '9:1' }, ticketText('ticket-0'))).toBeNull(); // nobody asked yet
    expectTickets(x.store, x.run.id, ['9:1', '9:2']);
    expect(generate({ ...base, nodeId: '9:2' }, ticketText('ticket-2'))).toEqual({
      lmcap: 'recorded',
      ticket: true,
    });
    expect(generate({ ...base, nodeId: '9:1' }, ticketText('ticket-1'))).toEqual({
      lmcap: 'recorded',
      ticket: true,
    });
    // The user's own captures are left alone.
    expect(generate({ ...base, nodeId: '9:1' }, ticketText('ticket-3'))).toBeNull();
    expect(generate({ ...base, nodeId: '7:7' }, ticketText('ticket-4'))).toBeNull();
    expect(generate({ ...base, fileKey: 'x', nodeId: '9:1' }, ticketText('ticket-5'))).toBeNull();
    const pairs = ticketPairs(x.store, x.run.id);
    const homeJob = jobs.find((j) => j.routeId === x.home)!.id;
    expect(pairs).toHaveLength(2);
    expect(pairs.find((p) => p.captureId === 'ticket-1')!.jobId).toBe(homeJob);
    expect(ticketPairs(x.store, x.run.id)).toEqual([]); // each ticket is used once
  });

  it('records completed, pending and failed captures, and stops at a limit', () => {
    const { x, jobs, L } = queued();
    const base = { fileKey: x.run.fileKey, sessionId: 's' };
    jobs.slice(0, 3).forEach((j, i) => {
      x.store.applyJobEvent(j.id, { type: 'assign', captureId: `capture-${i}` }, L);
      x.store.applyJobEvent(j.id, { type: 'submitted' }, L);
    });
    const link = 'https://www.figma.com/design/k/S?node-id=55-12';
    expect(
      generate({ ...base, captureId: 'capture-1' }, 'The capture is still pending. Poll again.'),
    ).toMatchObject({ status: 'pending' });
    expect(
      generate(
        { ...base, captureId: 'capture-0' },
        `The design has been added to your existing file: ${link}`,
      ),
    ).toEqual({ lmcap: 'recorded', job: jobs[0]!.id, status: 'completed' });
    expect(x.store.getJob(jobs[0]!.id)).toMatchObject({ status: 'completed', nodeId: '55:12' });
    // The same link for another screen cannot be that screen's frame.
    expect(
      generate(
        { ...base, captureId: 'capture-1' },
        `The design has been added to your existing file: ${link}`,
      ),
    ).toMatchObject({ status: 'completed' });
    expect(x.store.getJob(jobs[1]!.id).nodeId).toBeNull();
    expect(
      generate({ ...base, captureId: 'capture-2' }, "You've reached the Figma MCP tool call limit", true),
    ).toMatchObject({ lmcap: 'stop' });
    expect(x.store.getJob(jobs[2]!.id).status).toBe('submitted');
    expect(generate({ ...base, captureId: 'capture-2' }, 'Capture failed', true)).toMatchObject({
      status: 'failed',
    });
    expect(generate({ ...base, captureId: 'not-ours-1' }, 'pending')).toBeNull();
  });
});
