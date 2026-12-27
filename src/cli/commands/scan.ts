import { RunConfigSchema } from '../../config/schema.js';
import { siblingLogins } from '../../capture/sibling-logins.js';
import { changedOptions } from '../../config/changed-options.js';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import picomatch from 'picomatch';
import { BrowserPool } from '../../browser/pool.js';
import { authFileFor } from '../../capture/session.js';
import { AppError } from '../../errors.js';
import { applyPreset, buildRunConfig } from '../../config/load.js';
import { discover, discoverOptionsFrom } from '../../discover/crawler.js';
import { endpointPrefix, loadContract } from '../../figma/contract.js';
import { noteReason } from '../../structure/coverage.js';
import { exploreAuth, exploreStates, exploreWizard, type SharedState } from '../../interactions/explorer.js';
import { loadInteractionManifest, type Step } from '../../interactions/manifest.js';
import { log } from '../../log.js';
import { paths } from '../../paths.js';
import { planJobs, planStateJobs, unchangedRoutes } from '../../plan.js';
import { planResponsive } from '../../responsive/planner.js';
import { Store } from '../../store/db.js';
import type { Edge } from '../../structure/types.js';
import { persistStructureFacts } from '../../structure/persist.js';
import { scopeFromConfig } from '../../url/scope.js';
import { shortHash } from '../../util.js';
import { emit, progress } from '../output.js';

/** Whether a run's scan got to its end. Runs from before `scan.started` existed count when they have jobs. */
export function scanComplete(store: Store, runId: string): boolean {
  if (store.listEvents(runId, 'scan.done').length) return true;
  return !store.listEvents(runId, 'scan.started').length && store.progress(runId).total > 0;
}

