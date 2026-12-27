import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AppError } from '../errors.js';
import type { Mock, Step } from '../interactions/manifest.js';
import type { ScreenFacts } from '../capture/page-screen-facts.js';
import type { Edge, RouteFacts } from '../structure/types.js';
import { nowIso, shortHash } from '../util.js';
import { transition, type JobEvent, type JobState, type JobStatus, type Limits } from './state-machine.js';

export const MIGRATIONS = [
  `CREATE TABLE runs (id TEXT PRIMARY KEY, start_url TEXT NOT NULL, file_key TEXT NOT NULL, file_url TEXT NOT NULL,
     config_json TEXT NOT NULL, authorized_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);
   CREATE TABLE routes (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), canonical TEXT NOT NULL, fetch_url TEXT NOT NULL,
     depth INTEGER NOT NULL, source TEXT NOT NULL, template TEXT NOT NULL, title TEXT, http_status INTEGER, structure_hash TEXT,
     simhash TEXT, breakpoints_json TEXT, ord INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'keep', skip_reason TEXT,
     duplicate_of TEXT, discovered_at TEXT NOT NULL, UNIQUE (run_id, canonical));
   CREATE TABLE jobs (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), route_id TEXT NOT NULL REFERENCES routes(id),
     viewport_id TEXT NOT NULL, state_key TEXT NOT NULL DEFAULT '', ord INTEGER NOT NULL, status TEXT NOT NULL,
     attempts INTEGER NOT NULL DEFAULT 0, polls INTEGER NOT NULL DEFAULT 0, capture_id TEXT, figma_parent_id TEXT, figma_node_id TEXT,
     duplicate_of TEXT, skip_reason TEXT, error_code TEXT, error_message TEXT, timings_json TEXT, updated_at TEXT NOT NULL,
     UNIQUE (run_id, route_id, viewport_id, state_key));
   CREATE INDEX jobs_run_status ON jobs (run_id, status, ord);
   CREATE TABLE capture_ids (capture_id TEXT PRIMARY KEY, job_id TEXT NOT NULL, issued_at TEXT NOT NULL, outcome TEXT);
   CREATE TABLE figma_nodes (run_id TEXT NOT NULL, key TEXT NOT NULL, node_id TEXT NOT NULL, PRIMARY KEY (run_id, key));
   CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL, data_json TEXT);`,
  `CREATE TABLE states (run_id TEXT NOT NULL, route_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL,
     viewports_json TEXT, ready TEXT NOT NULL DEFAULT 'full', mocks_json TEXT NOT NULL DEFAULT '[]', steps_json TEXT NOT NULL,
     source TEXT NOT NULL, PRIMARY KEY (run_id, route_id, key));
   ALTER TABLE jobs ADD COLUMN verify_json TEXT;
   ALTER TABLE routes ADD COLUMN text_hash TEXT;`,
  `CREATE TABLE links (run_id TEXT NOT NULL, from_route TEXT NOT NULL, to_route TEXT NOT NULL, region TEXT NOT NULL,
     cta INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL, PRIMARY KEY (run_id, from_route, to_route, region));
   CREATE TABLE route_facts (route_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, facts_json TEXT NOT NULL);
   CREATE TABLE screen_facts (job_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, facts_json TEXT NOT NULL);
   CREATE TABLE blueprints (run_id TEXT PRIMARY KEY, source TEXT NOT NULL, json TEXT NOT NULL, updated_at TEXT NOT NULL);`,
  `ALTER TABLE jobs ADD COLUMN lighten_level INTEGER NOT NULL DEFAULT 0;`,
  // Plan 12 phase 3: how every screen is reached, and what was left out and why.
  `ALTER TABLE routes ADD COLUMN via_json TEXT;
   ALTER TABLE routes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE links ADD COLUMN trigger TEXT;
   ALTER TABLE links ADD COLUMN kind TEXT;
   CREATE TABLE coverage (run_id TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, status TEXT NOT NULL,
     reason TEXT NOT NULL, detail_json TEXT, PRIMARY KEY (run_id, key));`,
  // Plan 12 phase 4: the control behind a click edge, so a prototype link can find its box.
  `ALTER TABLE links ADD COLUMN trigger_key TEXT;`,
  `ALTER TABLE states ADD COLUMN region TEXT;
   ALTER TABLE states ADD COLUMN content_hash TEXT;`,
];

