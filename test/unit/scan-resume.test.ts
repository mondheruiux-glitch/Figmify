import { describe, expect, it } from 'vitest';
import { scanComplete } from '../../src/cli/commands/scan.js';
import { buildRunConfig } from '../../src/config/load.js';
import { Store } from '../../src/store/db.js';

const url = 'https://s.test/';
const figma = 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site';

function setup() {
  const config = buildRunConfig({ url, figma, authorized: true }, {});
  const store = new Store(':memory:');
  const run = store.createRun({
    startUrl: config.startUrl,
    fileKey: config.figma.fileKey,
    fileUrl: config.figma.fileUrl,
    config,
  });
  const job = () => {
    const r = store.upsertRoute(run.id, {
      canonical: url,
      fetchUrl: url,
      depth: 0,
      source: 'start',
      template: '/',
      ord: 0,
    });
    store.ensureJob(run.id, r.id, 'desktop', '', 0);
  };
  return { store, run, job };
}

describe('scanComplete: only a scan that got to its end may be resumed', () => {
  it('a scan killed before it planned anything is not complete', () => {
    const { store, run } = setup();
    expect(scanComplete(store, run.id)).toBe(false);
    store.event(run.id, 'scan.started');
    expect(scanComplete(store, run.id)).toBe(false);
  });
  it('a scan killed between planning pages and planning states is not complete', () => {
    const { store, run, job } = setup();
    store.event(run.id, 'scan.started');
    job();
    expect(scanComplete(store, run.id)).toBe(false);
    store.event(run.id, 'scan.done', { jobs: 1 });
    expect(scanComplete(store, run.id)).toBe(true);
  });
  it('a run made before these events existed resumes when it has jobs', () => {
    const { store, run, job } = setup();
    job();
    expect(scanComplete(store, run.id)).toBe(true);
  });
});
