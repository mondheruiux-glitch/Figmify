import { parseArgs } from 'node:util';
import { NetworkTracker } from '../../browser/network-tracker.js';
import { finalCheck } from '../../capture/complete.js';
import { navigate } from '../../capture/navigate.js';
import type { Completeness } from '../../capture/page-completeness.js';
import { settle } from '../../capture/page-scripts.js';
import { makeReady, readyOptionsFor } from '../../capture/ready.js';
import { buildRunConfig } from '../../config/load.js';
import type { Viewport } from '../../config/viewports.js';
import { loadContract } from '../../figma/contract.js';
import { createRuntime, type Runtime } from '../../runtime.js';
import { emit } from '../output.js';

const NO_FILE = 'https://www.figma.com/design/0000000000000000000000/probe'; // never contacted

export interface ProbeResult {
  viewport: string;
  finalUrl: string;
  readyMs: number;
  steps: Record<string, number>;
  completeness: Completeness;
  warnings: string[];
}

export async function probeViewport(rt: Runtime, url: string, vp: Viewport): Promise<ProbeResult> {
  const page = await rt.pool.newPage(vp, 'capture');
  const tracker = new NetworkTracker(page);
  try {
    const nav = await navigate(page, url, rt.scope, { timeoutMs: rt.config.run.navTimeoutMs });
    const ro = readyOptionsFor(rt.config, nav.finalUrl);
    const ready = await makeReady(page, tracker, ro);
    await page.evaluate(settle);
    const completeness = await finalCheck(page, tracker, ro);
    return {
      viewport: vp.id,
      finalUrl: nav.finalUrl,
      readyMs: ready.ms,
      steps: ready.steps,
      completeness,
      warnings: ready.warnings,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/** Shows what lmcap would capture, and whether anything is still empty or hidden. No Figma, no capture ID. */
export async function probe(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      viewports: { type: 'string' },
      authorized: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (!values.url)
    throw new Error('usage: lmcap probe --url <page> --authorized [--viewports desktop,mobile]');
  const config = buildRunConfig({
    url: values.url,
    figma: NO_FILE,
    authorized: values.authorized,
    ...(values.viewports ? { viewports: values.viewports } : {}),
  });
  const rt = createRuntime(config, loadContract());
  try {
    for (const vp of config.viewports) {
      emit(await probeViewport(rt, values.url, vp));
    }
  } finally {
    await rt.close();
  }
}
