import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_SOCKET_PATH, homeCheck, runtimeCheck } from '../../src/cli/commands/doctor.js';
import { pkgPath } from '../../src/root.js';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';

describe('doctor checks', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), 'lmcap-doc-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('home: writable folder is ok', () => {
    const d = tmp();
    expect(homeCheck(d, join(d, 'daemon.sock'))).toMatch(/^ok /);
  });

  it('home: a socket path over the Unix limit fails and names the fix', () => {
    const d = tmp();
    const long = join(d, 'x'.repeat(MAX_SOCKET_PATH), 'daemon.sock');
    expect(homeCheck(d, long)).toMatch(/^fail: .*LMCAP_HOME/);
  });

  it('home: a folder that cannot be created fails', () => {
    const d = tmp();
    const file = join(d, 'file');
    writeFileSync(file, 'x');
    expect(homeCheck(join(file, 'sub'), join(d, 's'))).toMatch(/^fail: /);
  });

  it('runtime: a development checkout has no stamp and is ok', () => {
    const stamp = pkgPath('.lmcap-built');
    const had = existsSync(stamp) ? readFileSync(stamp, 'utf8') : null;
    if (had !== null) unlinkSync(stamp);
    try {
      expect(runtimeCheck()).toMatch(/^ok .*development checkout/);
    } finally {
      if (had !== null) writeFileSync(stamp, had);
    }
  });

  it('runtime: a stamp from another version fails', () => {
    const stamp = pkgPath('.lmcap-built');
    const had = existsSync(stamp) ? readFileSync(stamp, 'utf8') : null;
    writeFileSync(stamp, '0.0.0-old\n');
    try {
      expect(runtimeCheck()).toMatch(/^fail: installed 0\.0\.0-old/);
    } finally {
      if (had === null) unlinkSync(stamp);
      else writeFileSync(stamp, had);
    }
  });
});
