import { transformSync } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { pkgPath } from '../root.js';
import { routeName, jobLabel } from '../cli/run-context.js';
import type { RunConfig } from '../config/schema.js';
import type { RouteRow, RunRow, Store } from '../store/db.js';
import { ORGANIZE } from './organize-data.js';
import { routePath } from '../url/normalize.js';

const LAYOUT = { gap: 200, emptyWidth: 1600, emptyHeight: 400 };

export function setupData(run: RunRow, routes: RouteRow[], store?: Store) {
  const known: Record<string, string> = {};
  for (const r of routes) {
    const id = store?.getFigmaNode(run.id, `section:${r.id}`);
    if (id) known[`section:${r.id}`] = id;
  }
  return {
    mode: 'setup' as const,
    runId: run.id,
    pageName: `LMCAP · ${new URL(run.startUrl).host} · ${run.createdAt.slice(0, 10)}`,
    ...LAYOUT,
    known,
    sections: routes.map((r) => ({
      key: `section:${r.id}`,
      name: `${routeName(r)} — ${routePath(r.canonical)}`.slice(0, 120),
    })),
  };
}

export function arrangeData(store: Store, runId: string, config: RunConfig) {
  const run = store.getRun(runId);
  const routes = store.listRoutes(runId, 'keep');
  const vps = new Map(config.viewports.map((v, i) => [v.id, { v, col: i }]));
  const frames = [];
  for (const j of store.listJobs(runId)) {
    if (j.status !== 'completed') continue;
    const route = store.getRoute(j.routeId);
    const sectionId = store.getFigmaNode(runId, `section:${route.id}`);
    const vp = vps.get(j.viewportId);
    if (!sectionId || !vp) continue;
    const routeStates = store.listStates(runId, j.routeId);
    const states = [
      '',
      ...routeStates.map((s) => s.key),
      ...store
        .listJobs(runId)
        .filter(
          (x) => x.routeId === j.routeId && x.stateKey && !routeStates.some((s) => s.key === x.stateKey),
        )
        .map((x) => x.stateKey),
    ];
    const uniqueStates = [...new Set(states)];
    const stateLabel = (j.stateKey && routeStates.find((s) => s.key === j.stateKey)?.name) || j.stateKey;
    frames.push({
      jobId: j.id,
      sectionId,
      nodeId: j.nodeId,
      width: vp.v.width,
      name: jobLabel(route, vp.v, stateLabel),
      col: vp.col,
      row: uniqueStates.indexOf(j.stateKey),
    });
  }
  return {
    mode: 'arrange' as const,
    runId,
    pageName: setupData(run, routes).pageName,
    ...LAYOUT,
    leftInset: config.organize.specCards ? ORGANIZE.specWidth + LAYOUT.gap : 0,
    sectionOrder: routes.map((r) => `section:${r.id}`),
    frames,
  };
}

/** Insert JSON with a replacer function so `$` sequences in data are never interpreted. */
const DATA_DECL = (token: string) => `const DATA = ${token};`;

/**
 * The script for one step: the template with its data. The engine (everything after the DATA line) is minified:
 * it is about half of every script and Claude writes all of it out as the `use_figma` argument. The DATA line stays
 * a line of its own, exactly `const DATA = <json>;`, because `--part` splits scripts by it.
 */
/**
 * A template's text. A long one is a folder of parts instead of one file (`figma/kit/` for `figma/kit.js`):
 * the parts are joined in name order into one script, so they share one scope and cannot import each other.
 */
function readTemplate(templatePath: string): string {
  const folder = pkgPath(templatePath.replace(/\.js$/, ''));
  const text = existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => f.endsWith('.js'))
        .sort()
        .map((f) => readFileSync(`${folder}/${f}`, 'utf8'))
        .join('')
    : readFileSync(pkgPath(templatePath), 'utf8');
  // `// @include stack` puts `figma/lib/stack.js` there: functions that several scripts share.
  return text.replace(/^\/\/ @include (\w+)$/gm, (_, name: string) =>
    readFileSync(pkgPath(`figma/lib/${name}.js`), 'utf8'),
  );
}

/** The minified engine of a template: `async function __m(){…}`, and a short hash that names it in the file. */
const engines = new Map<string, { code: string; hash: string }>();
export function engineOf(templatePath: string, token = '__DATA__'): { code: string; hash: string } | null {
  const template = readTemplate(templatePath);
  if (!template.includes(token)) throw new Error(`${templatePath} has no ${token}`);
  const decl = DATA_DECL(token);
  if (!template.includes(decl)) return null;
  const engine = template.replace(decl, '');
  const hit = engines.get(engine);
  if (hit) return hit;
  // Top-level `return` and `await` are legal in use_figma but not in a module: minify the body as a function.
  const code = transformSync(`async function __m(){\n${engine}\n}`, {
    minify: true,
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
  }).code.trim();
  const out = { code, hash: createHash('sha1').update(code).digest('hex').slice(0, 10) };
  engines.set(engine, out);
  return out;
}

/**
 * The script for one step: the template with its data. The engine (everything after the DATA line) is minified:
 * it is about half of every script and Claude writes all of it out as the `use_figma` argument. The DATA line stays
 * a line of its own, exactly `const DATA = <json>;`, because `--part` splits scripts by it.
 */
export function renderScript(templatePath: string, data: unknown, token = '__DATA__'): string {
  const e = engineOf(templatePath, token);
  if (!e) return readTemplate(templatePath).replace(token, () => JSON.stringify(data));
  return `const DATA = ${JSON.stringify(data)};\n${e.code}\nreturn await __m();`;
}

/** Key of a stored engine in the file's shared plugin data (namespace `lmcap`). */
export const codeKey = (hash: string) => `code:${hash}`;

/**
 * An organize step's script. The first time, it carries its engine and stores it in the file; once the file holds
 * that engine (`cached`), the script carries only its data and a loader that rebuilds the engine from the file.
 * A loader that finds no engine (the file was reverted, or another file) returns `{ lmcapMissingCode }` and changes
 * nothing; `figma-organized` then asks for the full script.
 */
export function renderStep(
  templatePath: string,
  data: unknown,
  cached: boolean,
): { code: string; hash: string } {
  const e = engineOf(templatePath)!;
  const decl = `const DATA = ${JSON.stringify(data)};`;
  const key = JSON.stringify(codeKey(e.hash));
  if (!cached)
    return {
      hash: e.hash,
      code: `${decl}\n${e.code}\nfigma.root.setSharedPluginData('lmcap', ${key}, __m.toString());\nreturn await __m();`,
    };
  return {
    hash: e.hash,
    code: `${decl}\nconst __c = figma.root.getSharedPluginData('lmcap', ${key});\nif (!__c) return { lmcapMissingCode: ${JSON.stringify(e.hash)} };\nreturn await new Function('DATA', 'return (' + __c + '\\n)();')(DATA);`,
  };
}
