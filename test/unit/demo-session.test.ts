import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeDemoSession } from '../../src/capture/demo-session.js';

const file = () => join(mkdtempSync(join(tmpdir(), 'lmc-')), 'site.json');
const seed = { localStorage: { session: { email: 'demo@example.com' } } };

describe('demo session', () => {
  it('writes browser storage for the site origin, and can be rewritten', () => {
    const f = file();
    expect(writeDemoSession(f, 'https://a.example/pages/x', seed)).toEqual({ keys: 1 });
    expect(JSON.parse(readFileSync(f, 'utf8')).origins).toEqual([
      {
        origin: 'https://a.example',
        localStorage: [{ name: 'session', value: '{"email":"demo@example.com"}' }],
      },
    ]);
    expect(writeDemoSession(f, 'https://a.example', seed)).toEqual({ keys: 1 });
  });

  it('never replaces a saved login, and takes no cookies', () => {
    const f = file();
    writeFileSync(f, '{}');
    expect(() => writeDemoSession(f, 'https://a.example', seed)).toThrow(/LMC-CFG-001/);
    expect(() => writeDemoSession(file(), 'https://a.example', { cookies: [] })).toThrow(/LMC-CFG-001/);
  });
});
