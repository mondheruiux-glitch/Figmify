import {
  changedSteps,
  holdsCode,
  organizeBatches,
  organizeSteps,
  type StepOptions,
} from '../cli/commands/organize.js';
import { auditSteps, verdictOf, type Audit, type AuditPart } from '../figma/audit.js';
import { AppError, ERROR_CODES, isAppError, type ErrorCode } from '../errors.js';
import type { Store } from '../store/db.js';
import { loadBlueprint } from '../structure/blueprint.js';
import { lackingPieces, recordAnswer } from './answers.js';
import {
  callFor,
  inspectIds,
  INSPECT_FRAMES,
  scriptOf,
  stage,
  stagedWhole,
  stageWhole,
  unstage,
  type Relay,
} from './scripts.js';

/** One try and two retries. */
const TRIES = 3;
/** Parallel calls in one message. */
const BATCH = 6;
/** After this long, lmcap tries the hooks again: the user may have turned them on. */
const PIECES_MODE_MS = 6 * 3_600_000;

type Event = ReturnType<Store['listEvents']>[number];
const stepOf = (e: Event) => String(e.data?.step ?? '');

/** Steps that are not part of organizing: they run when Claude asks for them, any time. */
export const SINGLE_STEPS = ['setup', 'arrange', 'inspect'] as const;
const isSingle = (step: string) => (SINGLE_STEPS as readonly string[]).includes(step.split(':')[0]!);

export function setPiecesMode({ store, run }: Relay): void {
  store.event(run.id, 'relay.pieces');
}
/** A hook recorded an answer, so hooks work after all: go back to the fast way. */
export function hooksWork(r: Relay): void {
  if (piecesMode(r)) r.store.event(r.run.id, 'relay.hooks');
}
export function piecesMode({ store, run }: Relay): boolean {
  const last = store
    .listEvents(run.id)
    .findLast((e) => e.kind === 'relay.pieces' || e.kind === 'relay.hooks');
  return Boolean(last?.kind === 'relay.pieces' && Date.now() - Date.parse(last.at) < PIECES_MODE_MS);
}

/** What Claude is told to send: hook placeholders, or (without hooks) one step in pieces. */
export type Send = { calls: string[] } | { step: string; pieces: number; print: string };

function send(r: Relay, step: string, code: string): Send {
  if (piecesMode(r))
    return {
      step,
      pieces: stageWhole(r.run, step, code),
      print: `lmcap figma-piece --run ${r.run.id} --step ${step}`,
    };
  return { calls: [callFor(r.run.id, step, 1, stage(r.run, step, code))] };
}

/** setup, arrange and inspect: the calls to send now. A long inspect becomes several calls. */
export function singleCalls(r: Relay, kind: string): { sends: Send[] } {
  if (!isSingle(kind)) throw new AppError('LMC-RUN-002', 'figma-call takes setup, arrange or inspect');
  const steps =
    kind === 'inspect'
      ? Array.from(
          { length: Math.ceil(inspectIds(r.store, r.run.id).length / INSPECT_FRAMES) },
          (_, i) => `inspect:${i * INSPECT_FRAMES}`,
        )
      : [kind];
  return {
    sends: steps.map((step) => {
      r.store.event(r.run.id, 'relay.asked', { step });
      return send(r, step, scriptOf(r, step));
    }),
  };
}

// ── the organize pass ────────────────────────────────────────────────────
type Status = 'done' | 'failed' | 'skipped' | 'unchanged';
interface Pass {
  /** Everything recorded since the pass began. */
  events: Event[];
  opts: StepOptions & {
    all?: boolean;
    /** only check the file, build nothing */
    audit?: boolean;
  };
}

function passes({ store, run }: Relay): Pass[] {
  const all = store.listEvents(run.id);
  const starts = all.flatMap((e, i) => (e.kind === 'relay.pass' ? [i] : []));
  return starts.map((at, i) => ({
    events: all.slice(at, starts[i + 1]),
    opts: (all[at]!.data ?? {}) as Pass['opts'],
  }));
}
const currentPass = (r: Relay): Pass | null => passes(r).at(-1) ?? null;
/** The last pass that built something: a check of the file does not hide what that one left undone. */
const buildPass = (r: Relay): Pass | null => passes(r).findLast((p) => !p.opts.audit) ?? null;
/** True when the last pass only checked the file. */
export const onlyChecked = (r: Relay): boolean => currentPass(r)?.opts.audit === true;

export function startPass({ store, run }: Relay, opts: Pass['opts'] = {}): void {
  store.event(run.id, 'relay.pass', opts);
}

/** A pass that ended is over; screens arranged after it need a new one. */
const isOver = (p: Pass) => p.events.some((e) => e.kind === 'relay.end');
const isStale = (p: Pass) => {
  const end = p.events.findIndex((e) => e.kind === 'relay.end');
  return end >= 0 && p.events.slice(end).some((e) => e.kind === 'figma.arranged');
};

