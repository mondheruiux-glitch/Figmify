import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BrowserPool } from '../../browser/pool.js';
import { NetworkTracker } from '../../browser/network-tracker.js';
import { authFileFor } from '../../capture/session.js';
import { parseFigmaFileUrl } from '../../config/figma-url.js';
import { PRESETS } from '../../config/viewports.js';
import { collectPageFacts } from '../../discover/page-facts.js';
import { ESTIMATE_DEFAULTS, estimateRun, hasSignIn, parseSiteUrl } from '../../discover/preflight.js';
import { AppError } from '../../errors.js';
import { collectAuthButtons } from '../../interactions/page-wizard.js';
import { paths } from '../../paths.js';
import { noteStart } from '../../relay/approvals.js';
import { collectSitemapUrls } from '../../url/sitemap.js';
import { parseRobots, robotsAllows, type RobotsRules } from '../../url/robots.js';
import type { Scope } from '../../url/scope.js';
import { emit } from '../output.js';

/**
 * Looks before asking the user anything: is the Figma link a Design file, does the site answer, how big is it,
 * does it have a sign-in. It loads the start page once and reads robots.txt and the sitemap: it does not crawl,
 * click or capture, so it needs no authorization. The numbers are for the one question the user is asked.
 */
export async function preflight(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { url: { type: 'string' }, figma: { type: 'string' } },
    strict: true,
  });
  if (!values.url || !values.figma)
    throw new Error('usage: lmcap preflight --url <site> --figma <design-url>');
  const site = parseSiteUrl(values.url);
  if (!site) throw new AppError('LMC-CFG-001', 'the site address must start with http:// or https://');
  const { fileKey } = parseFigmaFileUrl(values.figma);
  const origin = site.origin;
  const warnings: string[] = [];

  const scope: Scope = { origins: [origin], pathPrefixes: [], include: [], exclude: [], hashRouting: 'auto' };
  const pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 20_000,
    actionTimeoutMs: 5000,
    guard: {
      scope,
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
  try {
    const vp = PRESETS.desktop!;
    const ctx = await pool.context(vp, 'discover');
    const get = async (u: string) => {
      const r = await ctx.request.get(u, { timeout: 10_000, failOnStatusCode: false });
      return { status: r.status(), body: await r.body() };
    };

    let robots: RobotsRules | null = null;
    const rb = await get(`${origin}/robots.txt`).catch(() => null);
    if (rb?.status === 200) robots = parseRobots(rb.body.toString('utf8'), origin);
    const allow = robots ? (p: string) => robotsAllows(robots!, p) : undefined;
    const startPath = `${site.pathname}${site.search}`;
    const robotsVerdict = !robots ? 'none' : robotsAllows(robots, startPath) ? 'allows' : 'disallows';
    if (robotsVerdict === 'disallows')
      warnings.push('robots.txt disallows the start page; lmcap honors it by default');

    const page = await pool.newPage(vp, 'discover');
    const tracker = new NetworkTracker(page);
    let status = 0;
    let finalUrl = site.href;
    try {
      const resp = await page.goto(site.href, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      status = resp?.status() ?? 0;
      finalUrl = page.url();
    } catch (e) {
      const blocked = /ERR_BLOCKED_BY_CLIENT/.test(String(e));
      throw new AppError(
        blocked ? 'LMC-NAV-003' : 'LMC-NAV-001',
        blocked ? 'the site sends visitors to another origin; use that address' : String(e).slice(0, 160),
      );
    }
    const finalOrigin = new URL(finalUrl).origin;
    if (finalOrigin !== origin)
      throw new AppError('LMC-NAV-003', `the site redirects to ${new URL(finalUrl).host}; use that address`);
    const needsLogin = status === 401 || status === 403;
    if (status >= 400 && !needsLogin) throw new AppError('LMC-NAV-002', `HTTP ${status}`, status >= 500);

    await tracker.quiet(300, 3000);
    const facts = await page.evaluate(collectPageFacts, 3);
    const authButtons = (await page.evaluate(collectAuthButtons, false)).length;
    await page.close().catch(() => {});

    const smap = await collectSitemapUrls(origin, robots, get, { maxUrls: 5000, maxFiles: 5 }).catch(
      () => [] as string[],
    );
    const basis = smap.length ? 'sitemap' : 'home-page links';
    // Both: a sitemap often leaves out the posts the page itself links to.
    const estimate = estimateRun([...smap, ...facts.links], site.href, scope, {
      ...(allow ? { robotsAllow: allow } : {}),
      ...ESTIMATE_DEFAULTS,
      basis,
    });
    const signIn = hasSignIn({ password: facts.signals.password, authButtons, links: facts.links });
    const savedLogin = existsSync(authFileFor(paths(), site.href));
    if (needsLogin) warnings.push(`the start page answers HTTP ${status}: it needs a login`);
    if (signIn && !savedLogin)
      warnings.push('the site has accounts and no login is saved; signed-in screens need one');

    noteStart(fileKey);
    emit({
      ok: true,
      host: site.host,
      fileKey,
      fileType: 'design',
      reachable: !needsLogin,
      status,
      title: facts.title.replace(/\s+/g, ' ').trim().slice(0, 60),
      robots: robotsVerdict,
      framework: facts.nextBuildId ? 'next' : null,
      signIn,
      savedLogin,
      needsLogin,
      estimate,
      warnings,
    });
  } finally {
    await pool.close();
  }
}
