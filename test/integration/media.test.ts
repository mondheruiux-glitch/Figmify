import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isBlank, pictureMedia } from '../../src/capture/media.js';
import { imageDiff } from '../../src/capture/page-lighten.js';
import { videosReady } from '../../src/capture/page-media.js';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest } from '../../src/daemon/client.js';
import { startDaemon, type CaptureOutcome } from '../../src/daemon/server.js';
import { Store } from '../../src/store/db.js';
import { startFakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let browser: Browser;
beforeAll(async () => {
  fx = await startFixtureServer();
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await fx.close();
});
const url = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

describe('pictures for what has no layers', () => {
  for (const vp of [
    { width: 1200, height: 700, deviceScaleFactor: 1 },
    { width: 390, height: 700, deviceScaleFactor: 3 },
  ])
    it(`a video, canvases and an embedded page look the same as pictures (${vp.width} px)`, async () => {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: vp.deviceScaleFactor });
      const page = await ctx.newPage();
      await page.goto(`${fx.base}/media`);
      expect(await page.evaluate(videosReady, 3000)).toBe(1);
      const before = await page.screenshot({ fullPage: true });
      const r = await pictureMedia(page);
      // The blocked player shows nothing: it is counted, and left as it is. The unused canvas is not a loss.
      expect(r).toEqual({ pictures: 4, empty: 1 });
      const after = await page.screenshot({ fullPage: true });
      expect(await page.evaluate(imageDiff, { a: url(before), b: url(after) })).toBeLessThan(0.01);
      const state = await page.evaluate(() => {
        const shown = (el: Element) => el.getClientRects().length > 0;
        const pics = [
          ...Array.from(document.querySelectorAll('img[data-lmcap-media]')),
          ...Array.from(
            document.querySelector('shadow-player')!.shadowRoot!.querySelectorAll('img[data-lmcap-media]'),
          ),
        ] as HTMLImageElement[];
        // The title over the video is still text, and is not in the picture of the video.
        const hero = pics[0]!;
        const cv = document.createElement('canvas');
        cv.width = hero.naturalWidth;
        cv.height = hero.naturalHeight;
        const g = cv.getContext('2d')!;
        g.drawImage(hero, 0, 0);
        const box = hero.getBoundingClientRect();
        const title = document.querySelector('h1')!.getBoundingClientRect();
        const k = hero.naturalWidth / box.width;
        const at = g.getImageData((title.left + 3 - box.left) * k, (title.top + 3 - box.top) * k, 1, 1).data;
        return {
          video: shown(document.querySelector('video')!),
          title: document.querySelector('h1')!.innerText,
          alts: pics.map((p) => p.alt),
          white: at[0]! > 200 && at[1]! > 200 && at[2]! > 200,
          left: document.getElementById('lmcap-isolate'),
          blocked: shown(document.getElementById('blocked')!),
        };
      });
      expect(state).toEqual({
        video: false,
        title: 'Over the video',
        alts: ['', '', 'Map', ''],
        white: false,
        left: null,
        blocked: true,
      });
      await ctx.close();
    });
});

describe('a blank page is never sent to Figma', () => {
  it('tells an empty page from one with few words or content further down', async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    const blank = async (html: string) => {
      await page.setContent(html);
      return isBlank(page);
    };
    expect(await blank('')).toBe(true);
    expect(await blank('<body style="background:#123"><p style="opacity:0">Never faded in</p>')).toBe(true);
    expect(await blank('<p>Sold out</p>')).toBe(false);
    expect(await blank('<div style="height:1500px"></div><p>Below the fold</p>')).toBe(false);
    expect(await blank('<div style="width:300px;height:200px;background:#c00"></div>')).toBe(false);
    await page.close();
  });

  it('waits for late content, runs the animations when they were needed, and else fails with LMC-CAP-007', async () => {
    const ff = await startFakeFigma();
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-'));
    const [socketPath, dbPath] = [join(dir, 'd.sock'), join(dir, 'lmcap.db')];
    const daemon = await startDaemon({
      socketPath,
      dbPath,
      contract: ff.contract,
      idleMs: 60_000,
      blankWaitMs: 2000,
    });
    const store = new Store(dbPath);
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop',
    });
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    const jobs = ['/media', '/blank?after=2200', '/blank?needs=motion', '/blank'].map((path, ord) => {
      const at = `${fx.base}${path}`;
      const r = store.upsertRoute(run.id, {
        canonical: at,
        fetchUrl: at,
        depth: 1,
        source: 'link',
        template: path,
        ord,
      });
      return store.ensureJob(run.id, r.id, 'desktop', '', ord);
    });
    const capture = async (ids: string[]) =>
      (
        await daemonRequest<{ results: CaptureOutcome[] }>(socketPath, '/capture', {
          runId: run.id,
          pairs: ids.map((jobId) => ({ jobId, captureId: ff.issue() })),
        })
      ).results.map((r) => [r.ok, r.code ?? null, r.retryable ?? null]);
    try {
      const [media, late, motion, never] = jobs.map((j) => j.id) as [string, string, string, string];
      expect(await capture([media, late, motion, never])).toEqual([
        [true, null, null],
        [true, null, null],
        [false, 'LMC-CAP-007', true],
        [false, 'LMC-CAP-007', true],
      ]);
      expect(store.getJob(media).timings).toMatchObject({ mediaPictures: 4, mediaEmpty: 1 });
      // One retry with the animations running; blank again is an answer, not a reason to go on trying.
      expect(await capture([motion, never])).toEqual([
        [true, null, null],
        [false, 'LMC-CAP-007', false],
      ]);
      expect(store.getJob(never)).toMatchObject({ status: 'failed', errorCode: 'LMC-CAP-007' });
      expect(ff.submissions.filter((s) => s.text.includes('Here it is'))).toHaveLength(2);
      expect(ff.submissions).toHaveLength(3);
    } finally {
      store.close();
      await daemon.close();
      await ff.close();
    }
  });
});
