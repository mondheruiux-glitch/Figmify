import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, unlinkSync } from 'node:fs';
import { AssetCache } from '../browser/asset-cache.js';
import { finalCheck } from '../capture/complete.js';
import { pictureMedia, staysBlank } from '../capture/media.js';
import { ImageCache } from '../capture/image-cache.js';
import { LEVELS, lighten, lightenOptionsFor, nextLevel } from '../capture/lighten.js';
import { collectScreenFacts } from '../capture/page-screen-facts.js';
import type { Step } from '../interactions/manifest.js';

/** The CSS selector of the control a state's first step clicks, when it has one. */
const openerKey = (step: Step): string | null =>
  'click' in step && 'css' in step.click ? (step.click.css ?? null) : null;
import { callUi, probeUiStates } from '../capture/ui-states.js';
import { settle, settleUnfrozen } from '../capture/page-scripts.js';
import { readyOptionsFor } from '../capture/ready.js';
import { RunConfigSchema, type RunConfig } from '../config/schema.js';
import type { CaptureResult } from '../figma/injector.js';
import { AppError, toAppError } from '../errors.js';
import type { FigmaContract } from '../figma/contract.js';
import { log } from '../log.js';
import { createRuntime, type Runtime } from '../runtime.js';
import { Store } from '../store/db.js';
import { createLimiter } from '../util.js';
import { BUILD_ID } from './build.js';
import { socketLive } from './probe.js';
import { Preparer } from './preparer.js';

export interface CaptureOutcome {
  job: string;
  ok: boolean;
  code?: string;
  retryable?: boolean;
  ms?: number;
}
export interface DaemonHandle {
  close(): Promise<void>;
}

interface RunState {
  rt: Runtime;
  preparer: Preparer;
  config: RunConfig;
  /** Images already shrunk for this run. */
  images: ImageCache;
  /** When the last batch of captures ended, to know what a screen really costs. */
  lastBatch?: number;
}

/** How long a page that shows nothing yet is waited for. */
const BLANK_WAIT_MS = 6000;

/** A gap between batches longer than this was a pause, not work. */
const PAUSE_MS = 10 * 60_000;