export type RunStatus = 'active' | 'paused-auth' | 'done';
export interface NewRun {
  startUrl: string;
  fileKey: string;
  fileUrl: string;
  config: unknown;
}
export interface RunRow {
  id: string;
  startUrl: string;
  fileKey: string;
  fileUrl: string;
  config: unknown;
  status: RunStatus;
  createdAt: string;
}
export type RouteSource = 'start' | 'link' | 'sitemap' | 'manifest' | 'framework' | 'mined' | 'click' | '404';

/** One step of the shortest known path from the start page to a screen. */
export interface ViaStep {
  route: string;
  click?: { key: string; label: string };
  state?: string;
}
export type CoverageStatus = 'captured' | 'not-captured' | 'skipped';
export type CoverageReason =
  | 'unsafe'
  | 'needs-example'
  | 'needs-login'
  | 'server-step'
  | 'budget'
  | 'soft-404'
  | 'robots'
  | 'off-scope'
  | 'failed'
  | 'language'
  | 'duplicate'
  /** A header or footer control whose screen is on another page. */
  | 'shared';
export interface CoverageRow {
  key: string;
  label: string;
  status: CoverageStatus;
  reason: CoverageReason | '';
  detail: Record<string, unknown> | null;
}
export interface RouteInput {
  canonical: string;
  fetchUrl: string;
  depth: number;
  source: RouteSource;
  template: string;
  ord: number;
}
export interface RoutePatch {
  title?: string | null;
  httpStatus?: number | null;
  structureHash?: string | null;
  textHash?: string | null;
  simhash?: string | null;
  breakpoints?: number[] | null;
  status?: 'keep' | 'skipped';
  skipReason?: string | null;
  duplicateOf?: string | null;
  template?: string;
  fetchUrl?: string;
  source?: RouteSource;
  via?: ViaStep[] | null;
  hidden?: boolean;
}
export interface RouteRow extends RouteInput {
  id: string;
  runId: string;
  title: string | null;
  httpStatus: number | null;
  structureHash: string | null;
  textHash: string | null;
  simhash: string | null;
  breakpoints: number[] | null;
  status: 'keep' | 'skipped';
  skipReason: string | null;
  duplicateOf: string | null;
  /** Shortest known path from the start page; null for the start page and for routes nobody leads to. */
  via: ViaStep[] | null;
  /** No `<a href>` anywhere led to it: found by a click, by the site's own router table, or the like. */
  hidden: boolean;
}
export interface StateRow {
  runId: string;
  routeId: string;
  key: string;
  name: string;
  viewports: string[] | null;
  ready: 'full' | 'dom';
  mocks: Mock[];
  steps: Step[];
  /** 'anonymous': found by lmcap and captured without the saved session. */
  source: 'auto' | 'manifest' | 'anonymous' | 'click-view';
  /** Set for a state that a header, nav or footer control opens (see `SharedState`). */
  shared?: { region: string; content: string } | null;
}
export interface JobRow extends JobState {
  id: string;
  runId: string;
  routeId: string;
  viewportId: string;
  stateKey: string;
  ord: number;
  parentNodeId: string | null;
  timings: Record<string, number> | null;
  verify: { ok: boolean; reasons: string[] } | null;
  /** How hard lighten works on this job (raised after a capture fails for its size). */
  lightenLevel: number;
  updatedAt: string;
}
export interface Progress {
  total: number;
  queued: number;
  capturing: number;
  submitted: number;
  completed: number;
  failed: number;
  skipped: number;
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    const version = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version);
    MIGRATIONS.slice(version).forEach((sql, i) =>
      this.tx(() => {
        this.db.exec(sql);
        this.db.exec(`PRAGMA user_version = ${version + i + 1}`);
      }),
    );
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  close(): void {
    this.db.close();
  }

  // ── runs ──────────────────────────────────────────────────────────────
  createRun(r: NewRun): RunRow {
    const at = nowIso();
    const id = `run_${at.replace(/\D/g, '').slice(0, 14)}_${shortHash(`${r.startUrl}|${r.fileKey}|${at}`, 6)}`;
    this.db
      .prepare(
        'INSERT INTO runs (id, start_url, file_key, file_url, config_json, authorized_at, created_at) VALUES (?,?,?,?,?,?,?)',
      )
      .run(id, r.startUrl, r.fileKey, r.fileUrl, JSON.stringify(r.config), at, at);
    return this.getRun(id);
  }
  private runFrom(row: Row): RunRow {
    return {
      id: String(row.id),
      startUrl: String(row.start_url),
      fileKey: String(row.file_key),
      fileUrl: String(row.file_url),
      config: JSON.parse(String(row.config_json)),
      status: row.status as RunStatus,
      createdAt: String(row.created_at),
    };
  }
  getRun(id: string): RunRow {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw new AppError('LMC-RUN-001', id);
    return this.runFrom(row);
  }
  findActiveRun(startUrl: string, fileKey: string): RunRow | undefined {
    const row = this.db
      .prepare(
        "SELECT * FROM runs WHERE start_url = ? AND file_key = ? AND status != 'done' ORDER BY created_at DESC LIMIT 1",
      )
      .get(startUrl, fileKey) as Row | undefined;
    return row ? this.runFrom(row) : undefined;
  }
  /** The newest run on this Figma file that is not finished. */
  activeRunForFile(fileKey: string): RunRow | undefined {
    const row = this.db
      .prepare(
        "SELECT * FROM runs WHERE file_key = ? AND status != 'done' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      )
      .get(fileKey) as Row | undefined;
    return row ? this.runFrom(row) : undefined;
  }
  latestRun(): RunRow | undefined {
    const row = this.db.prepare('SELECT * FROM runs ORDER BY created_at DESC LIMIT 1').get() as
      Row | undefined;
    return row ? this.runFrom(row) : undefined;
  }
  latestCompletedRun(startUrl: string, fileKey: string, excludeRunId?: string): RunRow | undefined {
    const row = (
      excludeRunId
        ? this.db
            .prepare(
              "SELECT * FROM runs WHERE start_url = ? AND file_key = ? AND status = 'done' AND id != ? ORDER BY created_at DESC LIMIT 1",
            )
            .get(startUrl, fileKey, excludeRunId)
        : this.db
            .prepare(
              "SELECT * FROM runs WHERE start_url = ? AND file_key = ? AND status = 'done' ORDER BY created_at DESC LIMIT 1",
            )
            .get(startUrl, fileKey)
    ) as Row | undefined;
    return row ? this.runFrom(row) : undefined;
  }
  setRunStatus(id: string, status: RunStatus): void {
    this.db.prepare('UPDATE runs SET status = ? WHERE id = ?').run(status, id);
    this.event(id, 'run.status', { status });
  }

  // ── routes ────────────────────────────────────────────────────────────
  private routeFrom(row: Row): RouteRow {
    return {
      id: String(row.id),
      runId: String(row.run_id),
      canonical: String(row.canonical),
      fetchUrl: String(row.fetch_url),
      depth: Number(row.depth),
      source: row.source as RouteSource,
      template: String(row.template),
      ord: Number(row.ord),
      title: s(row.title),
      httpStatus: n(row.http_status),
      structureHash: s(row.structure_hash),
      textHash: s(row.text_hash),
      simhash: s(row.simhash),
      breakpoints: row.breakpoints_json ? (JSON.parse(String(row.breakpoints_json)) as number[]) : null,
      status: row.status as 'keep' | 'skipped',
      skipReason: s(row.skip_reason),
      duplicateOf: s(row.duplicate_of),
      via: row.via_json ? (JSON.parse(String(row.via_json)) as ViaStep[]) : null,
      hidden: Number(row.hidden ?? 0) === 1,
    };
  }
  upsertRoute(runId: string, r: RouteInput): RouteRow {
    const id = `r_${shortHash(`${runId}|${r.canonical}`)}`;
    this.db
      .prepare(
        'INSERT OR IGNORE INTO routes (id, run_id, canonical, fetch_url, depth, source, template, ord, discovered_at) VALUES (?,?,?,?,?,?,?,?,?)',
      )
      .run(id, runId, r.canonical, r.fetchUrl, r.depth, r.source, r.template, r.ord, nowIso());
    return this.getRoute(id);
  }
  getRoute(id: string): RouteRow {
    const row = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw new AppError('LMC-RUN-001', id);
    return this.routeFrom(row);
  }
  updateRoute(id: string, p: RoutePatch): void {
    const cols: Record<string, unknown> = {
      title: p.title,
      http_status: p.httpStatus,
      structure_hash: p.structureHash,
      text_hash: p.textHash,
      simhash: p.simhash,
      breakpoints_json:
        p.breakpoints === undefined
          ? undefined
          : p.breakpoints === null
            ? null
            : JSON.stringify(p.breakpoints),
      status: p.status,
      skip_reason: p.skipReason,
      duplicate_of: p.duplicateOf,
      template: p.template,
      fetch_url: p.fetchUrl,
      source: p.source,
      via_json: p.via === undefined ? undefined : p.via === null ? null : JSON.stringify(p.via),
      hidden: p.hidden === undefined ? undefined : p.hidden ? 1 : 0,
    };
    const set = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (!set.length) return;
    this.db
      .prepare(`UPDATE routes SET ${set.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...(set.map(([, v]) => v) as (string | number | null)[]), id);
  }
  listRoutes(runId: string, status?: 'keep' | 'skipped'): RouteRow[] {
    const rows = (
      status
        ? this.db
            .prepare('SELECT * FROM routes WHERE run_id = ? AND status = ? ORDER BY ord')
            .all(runId, status)
        : this.db.prepare('SELECT * FROM routes WHERE run_id = ? ORDER BY ord').all(runId)
    ) as Row[];
    return rows.map((r) => this.routeFrom(r));
  }

  // ── jobs ──────────────────────────────────────────────────────────────
  private jobFrom(row: Row): JobRow {
    return {
      id: String(row.id),
      runId: String(row.run_id),
      routeId: String(row.route_id),
      viewportId: String(row.viewport_id),
      stateKey: String(row.state_key),
      ord: Number(row.ord),
      status: row.status as JobStatus,
      attempts: Number(row.attempts),
      polls: Number(row.polls),
      captureId: s(row.capture_id),
      nodeId: s(row.figma_node_id),
      parentNodeId: s(row.figma_parent_id),
      errorCode: s(row.error_code),
      errorMessage: s(row.error_message),
      skipReason: s(row.skip_reason),
      duplicateOf: s(row.duplicate_of),
      timings: row.timings_json ? (JSON.parse(String(row.timings_json)) as Record<string, number>) : null,
      verify: row.verify_json
        ? (JSON.parse(String(row.verify_json)) as { ok: boolean; reasons: string[] })
        : null,
      lightenLevel: Number(row.lighten_level ?? 0),
      updatedAt: String(row.updated_at),
    };
  }
  ensureJob(runId: string, routeId: string, viewportId: string, stateKey: string, ord: number): JobRow {
    const id = `j_${shortHash(`${runId}|${routeId}|${viewportId}|${stateKey}`)}`;
    this.db
      .prepare(
        "INSERT OR IGNORE INTO jobs (id, run_id, route_id, viewport_id, state_key, ord, status, updated_at) VALUES (?,?,?,?,?,?,'queued',?)",
      )
      .run(id, runId, routeId, viewportId, stateKey, ord, nowIso());
    return this.getJob(id);
  }
  getJob(id: string): JobRow {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw new AppError('LMC-RUN-001', id);
    return this.jobFrom(row);
  }
  /** The job waiting for this capture. */
  findJobByCapture(captureId: string): JobRow | undefined {
    const row = this.db
      .prepare("SELECT * FROM jobs WHERE capture_id = ? AND status = 'submitted'")
      .get(captureId) as Row | undefined;
    return row ? this.jobFrom(row) : undefined;
  }
  listJobs(runId: string): JobRow[] {
    return (this.db.prepare('SELECT * FROM jobs WHERE run_id = ? ORDER BY ord').all(runId) as Row[]).map(
      (r) => this.jobFrom(r),
    );
  }
  applyJobEvent(id: string, e: JobEvent, l: Limits): JobRow {
    return this.tx(() => {
      const before = this.getJob(id);
      const after = transition(before, e, l);
      this.db
        .prepare(
          `UPDATE jobs SET status=?, attempts=?, polls=?, capture_id=?, figma_node_id=?, error_code=?, error_message=?, skip_reason=?, duplicate_of=?, updated_at=? WHERE id=?`,
        )
        .run(
          after.status,
          after.attempts,
          after.polls,
          after.captureId,
          after.nodeId,
          after.errorCode,
          after.errorMessage,
          after.skipReason,
          after.duplicateOf,
          nowIso(),
          id,
        );
      if (e.type === 'assign')
        this.db
          .prepare('INSERT OR IGNORE INTO capture_ids (capture_id, job_id, issued_at) VALUES (?,?,?)')
          .run(e.captureId, id, nowIso());
      if (before.captureId && before.captureId !== after.captureId) {
        const outcome = e.type === 'failed' ? `burned:${e.code}` : e.type === 'resume' ? 'abandoned' : e.type;
        this.db
          .prepare('UPDATE capture_ids SET outcome = ? WHERE capture_id = ?')
          .run(outcome, before.captureId);
      }
      if (e.type === 'completed' && before.captureId)
        this.db
          .prepare("UPDATE capture_ids SET outcome = 'completed' WHERE capture_id = ?")
          .run(before.captureId);
      this.event(before.runId, `job.${e.type}`, {
        job: id,
        from: before.status,
        to: after.status,
        ...(e.type === 'failed' ? { code: e.code } : {}),
      });
      return this.getJob(id);
    });
  }
  captureIdOutcome(captureId: string): string | null {
    return s(
      (
        this.db.prepare('SELECT outcome FROM capture_ids WHERE capture_id = ?').get(captureId) as
          Row | undefined
      )?.outcome,
    );
  }
  nextToCapture(runId: string, limit: number): JobRow[] {
    return (
      this.db
        .prepare("SELECT * FROM jobs WHERE run_id = ? AND status = 'queued' ORDER BY ord LIMIT ?")
        .all(runId, limit) as Row[]
    ).map((r) => this.jobFrom(r));
  }
  awaitingPoll(runId: string): JobRow[] {
    return (
      this.db
        .prepare("SELECT * FROM jobs WHERE run_id = ? AND status = 'submitted' ORDER BY ord")
        .all(runId) as Row[]
    ).map((r) => this.jobFrom(r));
  }
  resumeRun(runId: string, l: Limits = { maxAttempts: 3, maxPolls: 10 }): number {
    const stuck = (
      this.db.prepare("SELECT id FROM jobs WHERE run_id = ? AND status = 'capturing'").all(runId) as Row[]
    ).map((r) => String(r.id));
    for (const id of stuck) this.applyJobEvent(id, { type: 'resume' }, l);
    return stuck.length;
  }
  /**
   * A job that stays `capturing` longer than any capture can take lost its worker (a killed daemon or CLI).
   * Put it back in the queue; its capture ID is marked abandoned. Returns the job IDs it requeued.
   */
  recoverStale(runId: string, maxAgeMs: number, l: Limits = { maxAttempts: 3, maxPolls: 10 }): string[] {
    const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
    const stale = (
      this.db
        .prepare("SELECT id FROM jobs WHERE run_id = ? AND status = 'capturing' AND updated_at < ?")
        .all(runId, cutoff) as Row[]
    ).map((r) => String(r.id));
    for (const id of stale) this.applyJobEvent(id, { type: 'resume' }, l);
    if (stale.length) this.event(runId, 'jobs.recovered', { jobs: stale });
    return stale;
  }
  setTimings(jobId: string, t: Record<string, number>): void {
    this.db.prepare('UPDATE jobs SET timings_json = ? WHERE id = ?').run(JSON.stringify(t), jobId);
  }
  setLightenLevel(jobId: string, level: number): void {
    this.db.prepare('UPDATE jobs SET lighten_level = ? WHERE id = ?').run(level, jobId);
  }
  setVerify(jobId: string, v: { ok: boolean; reasons: string[] }): void {
    this.db.prepare('UPDATE jobs SET verify_json = ? WHERE id = ?').run(JSON.stringify(v), jobId);
  }
  setJobParent(jobId: string, nodeId: string): void {
    this.db.prepare('UPDATE jobs SET figma_parent_id = ? WHERE id = ?').run(nodeId, jobId);
  }
  progress(runId: string): Progress {
    const p: Progress = {
      total: 0,
      queued: 0,
      capturing: 0,
      submitted: 0,
      completed: 0,
      failed: 0,
      skipped: 0,
    };
    for (const row of this.db
      .prepare('SELECT status, COUNT(*) AS c FROM jobs WHERE run_id = ? GROUP BY status')
      .all(runId) as Row[]) {
      p[row.status as JobStatus] = Number(row.c);
      p.total += Number(row.c);
    }
    return p;
  }

  // ── states ────────────────────────────────────────────────────────────
  private stateFrom(row: Row): StateRow {
    return {
      runId: String(row.run_id),
      routeId: String(row.route_id),
      key: String(row.key),
      name: String(row.name),
      viewports: row.viewports_json ? (JSON.parse(String(row.viewports_json)) as string[]) : null,
      ready: (row.ready as 'full' | 'dom') ?? 'full',
      mocks: JSON.parse(String(row.mocks_json)) as Mock[],
      steps: JSON.parse(String(row.steps_json)) as Step[],
      source: row.source as StateRow['source'],
      ...(row.region ? { shared: { region: String(row.region), content: String(row.content_hash) } } : {}),
    };
  }
  upsertState(runId: string, routeId: string, s: Omit<StateRow, 'runId' | 'routeId'>): StateRow {
    this.db
      .prepare(
        `INSERT INTO states (run_id, route_id, key, name, viewports_json, ready, mocks_json, steps_json, source,
           region, content_hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT (run_id, route_id, key) DO UPDATE SET
           name = excluded.name, viewports_json = excluded.viewports_json, ready = excluded.ready,
           mocks_json = excluded.mocks_json, steps_json = excluded.steps_json, source = excluded.source,
           region = excluded.region, content_hash = excluded.content_hash`,
      )
      .run(
        runId,
        routeId,
        s.key,
        s.name,
        s.viewports ? JSON.stringify(s.viewports) : null,
        s.ready,
        JSON.stringify(s.mocks),
        JSON.stringify(s.steps),
        s.source,
        s.shared?.region ?? null,
        s.shared?.content ?? null,
      );
    return this.getState(runId, routeId, s.key)!;
  }
  getState(runId: string, routeId: string, key: string): StateRow | null {
    const row = this.db
      .prepare('SELECT * FROM states WHERE run_id = ? AND route_id = ? AND key = ?')
      .get(runId, routeId, key) as Row | undefined;
    return row ? this.stateFrom(row) : null;
  }
  listStates(runId: string, routeId?: string): StateRow[] {
    const rows = (
      routeId
        ? this.db
            .prepare('SELECT * FROM states WHERE run_id = ? AND route_id = ? ORDER BY rowid')
            .all(runId, routeId)
        : this.db.prepare('SELECT * FROM states WHERE run_id = ? ORDER BY rowid').all(runId)
    ) as Row[];
    return rows.map((r) => this.stateFrom(r));
  }

  // ── structure facts ───────────────────────────────────────────────────
  addLinks(runId: string, edges: Edge[]): void {
    const st = this.db.prepare(
      `INSERT INTO links (run_id, from_route, to_route, region, cta, n, trigger, kind, trigger_key) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT (run_id, from_route, to_route, region) DO UPDATE SET n = n + excluded.n, cta = max(cta, excluded.cta),
         trigger = coalesce(links.trigger, excluded.trigger), kind = coalesce(links.kind, excluded.kind),
         trigger_key = coalesce(links.trigger_key, excluded.trigger_key)`,
    );
    for (const e of edges)
      st.run(
        runId,
        e.from,
        e.to,
        e.region,
        e.cta ? 1 : 0,
        e.n,
        e.trigger ?? null,
        e.kind ?? 'link',
        e.triggerKey ?? null,
      );
  }
  listLinks(runId: string): Edge[] {
    return (this.db.prepare('SELECT * FROM links WHERE run_id = ? ORDER BY rowid').all(runId) as Row[]).map(
      (r) => ({
        from: String(r.from_route),
        to: String(r.to_route),
        region: r.region as Edge['region'],
        cta: Number(r.cta) === 1,
        n: Number(r.n),
        ...(r.trigger ? { trigger: String(r.trigger) } : {}),
        ...(r.trigger_key ? { triggerKey: String(r.trigger_key) } : {}),
        ...(r.kind && r.kind !== 'link' ? { kind: String(r.kind) as NonNullable<Edge['kind']> } : {}),
      }),
    );
  }
  setRouteFacts(runId: string, routeId: string, f: RouteFacts): void {
    this.db
      .prepare(
        'INSERT INTO route_facts (route_id, run_id, facts_json) VALUES (?,?,?) ON CONFLICT (route_id) DO UPDATE SET facts_json = excluded.facts_json',
      )
      .run(routeId, runId, JSON.stringify(f));
  }
  listRouteFacts(runId: string): Map<string, RouteFacts> {
    const rows = this.db
      .prepare('SELECT route_id, facts_json FROM route_facts WHERE run_id = ?')
      .all(runId) as Row[];
    return new Map(rows.map((r) => [String(r.route_id), JSON.parse(String(r.facts_json)) as RouteFacts]));
  }
  /** Replace the stored config of a run (used to turn the design steps on for a run that already exists). */
  setRunConfig(runId: string, config: unknown): void {
    this.db.prepare('UPDATE runs SET config_json = ? WHERE id = ?').run(JSON.stringify(config), runId);
  }
  setScreenFacts(runId: string, jobId: string, f: ScreenFacts): void {
    this.db
      .prepare(
        'INSERT INTO screen_facts (job_id, run_id, facts_json) VALUES (?,?,?) ON CONFLICT (job_id) DO UPDATE SET facts_json = excluded.facts_json',
      )
      .run(jobId, runId, JSON.stringify(f));
  }
  getScreenFacts(jobId: string): ScreenFacts | null {
    const r = this.db.prepare('SELECT facts_json FROM screen_facts WHERE job_id = ?').get(jobId) as
      Row | undefined;
    return r ? ({ cssVars: [], ui: null, ...JSON.parse(String(r.facts_json)) } as ScreenFacts) : null;
  }
  setBlueprint(runId: string, source: 'auto' | 'edited', bp: unknown): void {
    this.db
      .prepare(
        'INSERT INTO blueprints (run_id, source, json, updated_at) VALUES (?,?,?,?) ON CONFLICT (run_id) DO UPDATE SET source = excluded.source, json = excluded.json, updated_at = excluded.updated_at',
      )
      .run(runId, source, JSON.stringify(bp), nowIso());
    this.event(runId, 'blueprint.set', { source });
  }
  getBlueprint(runId: string): { source: string; bp: unknown } | null {
    const r = this.db.prepare('SELECT source, json FROM blueprints WHERE run_id = ?').get(runId) as
      Row | undefined;
    return r ? { source: String(r.source), bp: JSON.parse(String(r.json)) } : null;
  }

  // ── figma nodes, events ───────────────────────────────────────────────
  setFigmaNode(runId: string, key: string, nodeId: string): void {
    this.db
      .prepare(
        'INSERT INTO figma_nodes (run_id, key, node_id) VALUES (?,?,?) ON CONFLICT (run_id, key) DO UPDATE SET node_id = excluded.node_id',
      )
      .run(runId, key, nodeId);
  }
  getFigmaNode(runId: string, key: string): string | null {
    return s(
      (
        this.db.prepare('SELECT node_id FROM figma_nodes WHERE run_id = ? AND key = ?').get(runId, key) as
          Row | undefined
      )?.node_id,
    );
  }
  setCoverage(runId: string, c: CoverageRow): void {
    this.db
      .prepare(
        `INSERT INTO coverage (run_id, key, label, status, reason, detail_json) VALUES (?,?,?,?,?,?)
         ON CONFLICT (run_id, key) DO UPDATE SET label = excluded.label, status = excluded.status,
           reason = excluded.reason, detail_json = excluded.detail_json`,
      )
      .run(
        runId,
        c.key,
        c.label.slice(0, 200),
        c.status,
        c.reason,
        c.detail ? JSON.stringify(c.detail) : null,
      );
  }
  listCoverage(runId: string): CoverageRow[] {
    return (
      this.db.prepare('SELECT * FROM coverage WHERE run_id = ? ORDER BY rowid').all(runId) as Row[]
    ).map((r) => ({
      key: String(r.key),
      label: String(r.label),
      status: r.status as CoverageStatus,
      reason: String(r.reason) as CoverageRow['reason'],
      detail: r.detail_json ? (JSON.parse(String(r.detail_json)) as Record<string, unknown>) : null,
    }));
  }
  listFigmaNodes(runId: string): Record<string, string> {
    const rows = this.db
      .prepare('SELECT key, node_id FROM figma_nodes WHERE run_id = ? ORDER BY key')
      .all(runId) as Row[];
    return Object.fromEntries(rows.map((r) => [String(r.key), String(r.node_id)]));
  }
  event(runId: string, kind: string, data?: unknown): void {
    this.db
      .prepare('INSERT INTO events (run_id, at, kind, data_json) VALUES (?,?,?,?)')
      .run(runId, nowIso(), kind, data === undefined ? null : JSON.stringify(data));
  }
  listEvents(
    runId: string,
    kind?: string,
  ): Array<{ at: string; kind: string; data: Record<string, unknown> | null }> {
    const rows = (
      kind
        ? this.db
            .prepare('SELECT at, kind, data_json FROM events WHERE run_id = ? AND kind = ? ORDER BY id')
            .all(runId, kind)
        : this.db.prepare('SELECT at, kind, data_json FROM events WHERE run_id = ? ORDER BY id').all(runId)
    ) as Row[];
    return rows.map((r) => ({
      at: String(r.at),
      kind: String(r.kind),
      data: r.data_json ? (JSON.parse(String(r.data_json)) as Record<string, unknown>) : null,
    }));
  }
}
