import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { figmaScript } from '../../src/cli/commands/figma.js';
import { renderScript } from '../../src/figma/organizer.js';

type Fake = {
  root: {
    children: Array<{ name: string }>;
    getSharedPluginData: (ns: string, k: string) => string;
    setSharedPluginData: (ns: string, k: string, v: string) => void;
  };
};

function fileWith(
  pages: string[],
  mode: 'edit' | 'throw' | 'ignore',
): { figma: Fake; store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    figma: {
      root: {
        children: pages.map((name) => ({ name })),
        getSharedPluginData: (ns, k) => store.get(`${ns}/${k}`) ?? '',
        setSharedPluginData: (ns, k, v) => {
          if (mode === 'throw') throw new Error('Cannot write to a file you can only view');
          if (mode === 'ignore') return;
          if (v === '') store.delete(`${ns}/${k}`);
          else store.set(`${ns}/${k}`, v);
        },
      },
    },
  };
}

const run = async (f: Fake) =>
  (await vm.runInNewContext(
    `(async () => { ${renderScript('figma/probe-file.js', { host: 'shop.test', nonce: 'n1' })} })()`,
    { figma: f },
  )) as { pages: number; hostPages: number; canEdit: boolean; why: string | null };

describe('figma/probe-file.js', () => {
  it('an editable file: canEdit, and the marker is gone afterwards', async () => {
    const { figma, store } = fileWith(
      ['Design', 'LMCAP · shop.test · 2026-12-20', 'LMCAP · other.test · x'],
      'edit',
    );
    expect(await run(figma)).toEqual({ pages: 3, hostPages: 1, canEdit: true, why: null });
    expect(store.size).toBe(0);
  });

  it('keeps a marker that was there before', async () => {
    const { figma, store } = fileWith(['Design'], 'edit');
    store.set('lmcap/probe', 'earlier');
    await run(figma);
    expect(store.get('lmcap/probe')).toBe('earlier');
  });

  it('a view-only file that throws on the write: canEdit false with the reason', async () => {
    const r = await run(fileWith(['Design'], 'throw').figma);
    expect(r.canEdit).toBe(false);
    expect(r.why).toMatch(/only view/);
  });

  it('a view-only file that ignores the write silently: canEdit false', async () => {
    const r = await run(fileWith(['Design'], 'ignore').figma);
    expect(r).toMatchObject({ canEdit: false, why: 'the change was ignored' });
  });
});

describe('lmcap figma-script probe-file', () => {
  afterEach(() => vi.restoreAllMocks());

  it('needs no run: prints the code with the site host', async () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => {
      out.push(String(c));
      return true;
    });
    await figmaScript(['probe-file', '--url', 'https://shop.test/a/b']);
    const code = out.join('');
    expect(code).toContain('"host":"shop.test"');
    expect(code).toContain('setSharedPluginData');
  });

  it('without --url it says what is missing', async () => {
    await expect(figmaScript(['probe-file'])).rejects.toMatchObject({ code: 'LMC-RUN-002' });
  });
});
