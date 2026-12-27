import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { errors, type Page, type Request, type Route } from 'playwright';
import { AppError } from '../errors.js';
import { assertCaptureId, endpointFor, type FigmaContract } from './contract.js';

export interface CaptureResult {
  status: number;
  uploadBytes: number | null;
  /** Upload body size, known as soon as the upload starts. */
  bodyBytes: number | null;
  ms: number;
}
export interface CaptureOptions {
  /** Wait for the upload to start, and the least time to wait for Figma's answer. */
  timeoutMs: number;
  /**
   * Uploads larger than this are stopped before they leave the page and fail with LMC-CAP-006, so the capture ID is
   * still unused and the same page can be made lighter and sent again.
   */
  maxUploadBytes?: number;
  /** Slowest upload speed to allow for: the wait grows with the body size. */
  uploadFloorBps?: number;
}

const SCRIPT_TTL_MS = 60 * 60 * 1000;

export class CaptureInjector {
  private cached: string | undefined;
  private readonly cacheFile: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly contract: FigmaContract,
    opts: { cacheDir?: string; fetchImpl?: typeof fetch } = {},
  ) {
    const dir = opts.cacheDir ?? join(process.env.LMCAP_HOME ?? '.lmcap', 'cache');
    mkdirSync(dir, { recursive: true });
    this.cacheFile = join(
      dir,
      `capture-script-${Buffer.from(contract.scriptUrl).toString('base64url').slice(-24)}.js`,
    );
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** The script is identical for every capture: fetch it once per hour, keep it in memory. */
  async source(): Promise<string> {
    if (this.cached) return this.cached;
    try {
      if (Date.now() - statSync(this.cacheFile).mtimeMs < SCRIPT_TTL_MS)
        return (this.cached = readFileSync(this.cacheFile, 'utf8'));
    } catch {
      /* no cache yet */
    }
    const res = await this.fetchImpl(this.contract.scriptUrl, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new AppError('LMC-CAP-001', `script HTTP ${res.status}`, true);
    this.cached = await res.text();
    writeFileSync(this.cacheFile, this.cached);
    return this.cached;
  }

  async capture(page: Page, captureId: string, o: CaptureOptions): Promise<CaptureResult> {
    assertCaptureId(this.contract, captureId);
    const endpoint = endpointFor(this.contract, captureId);
    const src = await this.source();
    const t0 = Date.now();
    const maxBytes = o.maxUploadBytes ?? this.contract.maxBytes;
    const floorBps = o.uploadFloorBps ?? 150_000;
    const isSubmit = (r: Request) =>
      r.url().startsWith(endpoint) && r.method() === this.contract.submitMethod;
    // The body size is known the moment the upload starts: size the wait to it.
    let bodyBytes: number | null = null;
    let onRequest: ((r: Request) => void) | undefined;
    // Every wait timer is cleared when the capture ends, so none keeps the process alive.
    const timers: NodeJS.Timeout[] = [];
    const sleep = (ms: number) => new Promise<void>((r) => timers.push(setTimeout(r, ms)));
    // Set when the gate below stops an upload; `stopped` resolves once the request is really gone.
    let tooLarge: number | null = null;
    let stop: () => void = () => {};
    const stopped = new Promise<void>((r) => (stop = r));
    const gated = o.maxUploadBytes !== undefined && this.contract.completion === 'response';
    const overBudget = (bytes: number) => new AppError('LMC-CAP-006', `${bytes} bytes > ${maxBytes}`, true);
    const sizeKnown = new Promise<number>((resolve) => {
      onRequest = (r: Request) => {
        if (!isSubmit(r)) return;
        bodyBytes = r.postDataBuffer()?.length ?? 0;
        resolve(bodyBytes);
      };
      page.on('request', onRequest);
    });
    const response = page.waitForResponse((r) => isSubmit(r.request()), { timeout: 0 });
    response.catch(() => {});
    const submitted = (async () => {
      const bytes = await Promise.race([
        sizeKnown,
        sleep(o.timeoutMs).then(() => {
          throw new errors.TimeoutError('the upload did not start');
        }),
      ]);
      if (bytes > maxBytes) {
        // Not before the gate has stopped it: removing the gate would let the upload go.
        if (gated) await Promise.race([stopped, sleep(5000)]);
        throw overBudget(bytes);
      }
      const waitMs = Math.max(o.timeoutMs, 30_000 + Math.ceil((bytes / floorBps) * 1000));
      return Promise.race([
        response,
        sleep(waitMs).then(() => {
          throw new AppError('LMC-CAP-002', `timed out waiting for the upload (${bytes} bytes)`, true);
        }),
      ]);
    })();
    submitted.catch(() => {}); // handled below; avoid an unhandled rejection if we fail earlier

    // The upload is held until its size is known: one that is too large never reaches Figma. Anything else goes
    // on to whatever would have answered it.
    const toEndpoint = (u: URL) => u.href.startsWith(endpoint);
    const gate = async (route: Route, request: Request) => {
      const bytes = request.postDataBuffer()?.length ?? 0;
      if (!isSubmit(request) || bytes <= maxBytes) return route.fallback();
      tooLarge = bytes;
      await route.abort('blockedbyclient');
      stop();
    };
    if (gated) await page.route(toEndpoint, gate);

    let started: Promise<unknown>;
    // A hash-routed app keeps its view in the fragment; put it back after the capture hash.
    const priorHash = this.contract.strategy === 'hash' ? await page.evaluate(() => location.hash) : '';
    if (this.contract.strategy === 'hash') {
      await page.evaluate(
        ({ id, ep }) =>
          history.replaceState(
            history.state,
            '',
            `${location.pathname}${location.search}#figmacapture=${id}&figmaendpoint=${encodeURIComponent(ep)}&figmadelay=0`,
          ),
        { id: captureId, ep: endpoint },
      );
      started = page.addScriptTag({ content: src });
    } else {
      await page.addScriptTag({ content: src });
      started = page.evaluate(
        ({ fnPath, args }) => {
          const parts = fnPath.split('.');
          const owner = parts
            .slice(0, -1)
            .reduce<Record<string, unknown> | undefined>(
              (obj, k) => obj?.[k] as Record<string, unknown> | undefined,
              window as unknown as Record<string, unknown>,
            );
          const fn = owner?.[parts[parts.length - 1]!];
          if (typeof fn !== 'function') throw new Error(`capture API missing: ${fnPath}`);
          return (fn as (a: unknown) => unknown).call(owner, args);
        },
        { fnPath: this.contract.apiCall, args: { captureId, endpoint, selector: this.contract.selector } },
      );
    }
    // A start failure must surface at once; a start that never resolves must not hang us.
    const startFailure = started.then(
      () => new Promise<never>(() => {}),
      (err: unknown) => {
        throw new AppError('LMC-CAP-001', String(err).slice(0, 200));
      },
    );

    try {
      if (this.contract.completion === 'promise') {
        await Promise.race([
          started,
          new Promise((_, rej) => setTimeout(() => rej(new errors.TimeoutError('promise')), o.timeoutMs)),
        ]);
        return { status: 200, uploadBytes: null, bodyBytes, ms: Date.now() - t0 };
      }
      const res = await Promise.race([submitted, startFailure]);
      const status = res.status();
      if (status === 409 || status === 410) throw new AppError('LMC-CAP-004');
      if (status === 413) throw new AppError('LMC-CAP-003');
      if (status < 200 || status >= 300)
        throw new AppError('LMC-CAP-002', `HTTP ${status}`, status >= 500 || status === 429);
      const sizes = await res
        .request()
        .sizes()
        .catch(() => null);
      return { status, uploadBytes: sizes?.requestBodySize ?? null, bodyBytes, ms: Date.now() - t0 };
    } catch (e) {
      // The page sees its stopped upload as a failure: the reason is the size.
      if (tooLarge !== null) throw overBudget(tooLarge);
      if (e instanceof AppError) throw e;
      if (e instanceof errors.TimeoutError)
        throw new AppError('LMC-CAP-002', `timed out waiting for the upload to start`, true);
      throw new AppError('LMC-CAP-002', String(e).slice(0, 200), true);
    } finally {
      if (onRequest) page.off('request', onRequest);
      if (gated) await page.unroute(toEndpoint, gate).catch(() => {});
      for (const t of timers) clearTimeout(t);
      if (this.contract.strategy === 'hash') {
        await page
          .evaluate(
            (h) => history.replaceState(history.state, '', `${location.pathname}${location.search}${h}`),
            priorHash,
          )
          .catch(() => {});
      }
    }
  }
}
