import { describe, expect, it } from 'vitest';
import { etaOf } from '../../src/eta.js';

const done = (wallMs: number) => ({ status: 'completed' as const, timings: { wallMs } });
const queued = { status: 'queued' as const, timings: null };

describe('etaOf', () => {
  it('says nothing before five screens are finished', () => {
    expect(etaOf([done(40_000), done(40_000), done(40_000), done(40_000), queued])).toBeNull();
  });

  it('is the screens left times the median time of one, so a single slow screen does not decide it', () => {
    const jobs = [done(30_000), done(40_000), done(40_000), done(50_000), done(600_000)];
    expect(etaOf([...jobs, ...Array.from({ length: 30 }, () => queued)])).toEqual({
      screensLeft: 30,
      minutes: 20,
    });
  });

  it('is not given when nothing is left', () => {
    expect(etaOf(Array.from({ length: 6 }, () => done(1000)))).toBeNull();
  });
});
