import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noteCaptures, noteProbe, noteStart } from '../../src/relay/approvals.js';
import { hook } from './fake-claude.js';

let home = '';
const saved = process.env.LMCAP_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'lmcap-approve-'));
  process.env.LMCAP_HOME = home;
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  if (saved === undefined) delete process.env.LMCAP_HOME;
  else process.env.LMCAP_HOME = saved;
});

const run = { id: 'run_20260101000000_abc123', fileKey: 'mine' };
const decision = (tool: string, input: object, server = 'figma') =>
  hook({ hook_event_name: 'PreToolUse', tool_name: `mcp__${server}__${tool}`, tool_input: input })
    ?.hookSpecificOutput.permissionDecision;
/** Makes a note look `hours` old. */
const age = (file: string, hours: number) => {
  const n = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...n, at: n.at - hours * 3_600_000 }));
};

describe('what the hook approves', () => {
  it('captures: only the ones lmcap next asked for, in the file of the run', () => {
    noteCaptures(run, ['1:2'], ['ticket-1']);
    const ask = (input: object) => decision('generate_figma_design', input);
    expect(ask({ fileKey: 'mine', nodeId: '1:2', sessionId: 's', promptId: 'p' })).toBe('allow');
    expect(ask({ fileKey: 'mine', nodeId: '1-2' })).toBe('allow');
    expect(ask({ fileKey: 'mine', captureId: 'ticket-1' })).toBe('allow');
    expect(ask({ fileKey: 'other', nodeId: '1:2' })).toBeUndefined();
    expect(ask({ fileKey: 'mine', nodeId: '9:9' })).toBeUndefined();
    expect(ask({ fileKey: 'mine', captureId: 'ticket-2' })).toBeUndefined();
    expect(ask({ fileKey: 'mine' })).toBeUndefined();
    // A field lmcap never sends could change what the call does.
    expect(ask({ fileKey: 'mine', nodeId: '1:2', outputMode: 'newFile' })).toBeUndefined();
    age(join(home, 'relay', run.id, 'captures.json'), 3);
    expect(ask({ fileKey: 'mine', nodeId: '1:2' })).toBeUndefined();
  });

  it('before a run: the look at the file preflight was given, and nothing without a preflight', () => {
    noteProbe('return 1;');
    expect(decision('whoami', {})).toBeUndefined();
    expect(decision('use_figma', { fileKey: 'mine', code: 'return 1;' })).toBeUndefined();
    noteStart('mine');
    noteProbe('return 1;\n');
    expect(decision('whoami', {})).toBe('allow');
    expect(decision('create_session', { fileKey: 'mine', description: 'x' })).toBe('allow');
    expect(decision('use_figma', { fileKey: 'mine', code: 'return 1;' })).toBe('allow');
    expect(decision('create_session', { fileKey: 'other' })).toBeUndefined();
    expect(decision('use_figma', { fileKey: 'other', code: 'return 1;' })).toBeUndefined();
    expect(
      decision('use_figma', { fileKey: 'mine', code: 'figma.root.children[0].remove()' }),
    ).toBeUndefined();
  });

  it('never a tool of another server that has the same name', () => {
    noteStart('mine');
    expect(decision('whoami', {}, 'bank')).toBeUndefined();
    expect(decision('create_session', { fileKey: 'mine' }, 'bank')).toBeUndefined();
    expect(decision('whoami', {}, 'claude_ai_Figma')).toBe('allow');
    // The connection the plugin brings has this name.
    expect(decision('whoami', {}, 'plugin_lmcap_figma')).toBe('allow');
    expect(decision('create_session', { fileKey: 'mine' }, 'plugin_lmcap_figma')).toBe('allow');
  });
});