export async function startDaemon(o: {
  socketPath: string;
  dbPath: string;
  contract: FigmaContract;
  blankWaitMs?: number;
  idleMs?: number;
  /** For tests: pretend to run other code. */
  version?: string;
}): Promise<DaemonHandle> {
  const store = new Store(o.dbPath);
  const assetCache = new AssetCache();
  const runs = new Map<string, RunState>();
  const idleMs = o.idleMs ?? 15 * 60_000;
  let idleTimer: NodeJS.Timeout | undefined;
  let active = 0;
  /** Idle time counts from the moment the last request ended, however long it ran. */
  const armIdle = () => {
    clearTimeout(idleTimer);
    if (!active) idleTimer = setTimeout(() => void close(), idleMs);
  };
  let closing = false;

  const runState = (runId: string): RunState => {
    let st = runs.get(runId);
    if (!st) {
      const config = RunConfigSchema.parse(store.getRun(runId).config);
      const rt = createRuntime(config, o.contract, { assetCache });
      st = {
        rt,
        config,
        images: new ImageCache(),
        preparer: new Preparer(
          rt,
          new Map(config.viewports.map((v) => [v.id, v])),
          config.run.prepareConcurrency,
          store,
        ),
      };
      runs.set(runId, st);
    }
    return st;
  };
  const limits = (c: RunConfig) => ({ maxAttempts: c.run.maxAttempts, maxPolls: o.contract.maxPolls });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers: Record<string, (body: any) => Promise<unknown>> = {
    'GET /health': async () => ({
      ok: true,
      pid: process.pid,
      version: o.version ?? BUILD_ID,
      active: active - 1, // this request is not work
      prepared: [...runs.values()].reduce((n, r) => n + r.preparer.size(), 0),
      cache: assetCache.stats(),
    }),
    'POST /prepare': async ({ runId, jobIds }: { runId: string; jobIds: string[] }) => {
      const st = runState(runId);
      await st.preparer.evict();
      for (const id of jobIds) {
        const job = store.getJob(id);
        if (job.status === 'queued') st.preparer.prepare(job, store.getRoute(job.routeId));
      }
      return { accepted: jobIds.length };
    },
    'POST /capture': async ({
      runId,
      pairs,
    }: {
      runId: string;
      pairs: Array<{ jobId: string; captureId: string }>;
    }) => {
      const st = runState(runId);
      const results: CaptureOutcome[] = new Array(pairs.length);
      const limit = createLimiter(st.config.run.captureConcurrency);
      let authFailed = false;
      const started = Date.now();
      await Promise.all(
        pairs.map(({ jobId, captureId }, idx) =>
          limit(async () => {
            if (authFailed) return;
            const t0 = Date.now();
            const { errorCode } = store.getJob(jobId); // of the attempt before
            try {
              store.applyJobEvent(jobId, { type: 'assign', captureId }, limits(st.config));
            } catch (e) {
              results[idx] = { job: jobId, ok: false, code: toAppError(e, 'LMC-RUN-002').code };
              return;
            }
            const job = store.getJob(jobId);
            // A retry waits first (4 s, 8 s, 16 s, up to 30 s): an upload that just failed often fails again at once.
            if (job.attempts >= 2)
              await new Promise((r) => setTimeout(r, Math.min(30_000, 4000 * 2 ** (job.attempts - 2))));
            // Use the page readied by /prepare; if there is none (daemon restarted), ready it now.
            const prepared =
              st.preparer.take(jobId) ??
              st.preparer.prepare({ ...job, errorCode }, store.getRoute(job.routeId));
            st.preparer.take(jobId); // prepare() registers the promise; drop it so it is never handed out twice
            let page;
            try {
              const p = await prepared;
              page = p.page;
              const ro = readyOptionsFor(st.config, p.finalUrl);
              await page.evaluate(p.frozen ? settle : settleUnfrozen);
              let done = await finalCheck(page, p.tracker, ro);
              // Never an empty frame in Figma: wait for the page, then load it once more, then say it was blank.
              const seen = await staysBlank(page, o.blankWaitMs ?? BLANK_WAIT_MS);
              if (seen.blank) throw new AppError('LMC-CAP-007', undefined, errorCode !== 'LMC-CAP-007');
              if (seen.waited) done = await finalCheck(page, p.tracker, ro);
              const tf = Date.now();
              // The default screen also records where the controls behind click edges and state openers are.
              const keys =
                job.stateKey === ''
                  ? [
                      ...store
                        .listLinks(runId)
                        .filter((l) => l.from === job.routeId && l.triggerKey)
                        .map((l) => l.triggerKey!),
                      ...store
                        .listStates(runId, job.routeId)
                        .flatMap((s) => ('click' in (s.steps[0] ?? {}) ? [openerKey(s.steps[0]!)] : [])),
                    ].filter((k): k is string => !!k)
                  : [];
              const facts = await page
                .evaluate(collectScreenFacts, { links: 80, elements: 4000, keys })
                .catch(() => null);
              if (facts && st.config.design.kit) {
                // UI kit facts: elements, icons and hover/focus/pressed styles (forced, no events). Before lighten.
                const ui = await callUi(page, { op: 'collect', max: 400, probes: 24 }).catch(() => null);
                if (ui) facts.ui = await probeUiStates(page, ui, st.config.design.kitStates);
              }
              if (facts) store.setScreenFacts(runId, jobId, facts);
              const factsMs = Date.now() - tf;
              // After the facts (they need the real page): pictures for what has no layers to read.
              const tm = Date.now();
              const media = await pictureMedia(page);
              const mediaMs = Date.now() - tm;
              // Then, before the capture: make heavy pages light.
              const lo = lightenOptionsFor(st.config, p.finalUrl);
              const dpr = st.config.viewports.find((v) => v.id === job.viewportId)?.deviceScaleFactor ?? 1;
              let level = job.lightenLevel;
              const shrink = () =>
                lo.enabled ? lighten(page!, page!.context(), { ...lo, dpr, cache: st.images }, level) : null;
              let lt = await shrink();
              const hasText = await page
                .evaluate(() => document.body.innerText.trim().length > 0)
                .catch(() => false);
              const heightPx = await page
                .evaluate(() => document.documentElement.scrollHeight)
                .catch(() => 0);
              let cap: CaptureResult;
              for (let again = 0; ; again++) {
                // A page that stayed over the run's budget at the hardest level, or on its last attempt, is sent
                // anyway as long as Figma takes it.
                const lastTry = level >= LEVELS.length - 1 || job.attempts >= st.config.run.maxAttempts;
                try {
                  cap = await st.rt.injector.capture(page, captureId, {
                    // A retry after a size problem also gets longer for the page to be read.
                    timeoutMs: Math.min(300_000, st.config.run.captureTimeoutMs * (1 + level)),
                    maxUploadBytes: lastTry ? o.contract.maxBytes : st.config.run.maxUploadBytes,
                    uploadFloorBps: st.config.run.uploadFloorBps,
                  });
                  break;
                } catch (e) {
                  // Too large, and stopped before Figma saw it: make this page lighter and send it again with the
                  // same capture ID, so that neither the page load nor the ID is lost.
                  const err = toAppError(e, 'LMC-CAP-002', true);
                  const next = nextLevel(level, err);
                  if (err.code !== 'LMC-CAP-006' || again >= 2 || !lo.enabled || next === level) throw e;
                  level = next;
                  store.setLightenLevel(jobId, level);
                  log('info', 'capture.retry', {
                    job: jobId,
                    lighten: level,
                    detail: err.message.slice(0, 80),
                  });
                  const more = await shrink();
                  if (lt && more)
                    lt = {
                      ...more,
                      // What the first round did stays done; images are counted anew from their originals.
                      flattened: lt.flattened + more.flattened,
                      flattenedNodes: lt.flattenedNodes + more.flattenedNodes,
                      hiddenBlanked: lt.hiddenBlanked + more.hiddenBlanked,
                      ms: lt.ms + more.ms,
                    };
                }
              }
              store.applyJobEvent(jobId, { type: 'submitted' }, limits(st.config));
              store.setTimings(jobId, {
                navMs: p.navMs,
                readyMs: p.readyMs,
                captureMs: cap.ms,
                uploadBytes: cap.bodyBytes ?? cap.uploadBytes ?? -1,
                hasText: hasText ? 1 : 0,
                placeholders: done.placeholders,
                skeletons: done.skeletons,
                hiddenContent: done.hiddenContent,
                factsMs,
                heightPx,
                mediaMs,
                mediaPictures: media.pictures,
                mediaEmpty: media.empty,
                ...(lt
                  ? {
                      lightenMs: lt.ms,
                      lightenLevel: lt.level,
                      flattened: lt.flattened,
                      flattenedNodes: lt.flattenedNodes,
                      imagesShrunk: lt.images,
                      hiddenBlanked: lt.hiddenBlanked,
                    }
                  : {}),
              });
              const bytes = cap.bodyBytes ?? cap.uploadBytes ?? 0;
              if (bytes > st.config.run.maxUploadBytes)
                store.event(runId, 'job.large', { job: jobId, bytes });
              if (done.placeholders || done.skeletons || done.hiddenContent)
                store.event(runId, 'job.incomplete', { job: jobId, ...done });
              if (p.warnings.length) store.event(runId, 'job.warnings', { job: jobId, warnings: p.warnings });
              log('info', 'capture.ok', {
                job: jobId,
                attempt: job.attempts,
                bytes: cap.bodyBytes ?? cap.uploadBytes ?? -1,
                uploadMs: cap.ms,
                lighten: level,
              });
              results[idx] = { job: jobId, ok: true, ms: Date.now() - t0 };
            } catch (e) {
              const err = toAppError(e, 'LMC-CAP-002', true);
              // Too big to upload: the next attempt lightens harder.
              const was = store.getJob(jobId).lightenLevel;
              const lvl = nextLevel(was, err);
              if (lvl !== was) store.setLightenLevel(jobId, lvl);
              store.applyJobEvent(
                jobId,
                { type: 'failed', code: err.code, message: err.message, retryable: err.retryable },
                limits(st.config),
              );
              if (err.code === 'LMC-AUTH-001') {
                store.setRunStatus(runId, 'paused-auth');
                authFailed = true;
              }
              // Size and time of the failed upload are what tell a too-big page from a slow Figma.
              log('warn', 'capture.failed', {
                job: jobId,
                code: err.code,
                attempt: store.getJob(jobId).attempts,
                ms: Date.now() - t0,
                lighten: was,
                detail: err.message.slice(0, 120),
              });
              results[idx] = {
                job: jobId,
                ok: false,
                code: err.code,
                retryable: err.retryable,
                ms: Date.now() - t0,
              };
            } finally {
              await page?.close().catch(() => {});
            }
          }),
        ),
      );
      // The time since the last batch, shared by the screens of this one: it holds everything in between
      // (loading, Figma's answers, relaying). After a long pause only the batch itself counts.
      const now = Date.now();
      const from = st.lastBatch && now - st.lastBatch < PAUSE_MS ? st.lastBatch : started;
      st.lastBatch = now;
      const sent = results.filter((r) => r?.ok);
      for (const r of sent)
        store.setTimings(r.job, {
          ...store.getJob(r.job).timings,
          wallMs: Math.round((now - from) / sent.length),
        });
      return { results: results.filter(Boolean) };
    },
    'POST /reset': async () => {
      for (const st of runs.values()) await st.rt.close();
      runs.clear();
      return { ok: true };
    },
    'POST /shutdown': async () => {
      setTimeout(() => void close(), 10);
      return { ok: true };
    },
  };

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    active++;
    clearTimeout(idleTimer);
    res.on('close', () => {
      active--;
      if (!closing) armIdle();
    });
    const key = `${req.method} ${req.url}`;
    const handler = handlers[key];
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!handler) return void res.writeHead(404).end('{}');
    try {
      const out = await handler(body ? JSON.parse(body) : {});
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      const err = toAppError(e, 'LMC-DMN-001');
      res
        .writeHead(500, { 'content-type': 'application/json' })
        .end(JSON.stringify({ ok: false, code: err.code, message: err.message }));
    }
  });

  async function close() {
    if (closing) return;
    closing = true;
    clearTimeout(idleTimer);
    for (const st of runs.values()) await st.rt.close();
    await new Promise<void>((r) => server.close(() => r()));
    if (existsSync(o.socketPath)) unlinkSync(o.socketPath);
    store.close();
  }

  if (existsSync(o.socketPath)) {
    // Never delete the socket of a live daemon (a second start would strand its captures).
    if (await socketLive(o.socketPath)) {
      store.close();
      throw new AppError('LMC-DMN-001', 'a daemon is already running on this socket');
    }
    unlinkSync(o.socketPath); // stale socket from a crash
  }
  await new Promise<void>((r) => server.listen(o.socketPath, r));
  armIdle();
  // A daemon that starts finds captures interrupted by a previous crash and requeues them.
  const latest = store.latestRun();
  if (latest) store.resumeRun(latest.id);
  log('info', 'daemon.started', { pid: process.pid });
  return { close };
}
