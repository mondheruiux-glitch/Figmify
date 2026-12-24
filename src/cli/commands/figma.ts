import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { arrangeData, renderScript, setupData } from '../../figma/organizer.js';
import { scriptPart, splitCount } from '../../figma/split.js';
import { kitAuditData } from '../../figma/design-data.js';
import { DEFAULT_INSTALL, templateData, type TreeName } from '../../figma/template-data.js';
import { shortHash } from '../../util.js';
import { emit } from '../output.js';
import { organizeScript } from './organize.js';
import { openRun } from '../run-context.js';

export async function figmaScript(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      ids: { type: 'string' },
      step: { type: 'string' },
      steps: { type: 'string' },
      part: { type: 'string' },
      offset: { type: 'string' },
      rebuild: { type: 'boolean' },
      force: { type: 'boolean' },
      'with-code': { type: 'boolean' },
      install: { type: 'boolean' },
      tag: { type: 'boolean' },
      only: { type: 'string' },
      url: { type: 'string' },
    },
    allowPositionals: true,
    strict: true,
  });
  // Before any scan there is no run yet: the file check needs only the site's host.
  if (positionals[0] === 'probe-file') {
    if (!values.url) throw new AppError('LMC-RUN-002', 'probe-file needs --url <site>');
    process.stdout.write(
      renderScript('figma/probe-file.js', {
        host: new URL(values.url).host,
        nonce: shortHash(randomUUID()),
      }) + '\n',
    );
    return;
  }
  const { store, run, config } = openRun(values.run);
  try {
    const mode = positionals[0];
    let code: string;
    if (mode === 'setup')
      code = renderScript('figma/organize.js', setupData(run, store.listRoutes(run.id, 'keep'), store));
    else if (mode === 'template')
      code = renderScript(
        'figma/template-install.js',
        templateData(
          values.install ? 'install' : values.tag ? 'tag' : 'check',
          // one piece per call keeps each script small enough to send without mistakes
          values.only ? (values.only.split(',') as TreeName[]) : DEFAULT_INSTALL.slice(0, 1),
        ),
      );
    else if (mode === 'kit-audit')
      code = renderScript('figma/kit-audit.js', kitAuditData(store, run.id, config));
    else if (mode === 'arrange') code = renderScript('figma/organize.js', arrangeData(store, run.id, config));
    else if (mode === 'inspect') {
      const ids = values.ids
        ? values.ids.split(',')
        : store
            .listJobs(run.id)
            .filter((j) => j.status === 'completed' && j.nodeId)
            .map((j) => j.nodeId!);
      // 50 frames a script keeps each call fast; --offset 50, 100 ... checks the rest.
      const from = Number(values.offset ?? 0);
      code = renderScript('figma/inspect.js', ids.slice(from, from + 50), '__IDS__');
    } else if (mode === 'organize' && values.steps) {
      // Several scripts in one Bash call, so none needs a separate read. Each follows a `//==== step ====` line.
      const opts = {
        rebuild: values.rebuild === true,
        force: values.force === true,
        withCode: values['with-code'] === true,
      };
      const parts = values.steps.split(',').map((st) => {
        const script = organizeScript(store, run.id, config, st, opts);
        if (splitCount(script) > 1)
          throw new AppError(
            'LMC-ORG-002',
            `step ${st} is ${script.length} characters, over the use_figma limit: run it alone with --part`,
          );
        return `//==== step ${st} ====\n${script}`;
      });
      process.stdout.write(parts.join('\n') + '\n');
      return;
    } else if (mode === 'organize') {
      if (!values.step) throw new AppError('LMC-RUN-002', 'organize needs --step (see lmcap organize-plan)');
      code = organizeScript(store, run.id, config, values.step, {
        rebuild: values.rebuild === true,
        force: values.force === true,
        withCode: values['with-code'] === true,
      });
    } else
      throw new AppError(
        'LMC-RUN-002',
        'mode must be probe-file, setup, arrange, inspect, organize, kit-audit or template',
      );
    // A script over use_figma's size limit comes in parts (--part 1..K): the early parts only carry its data.
    if (splitCount(code) > 1 && values.part === undefined)
      throw new AppError(
        'LMC-ORG-002',
        `this script is ${code.length} characters, over the use_figma limit: run it in parts, --part 1 to --part ${splitCount(code)}, one after another`,
      );
    if (values.part !== undefined) code = scriptPart(code, Number(values.part));
    process.stdout.write(code + '\n'); // raw code: Claude passes it to use_figma unchanged
  } finally {
    store.close();
  }
}

