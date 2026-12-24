import { rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { authFileFor, runLogin } from '../../capture/session.js';
import { daemonRequest } from '../../daemon/client.js';
import { paths } from '../../paths.js';
import { emit } from '../output.js';

export async function login(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      site: { type: 'string' },
      'success-url': { type: 'string' },
      'login-path': { type: 'string' },
    },
    strict: true,
  });
  if (!values.url)
    throw new Error(
      'usage: lmcap login --url <site or login page> [--site <site to scan>] [--success-url "/dashboard/**"] [--login-path "/login*"]',
    );
  const p = paths();
  // The login page can be on another host (auth.example.com) than the site that is scanned.
  const outFile = authFileFor(p, values.site ?? values.url);
  const res = await runLogin({
    url: values.url,
    profileDir: p.profile,
    outFile,
    ...(values['success-url'] ? { successUrl: values['success-url'] } : {}),
    waitForUser: async () => {
      const rl = createInterface({ input: process.stdin, output: process.stderr });
      await rl.question(
        'Log in in the browser window that opened. When you see the logged-in page, press Enter here. ',
      );
      rl.close();
    },
  });
  // A real login replaces any demo session, so its "demo" mark must go.
  rmSync(outFile.replace(/\.json$/, '.meta.json'), { force: true });
  if (values['login-path'])
    writeFileSync(
      outFile.replace(/\.json$/, '.meta.json'),
      JSON.stringify({ loginUrlPattern: values['login-path'] }),
      { mode: 0o600 },
    );
  await daemonRequest(p.socket, '/reset', {}).catch(() => undefined); // a running daemon reloads sessions
  emit({ saved: true, file: outFile, cookies: res.cookies, origins: res.origins }); // counts only, never values
}
