import type { Page } from 'playwright';
import { AppError } from '../errors.js';
import type { Scope } from '../url/scope.js';
import type { Step } from './manifest.js';
import { readWizardStep, type WizardField, type WizardStep } from './page-wizard.js';
import { replaySteps } from './replay.js';
import { ADVANCE_TEXT, SENSITIVE_FIELD } from './safety.js';

export interface WizardScreen {
  name: string;
  steps: Step[];
}
export interface WizardResult {
  screens: WizardScreen[];
  /** Where a walk ended early or left something out, in plain words. */
  notes: string[];
}

const MAX_STEPS = 12;
const MAX_BRANCHES = 3;
const PATTERNS = { advance: ADVANCE_TEXT.source, sensitive: SENSITIVE_FIELD.source };

const DEMO_TEXT =
  'This is demo text used to preview the next screen. It is long enough to pass a usual minimum length, ' +
  'and it describes nothing real. Replace it with real content when you design the product.';

export function demoValue(field: WizardField, now = new Date(), dates = 0): string {
  if (field.kind === 'email') return 'demo@example.com';
  if (field.kind === 'tel') return '07700900123';
  if (field.kind === 'url') return 'https://example.com';
  if (field.kind === 'number') return '1000';
  if (field.kind === 'date') {
    const day = new Date(now.getTime() + (30 + dates * 30) * 86_400_000);
    return day.toISOString().slice(0, 10);
  }
  if (field.kind === 'textarea') return DEMO_TEXT;
  if (field.kind === 'select') return field.option;
  if (/e-?mail/i.test(field.hint)) return 'demo@example.com';
  if (/name/i.test(field.hint) && !/charity|project|company|campaign/i.test(field.hint)) return 'Alex Sample';
  return 'Demo title for testing';
}

/** The steps that answer what is on screen; `pick` chooses the option of the first unanswered group. */
export function answersFor(step: WizardStep, pick: number): Step[] {
  const out: Step[] = [];
  step.groups.forEach((g, i) => {
    const option = g.options[i === 0 ? Math.min(pick, g.options.length - 1) : 0];
    if (option) out.push({ choose: { css: option.css } });
  });
  for (const css of step.checks) out.push({ choose: { css } });
  let dates = 0;
  for (const f of step.fields) {
    const value = demoValue(f, new Date(), f.kind === 'date' ? dates++ : 0);
    out.push(
      f.kind === 'select'
        ? { select: { target: { css: f.css }, value } }
        : { fill: { target: { css: f.css }, value } },
    );
  }
  for (const css of step.files) out.push({ upload: { css } });
  return out;
}

/**
 * Walks a multi-step form from its first screen: answer, continue, keep every new screen.
 * `load` opens a fresh page on the route; each branch of the first choice starts over.
 */
export async function walkWizard(load: () => Promise<Page>, scope: Scope): Promise<WizardResult> {
  const screens: WizardScreen[] = [];
  const notes = new Set<string>();
  const seen = new Set<string>();
  let branches = 1;

  for (let branch = 0; branch < branches; branch++) {
    const page = await load();
    try {
      const read = () => page.evaluate(readWizardStep, PATTERNS);
      let state = await read();
      if (!state.advance) break;
      if (branch === 0) {
        branches = Math.min(MAX_BRANCHES, Math.max(1, state.groups[0]?.options.length ?? 1));
        seen.add(state.signature);
      }
      const steps: Step[] = [];
      const run = async (more: Step[]) => {
        await replaySteps(page, more, { scope, trusted: false });
        steps.push(...more);
      };
      for (let depth = 0; depth < MAX_STEPS; depth++) {
        const where = state.heading || `step ${depth + 1}`;
        if (state.sensitive.length)
          notes.add(`"${where}": left empty on purpose: ${state.sensitive.join(', ')}`);
        // Answering can reveal more questions, so look again up to three times.
        for (let round = 0; round < 3; round++) {
          // Only the very first question decides the branch; follow-up questions take their first answer.
          const answers = answersFor(state, depth === 0 && round === 0 ? branch : 0);
          if (!answers.length) break;
          await run(answers);
          state = await read();
        }
        const advance = state.advance;
        if (!advance) {
          notes.add(
            `stopped at "${where}": no Continue button (a publish, pay or submit step is never pressed)`,
          );
          break;
        }
        if (advance.disabled) {
          notes.add(`stopped at "${where}": Continue stays disabled with demo answers`);
          break;
        }
        const before = state.signature;
        const path = new URL(page.url()).pathname;
        const moved: Step[] = [
          { advance: { css: advance.css }, as: advance.name.replace(/\s+/g, ' ').trim().slice(0, 60) },
          { wait: 500 },
        ];
        await replaySteps(page, moved, { scope, trusted: false });
        steps.push(...moved);
        state = await read();
        // A new #hash is still this form; a new path means the form is behind us.
        if (new URL(page.url()).pathname !== path) break;
        if (state.signature === before) {
          notes.add(`stopped at "${where}": demo answers were not accepted`);
          break;
        }
        if (!seen.has(state.signature)) {
          seen.add(state.signature);
          const label = state.heading || `step ${depth + 2}`;
          screens.push({ name: `Step ${depth + 2}: ${label}`.slice(0, 60), steps: [...steps] });
        }
        if (state.signIn) {
          notes.add(`stopped at "${state.heading || where}": sign-in needed (run lmcap login)`);
          break;
        }
      }
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      notes.add(`a step could not be completed (${e.code})`);
    } finally {
      await page.close().catch(() => {});
    }
  }
  return { screens, notes: [...notes] };
}