/** The "for claude" page: what the check, tag or install script found or did. */
export async function figmaTemplate(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, json: { type: 'string' } },
    strict: true,
  });
  const r = z
    .object({
      state: z.enum(['present', 'installed', 'tagged', 'untagged', 'missing', 'corrupt']),
      pieces: z.number().optional(),
      tagged: z.number().optional(),
      version: z.string().optional(),
      has: z.array(z.string().max(20)).max(8).optional(),
      built: z.array(z.string().max(20)).max(8).optional(),
      skipped: z.array(z.string().max(20)).max(8).optional(),
    })
    .parse(JSON.parse(values.json ?? '{}'));
  const { store, run } = openRun(values.run);
  try {
    store.event(run.id, 'template.state', r);
    // The pieces the file has now; anything a run uses that is still missing is installed one piece per call.
    const has = new Set([...(r.has ?? []), ...(r.built ?? []), ...(r.skipped ?? [])]);
    const lacking = DEFAULT_INSTALL.filter((t) => !has.has(t));
    const next =
      r.state === 'untagged'
        ? 'lmcap figma-script template --tag'
        : r.state === 'corrupt'
          ? 'the script arrived damaged and built nothing: send the same script again'
          : r.state === 'tagged'
            ? null
            : lacking.length
              ? `lmcap figma-script template --install --only ${lacking[0]}`
              : null;
    emit({ state: r.state, ready: next === null, next });
  } finally {
    store.close();
  }
}

const Count = z.number().int().min(0);
const AuditResult = z.object({
  components: Count,
  sets: Count,
  instancesEditable: Count,
  defaultNames: Count,
  absolute: Count,
  clipped: Count,
  duplicates: Count,
  overlaps: Count,
  contrastFails: Count,
  missingDocs: Count,
  lists: z.record(z.string(), z.array(z.string().max(80)).max(20)).optional(),
  fidelity: z.object({
    checked: Count,
    off: z
      .array(
        z.object({
          set: z.string().max(40),
          variant: z.string().max(40),
          field: z.string().max(12),
          figma: z.string().max(12),
          site: z.string().max(12),
        }),
      )
      .max(20),
  }),
});

/** Records the result of `figma-script kit-audit`. ok: no default names, clipping, overlaps, missing docs or duplicates. */
export async function kitAudited(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, json: { type: 'string' } },
    strict: true,
  });
  const r = AuditResult.safeParse(JSON.parse(values.json ?? '{}'));
  if (!r.success) throw new AppError('LMC-FIG-004', 'the kit-audit result is not in the expected shape');
  const { store, run } = openRun(values.run);
  try {
    const a = r.data;
    const problems = (['defaultNames', 'clipped', 'overlaps', 'missingDocs', 'duplicates'] as const)
      .filter((k) => a[k] > 0)
      .map((k) => `${k}: ${a[k]}`);
    store.event(run.id, 'kit.audit', a);
    emit({
      ok: problems.length === 0,
      problems,
      notes: {
        absolute: a.absolute,
        contrastFails: a.contrastFails,
        fidelityOff: a.fidelity.off.length,
        fidelityChecked: a.fidelity.checked,
      },
    });
  } finally {
    store.close();
  }
}

const SetupResult = z.object({
  pageId: z.string().regex(/^\d+:\d+$/),
  sections: z.record(z.string(), z.string().regex(/^\d+:\d+$/)),
});

export async function figmaBind(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, json: { type: 'string' } },
    strict: true,
  });
  const parsed = SetupResult.safeParse(JSON.parse(values.json ?? '{}'));
  if (!parsed.success) throw new AppError('LMC-FIG-004', 'the setup result is not in the expected shape');
  const { store, run } = openRun(values.run);
  try {
    store.tx(() => {
      store.setFigmaNode(run.id, 'page', parsed.data.pageId);
      for (const [key, id] of Object.entries(parsed.data.sections)) store.setFigmaNode(run.id, key, id);
    });
    emit({ bound: Object.keys(parsed.data.sections).length + 1 });
  } finally {
    store.close();
  }
}

export async function figmaArranged(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, json: { type: 'string' } },
    strict: true,
  });
  const report = z
    .object({
      arranged: z.number(),
      byWidth: z.number(),
      missing: z.array(z.string()),
      orphans: z.array(z.string()),
      replaced: z.array(z.string()).default([]),
    })
    .parse(JSON.parse(values.json ?? '{}'));
  const { store, run } = openRun(values.run);
  try {
    store.event(run.id, 'figma.arranged', report);
    emit({
      arranged: report.arranged,
      missing: report.missing.length,
      orphans: report.orphans.length,
      replaced: report.replaced.length,
    });
  } finally {
    store.close();
  }
}