function statuses(p: Pass): Map<string, Status> {
  const out = new Map<string, Status>();
  const tries = new Map<string, number>();
  for (const e of p.events) {
    const step = stepOf(e);
    if (e.kind === 'relay.done') out.set(step, 'done');
    else if (e.kind === 'relay.skipped') out.set(step, 'skipped');
    else if (e.kind === 'relay.unchanged') out.set(step, 'unchanged');
    else if (e.kind === 'relay.failed' && e.data?.resend !== true) {
      tries.set(step, (tries.get(step) ?? 0) + 1);
      if (e.data?.final === true || tries.get(step)! >= TRIES) out.set(step, 'failed');
    }
  }
  return out;
}

/** Every step of the pass in order. Template and audit steps go in where the file needs them. */
function planOf({ store, run, config }: Relay, p: Pass): string[] {
  const audit = auditSteps(store, run.id);
  if (p.opts.audit) return audit;
  const steps = organizeSteps(loadBlueprint(store, run.id, config), config.design);
  const check = p.events.find((e) => e.kind === 'template.state' && stepOf(e) === 'template:check')?.data;
  const template = [
    'template:check',
    ...(!check
      ? []
      : check.state === 'untagged'
        ? ['template:tag']
        : lackingPieces(check).map((t) => `template:install:${t}`)),
  ];
  return [
    ...steps.flatMap((s) => [
      ...(s === steps.find((x) => ['kit', 'icons', 'cover'].includes(x)) ? template : []),
      s,
      ...(s === 'kit' ? ['kit-audit'] : []),
    ]),
    ...audit,
  ];
}

/** The first step this one cannot do without that did not finish. */
function blockedBy(step: string, plan: string[], st: Map<string, Status>): string | null {
  const bad = (s: string) => st.get(s) === 'failed' || st.get(s) === 'skipped';
  const kind = step.split(':')[0]!;
  const needs: string[] = step === 'structure' ? [] : ['structure'];
  if (kind === 'bind') needs.push('tokens');
  if (kind === 'kit-audit') needs.push('kit');
  if (kind === 'kit' || kind === 'icons' || kind === 'cover')
    needs.push(
      'template:check',
      'template:tag',
      `template:install:${kind === 'cover' ? 'cover' : 'components'}`,
    );
  if (step.startsWith('template:') && step !== 'template:check') needs.push('template:check');
  const one = needs.find((n) => plan.includes(n) && bad(n));
  if (one) return one;
  // These need at least one of several steps.
  const any =
    kind === 'tokens'
      ? plan.filter((s) => s.startsWith('profile:'))
      : kind === 'swap'
        ? plan.filter((s) => s === 'kit' || s === 'components')
        : [];
  return any.length && any.every(bad) ? any[0]! : null;
}

/** The pages each step fills. Claude sees which are still empty, so no step looks optional. */
const FILLS: Record<string, string[]> = {
  tokens: ['Design tokens'],
  kit: ['Components'],
  components: ['Components'],
  sitemap: ['Site map'],
  flows: ['Flows'],
  cover: ['Cover', 'Read me'],
};
const emptyPages = (steps: string[]) => [...new Set(steps.flatMap((s) => FILLS[s] ?? []))];

export type Next =
  | ({ left: number; stillEmpty: string[] } & (
      { steps: string[]; calls: string[] } | { step: string; pieces: number; print: string }
    ))
  | {
      finished: true;
      done: number;
      unchanged: number;
      failed: Array<{ step: string; code: string }>;
      skipped: Array<{ step: string; code: string }>;
      /** The check of the real file; null when it could not run. */
      audit: { passed: number; of: number; problems: number } | null;
    };

const codeOf = (e: unknown): ErrorCode => (isAppError(e) ? e.code : 'LMC-ORG-006');
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/**
 * Works out what Figma should run next and saves those scripts. Steps that failed for good, and steps that need them,
 * are left out; everything else still runs. Safe to call again at any time: it gives unanswered steps again.
 */
