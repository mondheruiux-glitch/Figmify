import { readFileSync, realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { RunConfigSchema } from '../config/schema.js';
import { isAppError } from '../errors.js';
import { log } from '../log.js';
import { paths } from '../paths.js';
import { Store, type RunRow } from '../store/db.js';
import { settleCapture } from './captures.js';
import { hooksWork, settle, type Answer } from './driver.js';
import { parseMarker } from './marker.js';
import { stagedPart } from './scripts.js';

/** What Claude Code passes to PostToolUse and PostToolUseFailure hooks (the parts lmcap reads). */
export interface HookInput {
  hook_event_name: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
  tool_response?: unknown;
  error?: unknown;
  transcript_path?: string;
}

/** Claude Code keeps a long answer in a file of the session and passes a note instead. */
function savedAnswer(note: string, transcript = ''): string | null {
  const path = /Output has been saved to (.+?\/tool-results\/[^/\s]+?\.(?:txt|json))\b/.exec(note)?.[1];
  if (!path || !transcript.endsWith('.jsonl')) return null;
  try {
    // Only a file of this same session: the note is text that came through a tool.
    const folder = realpathSync(transcript.slice(0, -'.jsonl'.length)) + sep;
    return realpathSync(path).startsWith(folder) ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

/** The text blocks of a tool answer, whichever way the client passes them. */
export function answerTexts(input: Pick<HookInput, 'tool_response' | 'transcript_path'>): string[] {
  const from = (v: unknown): string[] => {
    if (typeof v === 'string') return [savedAnswer(v, input.transcript_path) ?? v];
    if (Array.isArray(v)) return v.flatMap(from);
    if (v && typeof v === 'object') {
      const o = v as { text?: unknown; content?: unknown };
      return o.text !== undefined ? from(o.text) : from(o.content ?? []);
    }
    return [];
  };
  const texts = from(input.tool_response);
  // A saved answer can itself be a list of text blocks.
  return texts.flatMap((t) => {
    if (!t.startsWith('[{"type":"text"')) return [t];
    try {
      return from(JSON.parse(t));
    } catch {
      return [t];
    }
  });
}

/** The JSON a script returned, or the text as an error when there is none. */
export function answerOf(texts: string[]): Answer {
  for (const t of texts) {
    const from = t.search(/[[{]/);
    const to = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    for (const candidate of [t, from >= 0 ? t.slice(from, to + 1) : '']) {
      try {
        const value: unknown = JSON.parse(candidate);
        if (value && typeof value === 'object') return { ok: true, value };
      } catch {
        /* try the next one */
      }
    }
  }
  return { ok: false, error: texts.join(' ').slice(0, 400) || 'no answer' };
}

const configOf = (run: RunRow) => RunConfigSchema.parse(run.config);

function handle(input: HookInput): Record<string, unknown> | null {
  const failed = input.hook_event_name === 'PostToolUseFailure';
  const texts = failed ? [String(input.error ?? '')] : answerTexts(input);
  if (input.tool_name.endsWith('__generate_figma_design')) {
    const store = new Store(paths().db);
    try {
      const out = settleCapture(store, input.tool_input, { text: texts.join('\n'), failed }, configOf);
      const run = out && store.activeRunForFile(String(input.tool_input.fileKey));
      if (run) hooksWork({ store, run, config: configOf(run) });
      return out;
    } finally {
      store.close();
    }
  }
  const code = String(input.tool_input.code ?? '');
  const m = parseMarker(code);
  // Only the exact script lmcap saved counts, sent to the run's own file.
  if (!m || stagedPart(m.run, m.step, m.part) !== code) return null;
  const store = new Store(paths().db);
  try {
    const run = store.getRun(m.run);
    if (run.fileKey !== input.tool_input.fileKey) return null;
    const answer: Answer = failed ? { ok: false, error: texts[0]! } : answerOf(texts);
    return settle({ store, run, config: configOf(run) }, m.step, answer, m);
  } finally {
    store.close();
  }
}

/** The hook's reply after a Figma call, or null to leave Claude's view of the call as it is. */
export function afterTool(input: HookInput): object | null {
  let out: Record<string, unknown> | null;
  try {
    out = handle(input);
  } catch (e) {
    const code = isAppError(e) ? e.code : 'LMC-ORG-006';
    log('error', 'hook.failed', { code, message: e instanceof Error ? e.message : String(e) });
    out = { lmcap: 'failed', code, next: 'run lmcap status, then go on with the loop' };
  }
  if (!out) return null;
  const text = JSON.stringify(out);
  return {
    hookSpecificOutput:
      input.hook_event_name === 'PostToolUse'
        ? { hookEventName: 'PostToolUse', updatedToolOutput: [{ type: 'text', text }] }
        : { hookEventName: input.hook_event_name, additionalContext: text },
  };
}
