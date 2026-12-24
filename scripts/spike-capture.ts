// One-off proof: inject Figma's capture script into a live page with Playwright.
// Usage: node scripts/spike-capture.ts <url> <generate-response.txt> [api|hash] [apiCall]
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [url, responsePath, strategy = 'api', apiCall = 'figma.captureForDesign'] = process.argv.slice(2);
if (!url || !responsePath)
  throw new Error('usage: spike-capture.ts <url> <response.txt> [api|hash] [apiCall]');
const text = readFileSync(responsePath, 'utf8');
const captureId = text.match(/captureId["'`\s:=]+([A-Za-z0-9_-]{8,128})/)?.[1];
const scriptUrl = text.match(/https:\/\/[^\s"'`<>)]+\.js\b/)?.[0];
const endpointParam = text.match(/figmaendpoint=([^&\s"'`<>)]+)/)?.[1];
const endpointFull = endpointParam
  ? decodeURIComponent(endpointParam)
  : text.match(/https:\/\/[^\s"'`<>)]+\/submit\b/)?.[0];
const endpoint = endpointFull?.split('?')[0];
console.log(JSON.stringify({ captureId, scriptUrl, endpoint, endpointFull, strategy, apiCall }));
if (!captureId || !scriptUrl || !endpoint || !endpointFull) {
  console.error('Could not read the contract from the answer. Fill contract/figma-contract.json by hand.');
  process.exit(2);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
const page = await context.newPage();
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
const source = await (await fetch(scriptUrl)).text();
const submitted = page.waitForResponse(
  (r) => r.url().startsWith(endpoint) && r.request().method() === 'POST',
  { timeout: 90_000 },
);
submitted.catch(() => {});

let started: Promise<unknown>;
if (strategy === 'hash') {
  await page.evaluate(
    ({ id, ep }) =>
      history.replaceState(
        history.state,
        '',
        `${location.pathname}${location.search}#figmacapture=${id}&figmaendpoint=${encodeURIComponent(ep)}&figmadelay=0`,
      ),
    { id: captureId, ep: endpointFull },
  );
  started = page.addScriptTag({ content: source });
} else {
  await page.addScriptTag({ content: source });
  started = page.evaluate(
    ({ fnPath, args }) => {
      const parts = fnPath.split('.');
      const owner = parts.slice(0, -1).reduce<any>((o, k) => o?.[k], window);
      const fn = owner?.[parts.at(-1)!];
      if (typeof fn !== 'function') throw new Error(`capture API missing: ${fnPath}`);
      return fn.call(owner, args);
    },
    { fnPath: apiCall, args: { captureId, endpoint: endpointFull, selector: 'body' } },
  );
}
const startFailure = started.then(
  () => new Promise<never>(() => {}),
  (err: unknown) => {
    throw err;
  },
);
const res = await Promise.race([submitted, startFailure]);
const sizes = await res.request().sizes();
console.log(
  JSON.stringify({ status: res.status(), uploadBytes: sizes.requestBodySize, ms: Date.now() - t0 }),
);
await browser.close();