export function advance(r: Relay): Next {
  const { store, run, config } = r;
  if (!store.getFigmaNode(run.id, 'page'))
    throw new AppError('LMC-ORG-001', 'run lmcap figma-call setup first');
  let p = currentPass(r);
  if (!p || isStale(p)) {
    startPass(r);
    p = currentPass(r)!;
  }
  const bp = loadBlueprint(store, run.id, config);
  const pieces = piecesMode(r);
  const plan = planOf(r, p);
  const st = statuses(p);
  const layout = bp.layout === 'single' ? 'single' : 'per-area';
  const note = (kind: string, step: string, status: Status, data: object = {}) => {
    store.event(run.id, kind, { step, ...data });
    st.set(step, status);
  };

  const batch: Array<{ step: string; code: string }> = [];
  for (const step of isOver(p) ? [] : plan) {
    if (st.has(step)) continue;
    if (batch.length) {
      // A step joins only when it can run at the same time as the first one.
      const together = organizeBatches(
        [batch[0]!.step, step],
        layout,
        (s) => !s.startsWith('audit:') && !holdsCode(r.store, run.id, s),
      );
      if (pieces || batch.length >= BATCH || together.length > 1) break;
    }
    const need = blockedBy(step, plan, st);
    if (need) {
      note('relay.skipped', step, 'skipped', { code: 'LMC-ORG-007', why: `needs ${need}` });
      continue;
    }
    if (step === 'kit-audit' && st.get('kit') === 'unchanged') {
      note('relay.unchanged', step, 'unchanged');
      continue;
    }
    const again = p.opts.all || (step === 'kit' && p.opts.rebuild);
    const organize = !/^(template|kit-audit|audit)/.test(step);
    if (organize && !again && !changedSteps(store, run.id, config, [step]).length) {
      note('relay.unchanged', step, 'unchanged');
      continue;
    }
    try {
      batch.push({ step, code: scriptOf(r, step, step === 'kit' ? p.opts : {}) });
    } catch (e) {
      // lmcap cannot build this script (no facts, an earlier answer missing): trying again would not help.
      note('relay.skipped', step, 'skipped', { code: codeOf(e), why: whyOf(e) });
    }
  }

  if (!batch.length) return finish(r, p, plan, st);
  store.event(run.id, 'relay.batch', { steps: batch.map((b) => b.step) });
  const open = plan.filter((s) => !st.has(s));
  const rest = { left: open.length, stillEmpty: emptyPages(open) };
  const sends = batch.map((b) => send(r, b.step, b.code));
  const first = sends[0]!;
  return 'print' in first
    ? { ...first, ...rest }
    : {
        steps: batch.map((b) => b.step),
        calls: sends.flatMap((s) => ('calls' in s ? s.calls : [])),
        ...rest,
      };
}

function finish(r: Relay, p: Pass, plan: string[], st: Map<string, Status>): Next {
  if (!isOver(p)) r.store.event(r.run.id, 'relay.end');
  const audit = auditOf(r);
  const list = (s: Status) => plan.filter((x) => st.get(x) === s);
  const events = currentPass(r)!.events;
  const withCode = (steps: string[]) =>
    steps.map((step) => ({
      step,
      code: String(events.findLast((e) => stepOf(e) === step && e.data?.code)?.data?.code ?? 'LMC-ORG-006'),
    }));
  return {
    finished: true,
    done: list('done').length,
    unchanged: list('unchanged').length,
    failed: withCode(list('failed')),
    skipped: withCode(list('skipped')),
    audit: audit && { passed: audit.passed, of: audit.of, problems: audit.of - audit.passed },
  };
}

/** The check of the file as it is now, or null: never run, not finished, or older than the last change. */
export function auditOf(r: Relay): Audit | null {
  const { store, run, config } = r;
  const p = currentPass(r);
  if (!p || isStale(p)) return null;
  const last = new Map(
    p.events.filter((e) => e.kind === 'audit.part').map((e) => [stepOf(e), e.data!.part as AuditPart]),
  );
  const parts = auditSteps(store, run.id).map((s) => last.get(s));
  if (parts.some((x) => !x)) return null;
  const bp = loadBlueprint(store, run.id, config);
  return verdictOf(parts as AuditPart[], { store, runId: run.id, config, bp });
}

/** Steps still to run in a pass that stopped halfway, and the pages that are empty because of it. */
export function openSteps(r: Relay): { left: number; stillEmpty: string[] } | null {
  const p = buildPass(r);
  if (!p || isOver(p)) return null;
  const st = statuses(p);
  const open = planOf(r, p).filter((s) => !st.has(s));
  return { left: open.length, stillEmpty: emptyPages(open) };
}

/** Steps of the last pass that did not finish, for the report. */
export function unfinishedSteps(r: Relay): Array<{ step: string; code: string }> {
  const p = buildPass(r);
  if (!p) return [];
  const st = statuses(p);
  return p.events.flatMap((e) => {
    const step = stepOf(e);
    if (e.kind !== 'relay.failed' && e.kind !== 'relay.skipped') return [];
    if (st.get(step) !== 'failed' && st.get(step) !== 'skipped') return [];
    st.delete(step);
    return [{ step, code: String(e.data?.code) }];
  });
}

// ── answers ──────────────────────────────────────────────────────────────
export type Answer = { ok: true; value: unknown } | { ok: false; error: string };

/** Figma refused the call because the account's limit is reached. A refusal is short; long answers only mention it. */
export const isLimit = (text: string) =>
  text.length < 1000 && /call limit|rate.?limit|too many requests|quota/i.test(text);

