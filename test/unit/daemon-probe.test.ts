import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { socketLive } from '../../src/daemon/probe.js';

describe('socketLive', () => {
  it('tells a live listener from a missing or stale socket', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-sock-'));
    const path = join(dir, 'd.sock');
    try {
      expect(await socketLive(path)).toBe(false);
      const server = createServer();
      await new Promise<void>((r) => server.listen(path, r));
      expect(await socketLive(path)).toBe(true);
      await new Promise<void>((r) => server.close(() => r()));
      expect(await socketLive(path)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
