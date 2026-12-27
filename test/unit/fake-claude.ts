import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterTool } from '../../src/relay/hook.js';
import type { MockFigma } from './figma-mock.js';

const HOOK = join(process.cwd(), 'bin', 'hook.mjs');

/** Runs the real hook file for one event and returns what it printed, or null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function hook(input: object, env: Record<string, string> = {}): any {
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LMCAP_HOME: process.env.LMCAP_HOME, ...env },
  });
  if (r.status !== 0 || r.stderr) throw new Error(`hook: ${r.status} ${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

export const before = (input: object) =>
  hook({ hook_event_name: 'PreToolUse', tool_name: 'mcp__figma__use_figma', tool_input: input });

export interface Seen {
  /** What Claude reads after a call. */
  out: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Characters of code Figma ran. */
  ran: number;
}

/**
 * One `use_figma` call as Claude Code makes it: the hook file before it, the script in the mock Figma, the hook's own
 * function after it. `breakIt` stands for an error inside Figma.
 */
export async function useFigma(
  figma: MockFigma,
  fileKey: string,
  code: string,
  breakIt?: (code: string) => string | null,
): Promise<Seen> {
  const pre = before({ fileKey, sessionId: 's1', description: 'd', code });
  if (pre?.hookSpecificOutput.permissionDecision === 'deny')
    return { out: { refused: pre.hookSpecificOutput.permissionDecisionReason }, ran: 0 };
  const input = pre?.hookSpecificOutput.updatedInput ?? { fileKey, code };
  const base = { tool_name: 'mcp__figma__use_figma', tool_input: input };
  let result: unknown;
  let error = breakIt?.(input.code) ?? null;
  if (!error)
    try {
      result = await vm.runInNewContext(`(async () => { ${input.code} })()`, { figma, Uint8Array });
    } catch (e) {
      error = String((e as Error).message);
    }
  const post = afterTool(
    error
      ? { ...base, hook_event_name: 'PostToolUseFailure', error }
      : {
          ...base,
          hook_event_name: 'PostToolUse',
          tool_response: [{ type: 'text', text: JSON.stringify(result) }],
        },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ) as any;
  const text =
    post?.hookSpecificOutput.updatedToolOutput?.[0].text ??
    post?.hookSpecificOutput.additionalContext ??
    null;
  return { out: text ? JSON.parse(text) : { raw: result, error }, ran: input.code.length };
}

/** The answer that ended the run. Of answers that came at the same time, any can be the one. */
export const endOf = (seen: Seen[]) => seen.find((s) => s.out.finished)?.out ?? {};

/** Sends calls, then the calls each answer holds, until none is left. */
export async function follow(
  figma: MockFigma,
  fileKey: string,
  calls: string[],
  breakIt?: (code: string) => string | null,
): Promise<Seen[]> {
  const seen: Seen[] = [];
  let queue = calls;
  while (queue.length) {
    if (seen.length > 200) throw new Error('the loop does not end');
    const answers = await Promise.all(queue.map((c) => useFigma(figma, fileKey, c, breakIt)));
    seen.push(...answers);
    queue = answers.flatMap((a) => (a.out.calls as string[] | undefined) ?? []);
  }
  return seen;
}