export function stopForLimit({ store, run }: Pick<Relay, 'store' | 'run'>): Record<string, unknown> {
  store.event(run.id, 'figma.limited');
  return { lmcap: 'stop', code: 'LMC-FIG-006', message: new AppError('LMC-FIG-006').message };
}

/** A Figma error often carries the code a script threw; keep it when lmcap knows it. */
function figmaError(text: string): AppError {
  const code = /LMC-[A-Z]{3}-\d{3}/.exec(text)?.[0];
  return new AppError(code && code in ERROR_CODES ? (code as ErrorCode) : 'LMC-ORG-006', text.slice(0, 160));
}

/** Answers of the last batch that have not come yet. */
function waiting(p: Pass): string[] {
  const at = p.events.findLastIndex((e) => e.kind === 'relay.batch');
  if (at < 0) return [];
  const after = p.events.slice(at + 1);
  return (p.events[at]!.data!.steps as string[]).filter(
    (s) => !after.some((e) => stepOf(e) === s && /^relay\.(done|failed)$/.test(e.kind)),
  );
}

/** Exactly one of several answers arriving at once hands out the next batch. */
function claimNext(r: Relay): boolean {
  return r.store.tx(() => {
    const p = currentPass(r);
    if (!p || waiting(p).length) return false;
    const batch = p.events.findLastIndex((e) => e.kind === 'relay.batch');
    if (p.events.slice(batch + 1).some((e) => e.kind === 'relay.claimed')) return false;
    r.store.event(r.run.id, 'relay.claimed');
    return true;
  });
}

/**
 * Records one step's answer and says what comes next, in one small object: what Claude reads instead of the answer.
 * `part`/`total` are for scripts that needed several calls.
 */
export function settle(
  r: Relay,
  step: string,
  answer: Answer,
  at: { part: number; total: number } = { part: 1, total: 1 },
): Record<string, unknown> {
  const { store, run } = r;
  if (!answer.ok && isLimit(answer.error)) return stopForLimit(r);
  const value = answer.ok ? (answer.value as Record<string, unknown> | null) : null;

  const bad = value?.lmcapPieces;
  if (Array.isArray(bad)) {
    const pieces = bad.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    return {
      lmcap: 'resend',
      step,
      pieces,
      print: `lmcap figma-piece --run ${run.id} --step ${step}${pieces.length ? ` --pieces ${pieces.join(',')}` : ''}`,
    };
  }
  if (answer.ok && at.part < at.total && value?.stashed === at.part) {
    unstage(run.id, step, at.part);
    return { lmcap: 'recorded', step, part: at.part, calls: [callFor(run.id, step, at.part + 1, at.total)] };
  }

  let result: Record<string, unknown> | null = null;
  let error: unknown = null;
  try {
    if (!answer.ok) throw figmaError(answer.error);
    result = recordAnswer(r, step, answer.value);
  } catch (e) {
    error = e;
  }
  for (let part = 1; part <= at.total; part++) unstage(run.id, step, part);
  unstage(run.id, step, 'all');

  const code = error ? codeOf(error) : null;
  // The file lost the step's code: nothing ran, and the next script carries it again. That is not a failed try.
  const resend = code === 'LMC-ORG-005';
  // The kit is in use on screens: only the user can decide that.
  const final = code === 'LMC-ORG-004';
  const head = error
    ? { lmcap: 'failed', step, code, why: ERROR_CODES[code!] }
    : { lmcap: 'recorded', step, result };

  if (isSingle(step)) {
    if (!error) return head;
    store.event(run.id, 'relay.failed', { step, code, why: whyOf(error) });
    const events = store.listEvents(run.id);
    const asked = events.findLastIndex((e) => e.kind === 'relay.asked' && stepOf(e) === step);
    const tries = events.slice(asked + 1).filter((e) => e.kind === 'relay.failed' && stepOf(e) === step);
    return tries.length < TRIES ? { ...head, ...send(r, step, scriptOf(r, step)) } : { ...head, stop: true };
  }

  store.event(run.id, error ? 'relay.failed' : 'relay.done', {
    step,
    ...(error ? { code, why: whyOf(error), ...(final ? { final } : {}), ...(resend ? { resend } : {}) } : {}),
  });
  if (!claimNext(r)) {
    const others = waiting(currentPass(r) ?? { events: [], opts: {} });
    return others.length ? { ...head, waitingFor: others } : head;
  }
  return { ...head, ...advance(r) };
}

/** The whole script saved for a step in pieces mode. */
export function wholeScript(runId: string, step: string): string {
  const code = stagedWhole(runId, step);
  if (!code) throw new AppError('LMC-ORG-003', step.slice(0, 40));
  return code;
}