export async function scan(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      figma: { type: 'string' },
      authorized: { type: 'boolean', default: false },
      viewports: { type: 'string' },
      'max-pages': { type: 'string' },
      'max-depth': { type: 'string' },
      include: { type: 'string', multiple: true },
      exclude: { type: 'string', multiple: true },
      batch: { type: 'string' },
      headed: { type: 'boolean', default: false },
      config: { type: 'string' },
      fresh: { type: 'boolean', default: false },
      'changed-since': { type: 'string' },
      preset: { type: 'string' },
    },
    strict: true,
  });
  if (!values.url || !values.figma) throw new Error('usage: lmcap scan --url U --figma F --authorized');
  const cfgPath = values.config ?? 'lmcap.config.json';
  const fileConfig = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};
  const authFile = authFileFor(paths(), values.url);
  if (!fileConfig.auth && existsSync(authFile)) {
    const meta = existsSync(authFile.replace(/\.json$/, '.meta.json'))
      ? JSON.parse(readFileSync(authFile.replace(/\.json$/, '.meta.json'), 'utf8'))
      : {};
    fileConfig.auth = { storageStatePath: authFile, ...meta };
  }
  // Everything by default: states, form steps, sign-in views, design tokens and all three sizes.
  // `--preset basic` captures only the pages themselves.
  const preset = values.preset === 'basic' ? undefined : (values.preset ?? 'handoff');
  const merged = applyPreset(fileConfig, preset);
  const viewports =
    values.viewports ?? (preset === 'handoff' && !fileConfig.viewports ? 'desktop,tablet,mobile' : undefined);
  const config = buildRunConfig(
    {
      url: values.url,
      figma: values.figma,
      authorized: values.authorized,
      headed: values.headed,
      ...(viewports ? { viewports } : {}),
      ...(values['max-pages'] ? { maxPages: values['max-pages'] } : {}),
      ...(values['max-depth'] ? { maxDepth: values['max-depth'] } : {}),
      ...(values.include ? { include: values.include } : {}),
      ...(values.exclude ? { exclude: values.exclude } : {}),
      ...(values.batch ? { batch: values.batch } : {}),
    },
    merged,
  );
  const manifest = config.interactions.manifestPath
    ? loadInteractionManifest(config.interactions.manifestPath)
    : null;
  if (manifest) {
    config.discovery.extraRoutes = [...new Set([...config.discovery.extraRoutes, ...manifest.routes])];
    config.readySelectors = { ...config.readySelectors, ...manifest.readySelectors };
  }
  const others = config.auth ? [] : siblingLogins(paths().auth, config.startUrl);
  // Part of the printed result: progress lines reach a terminal only, never Claude.
  const loginHint = others.length
    ? `A login is saved for ${others.join(', ')} but not for this host. If it covers this site, run: ` +
      `lmcap login --url https://${others[0]!.split('_')[0]} --site ${new URL(config.startUrl).origin}`
    : null;
  const contract = loadContract();
  const store = new Store(paths().db);
  const active = values.fresh ? undefined : store.findActiveRun(config.startUrl, config.figma.fileKey);
  // A scan that was killed left a run without its full plan: resuming it would call an empty run finished.
  const existing = active && scanComplete(store, active.id) ? active : undefined;
  if (existing) {
    if (existing.status === 'paused-auth') store.setRunStatus(existing.id, 'active');
    const requeued = store.resumeRun(existing.id);
    const ignored = changedOptions(RunConfigSchema.parse(existing.config), config);
    emit({
      run: existing.id,
      resumed: true,
      requeued,
      progress: store.progress(existing.id),
      ...(ignored.length
        ? {
            ignored,
            hint: 'the unfinished run keeps its own options; run scan again with --fresh to use the new ones',
          }
        : {}),
    });
    store.close();
    return;
  }
  const run = store.createRun({
    startUrl: config.startUrl,
    fileKey: config.figma.fileKey,
    fileUrl: config.figma.fileUrl,
    config,
  });
  store.event(run.id, 'scan.started');
  const pool = new BrowserPool({
    headed: config.run.headed,
    navTimeoutMs: config.run.navTimeoutMs,
    actionTimeoutMs: 10_000,
    ...(config.auth ? { storageStatePath: config.auth.storageStatePath } : {}),
    guard: {
      scope: scopeFromConfig(config),
      mutationGuard: config.guard.mutationGuard,
      allowPost: config.guard.allowPost,
      figmaEndpointPrefix: endpointPrefix(contract),
      blockTrackers: true,
    },
  });
  try {
    const result = await discover(pool, discoverOptionsFrom(config, scopeFromConfig(config)), {
      onPage: (r, n) =>
        progress(`[discover ${n}] ${r.skipReason ? '·' : '✓'} ${new URL(r.canonical).pathname}`),
      onClick: (e) => log('info', 'probe.click', { ms: e.ms, outcome: e.outcome }),
    });
    store.tx(() => {
      for (const r of result.routes) {
        const row = store.upsertRoute(run.id, {
          canonical: r.canonical,
          fetchUrl: r.fetchUrl,
          depth: r.depth,
          source: r.source,
          template: r.template,
          ord: r.ord,
        });
        store.updateRoute(row.id, {
          title: r.source === '404' ? 'Not found' : (r.title ?? null),
          source: r.source,
          hidden: r.hidden ?? false,
          httpStatus: r.status || null,
          structureHash: r.structureHash ?? null,
          textHash: r.textHash ?? null,
          simhash: r.simhash ?? null,
          status: r.skipReason ? 'skipped' : 'keep',
          skipReason: r.skipReason ?? null,
          duplicateOf: r.duplicateOf ?? null,
        });
      }
      const idOf = new Map(store.listRoutes(run.id).map((x) => [x.canonical, x.id]));
      for (const r of result.routes) {
        const id = idOf.get(r.canonical);
        const via = (r.via ?? []).flatMap((v) => {
          const route = idOf.get(v.route);
          return route ? [{ ...v, route }] : [];
        });
        if (id && via.length) store.updateRoute(id, { via });
      }
      const facts = persistStructureFacts(store, run.id, result.routes, config.scope.hashRouting);
      // Click edges: the control that led from one page to another, so the site map and flows see them.
      const clickEdges: Edge[] = [];
      for (const e of result.clickEdges) {
        const from = idOf.get(e.from);
        const to = idOf.get(e.to);
        if (!from || !to || from === to) continue;
        const region =
          (['header', 'nav', 'footer', 'aside', 'main'] as const).find((x) => x === e.region) ?? 'body';
        clickEdges.push({
          from,
          to,
          region,
          cta: region === 'main',
          n: 1,
          trigger: e.label.slice(0, 60),
          triggerKey: e.key.slice(0, 300),
          kind: 'click',
        });
      }
      store.addLinks(run.id, clickEdges);
      for (const c of result.coverage) store.setCoverage(run.id, c);
      for (const r of result.routes) {
        if (r.skipReason || !r.hidden) continue;
        store.setCoverage(run.id, {
          key: `hidden:${r.canonical}`,
          label: new URL(r.canonical).pathname,
          status: 'captured',
          reason: '',
          detail: { source: r.source },
        });
      }
      store.event(run.id, 'discovery.done', {
        edges: facts.edges,
        visited: result.visited,
        ms: result.ms,
        rejected: result.rejected.length,
        hidden: result.hidden,
        mined: result.mining,
        clicks: result.clicks,
      });
    });
    const ctxReq = await pool.context(config.viewports[0]!, 'discover');
    const responsive = await planResponsive(pool, result.routes, config, {
      cssFetch: async (u) => (await ctxReq.request.get(u, { timeout: 10_000 })).text(),
    });
    for (const [canonical, t] of responsive.thresholds) {
      const row = store.listRoutes(run.id).find((r) => r.canonical === canonical);
      if (row) store.updateRoute(row.id, { breakpoints: t });
    }
    const prevRun =
      values['changed-since'] === 'last'
        ? store.latestCompletedRun(config.startUrl, config.figma.fileKey, run.id)
        : values['changed-since']
          ? store.getRun(values['changed-since'])
          : undefined;
    const unchanged = prevRun
      ? unchangedRoutes(store, prevRun.id, store.listRoutes(run.id, 'keep'))
      : new Map<string, { jobIds: string[]; nodeIds: string[] }>();
    for (const [canonical, info] of unchanged) {
      const row = store.listRoutes(run.id).find((r) => r.canonical === canonical);
      if (row) {
        store.updateRoute(row.id, { status: 'skipped', skipReason: `unchanged-since-${prevRun!.id}` });
        store.event(run.id, 'route.unchanged', { canonical, ...info });
      }
    }
    const { jobs, skipped } = planJobs(store, run.id, config, responsive.skips, new Set(unchanged.keys()));
    const scope = scopeFromConfig(config);
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    const coverage: string[] = [];
    const authSeen = new Set<string>();
    const keep = (
      routeId: string,
      vpId: string,
      name: string,
      steps: Step[],
      source: 'auto' | 'anonymous' = 'auto',
      shared?: SharedState,
    ) => {
      store.upsertState(run.id, routeId, {
        key: `s_${shortHash(name + JSON.stringify(steps) + '[]', 8)}`,
        name,
        viewports: [vpId],
        ready: 'full',
        mocks: [],
        steps,
        source,
        shared: shared ?? null,
      });
    };
    // Screens that need a click and keep the URL: the home page's "Grid" view, a tab that swaps the panel.
    const maxViews = config.interactions.maxStatesPerRoute;
    const viewCount = new Map<string, number>();
    for (const v of result.views) {
      const route = store.listRoutes(run.id, 'keep').find((x) => x.canonical === v.canonical);
      if (!route) continue;
      const n = viewCount.get(route.id) ?? 0;
      if (n >= maxViews) {
        const path = new URL(route.canonical).pathname;
        coverage.push(
          `${path}: view "${v.label.slice(0, 40)}" not captured (over ${maxViews} states per page)`,
        );
        store.setCoverage(run.id, {
          key: `view:${route.id}:${v.textHash.slice(0, 8)}`,
          label: `${path}: ${v.label.slice(0, 40)}`,
          status: 'not-captured',
          reason: 'budget',
          detail: null,
        });
        continue;
      }
      viewCount.set(route.id, n + 1);
      const name = `${v.kind === 'overlay' ? 'Overlay' : 'View'}: ${v.label.slice(0, 40)}`;
      store.upsertState(run.id, route.id, {
        key: `view_${shortHash(v.textHash, 8)}`,
        name,
        viewports: v.viewport ? [v.viewport] : config.viewports.map((x) => x.id),
        ready: 'full',
        mocks: [],
        steps: [{ click: v.locator }],
        source: 'click-view',
      });
      store.setCoverage(run.id, {
        key: `view:${route.id}:${v.textHash.slice(0, 8)}`,
        label: `${new URL(route.canonical).pathname}: ${name}`,
        status: 'captured',
        reason: '',
        detail: { kind: v.kind },
      });
    }
    for (const c of result.coverage) {
      if (c.status === 'captured' || c.reason === 'soft-404') continue;
      if (c.key === 'discover:visit-limit') {
        coverage.push(`${c.label}: not visited (page limit reached, see --max-pages)`);
        continue;
      }
      const why: Record<string, string> = {
        unsafe: 'not visited (it changes something)',
        'needs-example': 'needs an example URL',
        robots: 'not visited (robots.txt)',
        budget: 'click probe stopped early',
        language: 'only tabs and menus were opened (unknown language)',
      };
      coverage.push(`${c.label.slice(0, 60)}: ${why[c.reason] ?? c.reason}`);
    }
    for (const route of store.listRoutes(run.id, 'keep')) {
      const path = new URL(route.canonical).pathname;
      if (manifest) {
        for (const st of manifest.states) {
          if (st.route !== path && !picomatch(st.route)(path)) continue;
          const key = `s_${shortHash(st.name + JSON.stringify(st.steps) + JSON.stringify(st.mocks), 8)}`;
          store.upsertState(run.id, route.id, {
            key,
            name: st.name,
            viewports: st.viewports ?? null,
            ready: st.ready,
            mocks: st.mocks,
            steps: st.steps,
            source: 'manifest',
          });
        }
      }
      if (config.interactions.auto && config.interactions.maxStatesPerRoute > 0) {
        for (const vpId of config.interactions.viewports) {
          const vp = vps.get(vpId);
          if (!vp) continue;
          progress(`[explore] ${path} (${vpId})`);
          try {
            for (const st of await exploreStates(pool, route, vp, config, scope))
              keep(route.id, vpId, st.name, st.steps, 'auto', st.shared);
            const wizard = await exploreWizard(pool, route, vp, config, scope);
            for (const st of wizard.screens) keep(route.id, vpId, st.name, st.steps);
            for (const note of wizard.notes) {
              coverage.push(`${path}: ${note}`);
              // Also a coverage row, so the Read me, Site map and report list it with a reason.
              const reason = noteReason(note);
              store.setCoverage(run.id, {
                key: `form:${shortHash(`${path}|${note}`, 10)}`,
                label: path,
                status: reason === 'unsafe' ? 'skipped' : 'not-captured',
                reason,
                detail: { note: note.slice(0, 160) },
              });
            }
            // Sign-in is the same from every page: capture it from the first page that offers it.
            if (!authSeen.has(vpId)) {
              const auth = await exploreAuth(pool, route, vp, config, scope);
              if (auth.length) authSeen.add(vpId);
              for (const st of auth) keep(route.id, vpId, st.name, st.steps, 'anonymous');
            }
          } catch (e) {
            // One page that will not load must not end the whole scan.
            if (!(e instanceof AppError)) throw e;
            coverage.push(`${path}: could not be explored (${e.code})`);
            store.setCoverage(run.id, {
              key: `explore:${shortHash(path, 10)}`,
              label: path,
              status: 'not-captured',
              reason: 'failed',
              detail: { note: `could not be explored (${e.code})` },
            });
          }
        }
      }
    }
    const notes = [...new Set(coverage)];
    if (notes.length) store.event(run.id, 'coverage', { notes });
    const { jobs: stateJobs, shared } = planStateJobs(store, run.id, config);
    store.event(run.id, 'scan.done', { jobs: jobs + stateJobs });
    const kept = result.routes.filter((r) => !r.skipReason).length;
    const authWalls = result.routes.filter((r) => r.skipReason === 'auth-required').length;
    emit({
      run: run.id,
      resumed: false,
      ...(loginHint ? { loginHint } : {}),
      routes: { kept, skipped: result.routes.length - kept, rejectedLinks: result.rejected.length },
      jobs: jobs + stateJobs,
      stateJobs,
      ...(shared ? { sameAsOnAnotherPage: shared } : {}),
      unchanged: unchanged.size,
      hidden: result.hidden,
      responsive: { checkedLoads: responsive.loads, skippedSizes: skipped },
      visited: result.visited,
      ms: result.ms,
      ...(notes.length ? { notCaptured: notes } : {}),
      warnings: [
        ...(kept === 0 ? ['no capturable routes found'] : []),
        ...(authWalls ? [`${authWalls} routes need a login (lmcap login)`] : []),
      ],
    });
  } finally {
    await pool.close();
    store.close();
  }
}
