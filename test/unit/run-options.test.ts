import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nextLevel } from '../../src/capture/lighten.js';
import { recapture } from '../../src/cli/commands/recapture.js';
import { paths } from '../../src/paths.js';
import { planJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { siblingLogins } from '../../src/capture/sibling-logins.js';
import { changedOptions } from '../../src/config/changed-options.js';
import { buildRunConfig } from '../../src/config/load.js';

const config = (more: Record<string, string> = {}) =>
  buildRunConfig({
    url: 'https://app.example.com/',
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
    viewports: 'desktop,mobile',
    ...more,
  });

describe('changedOptions', () => {
  it('is empty for the same call and ignores the batch size', () => {
    expect(changedOptions(config(), config({ batch: '2' }))).toEqual([]);
  });
  it('names each option a resumed run will not take', () => {
    const out = changedOptions(config(), config({ viewports: 'desktop', maxPages: '3' }));
    expect(out.map((o) => o.option)).toEqual(['--viewports', '--max-pages']);
    expect(out[0]).toMatchObject({ run: '["desktop","mobile"]', now: '["desktop"]' });
  });
});

describe('sizes', () => {
  it('looks for menus and form steps at the size that was chosen, also when it is only the tablet', () => {
    expect(config({ viewports: 'tablet' }).interactions.viewports).toEqual(['tablet']);
    expect(config({ viewports: '1280x800' }).interactions.viewports).toEqual(['1280x800']);
    expect(config({ viewports: 'tablet,mobile' }).interactions.viewports).toEqual(['desktop', 'mobile']);
  });
  it('takes how many pages of a kind to keep', () => {
    expect(config().discovery.samplesPerTemplate).toBe(1);
    expect(config({ samples: '3' }).discovery.samplesPerTemplate).toBe(3);
    expect(config({ samples: 'all' }).discovery.samplesPerTemplate).toBe(2000);
    expect(() => config({ samples: 'some' })).toThrow(/LMC-CFG-001/);
  });
});

describe('siblingLogins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lmcap-auth-'));
  for (const f of ['auth.example.com', 'other.co.uk', 'login.shop.co.uk', 'auth.example.com.meta'])
    writeFileSync(join(dir, `${f}.json`), '{}');
  it('finds a login of another host of the same site', () => {
    expect(siblingLogins(dir, 'https://app.example.com/')).toEqual(['auth.example.com']);
    expect(siblingLogins(dir, 'https://shop.co.uk/')).toEqual(['login.shop.co.uk']);
  });
  it('suggests nothing for other sites, addresses or a missing folder', () => {
    expect(siblingLogins(dir, 'https://app.other.org/')).toEqual([]);
    expect(siblingLogins(dir, 'http://127.0.0.1:4600/')).toEqual([]);
    expect(siblingLogins(join(dir, 'none'), 'https://app.example.com/')).toEqual([]);
  });
});

describe('nextLevel', () => {
  it('lightens harder when the page could not be read in time', () => {
    const err = { code: 'LMC-CAP-002', message: 'timed out waiting for the upload to start' };
    expect(nextLevel(0, err)).toBe(1);
  });
});

describe('recapture --failed-verify', () => {
  it('requeues a screen that failed its Figma check, once', async () => {
    const home = mkdtempSync(join(tmpdir(), 'lmcap-verify-'));
    process.env.LMCAP_HOME = home;
    const store = new Store(paths().db);
    const c = config();
    const run = store.createRun({ startUrl: c.startUrl, fileKey: 'k', fileUrl: 'u', config: c });
    const route = store.upsertRoute(run.id, {
      canonical: c.startUrl,
      fetchUrl: c.startUrl,
      depth: 0,
      source: 'start',
      template: '/',
      ord: 0,
    });
    store.updateRoute(route.id, { status: 'keep' });
    planJobs(store, run.id, c);
    const job = store.listJobs(run.id)[0]!;
    const L = { maxAttempts: 3, maxPolls: 10 };
    const complete = () => {
      store.applyJobEvent(job.id, { type: 'assign', captureId: `c-${Math.random()}` }, L);
      store.applyJobEvent(job.id, { type: 'submitted' }, L);
      store.applyJobEvent(job.id, { type: 'completed', nodeId: '1:2' }, L);
      store.setVerify(job.id, { ok: false, reasons: ['1 empty blocks'] });
    };
    const status = () => store.listJobs(run.id)[0]!.status;
    complete();
    await recapture(['--run', run.id, '--failed-verify']);
    expect(status()).toBe('queued');
    complete();
    await recapture(['--run', run.id, '--failed-verify']);
    expect(status()).toBe('completed');
    store.close();
  });
});
