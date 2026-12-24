import type { BrowserContext } from 'playwright';
import type { Viewport } from '../config/viewports.js';

const CACHEABLE = new Set(['stylesheet', 'script', 'font', 'image']);
const MAX_ENTRY = 20 * 1024 * 1024;

interface Entry {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** In-memory LRU of static GET responses, shared by every capture context of a daemon. */
export class AssetCache {
  private readonly map = new Map<string, Entry>();
  private bytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(private readonly maxBytes = 512 * 1024 * 1024) {}

  stats() {
    return { hits: this.hits, misses: this.misses, bytes: this.bytes, entries: this.map.size };
  }

  async install(ctx: BrowserContext, vp: Viewport): Promise<void> {
    const uaClass = vp.isMobile ? 'm' : 'd';
    await ctx.route('**/*', async (route, request) => {
      if (request.method() !== 'GET' || !CACHEABLE.has(request.resourceType())) return route.fallback();
      const url = request.url();
      const uaKey = `${url}|${uaClass}`;
      const hitKey = this.map.has(url) ? url : this.map.has(uaKey) ? uaKey : undefined;
      const hit = hitKey ? this.map.get(hitKey) : undefined;
      if (hit && hitKey) {
        this.hits++;
        this.map.delete(hitKey); // LRU touch
        this.map.set(hitKey, hit);
        return route.fulfill({ status: hit.status, headers: hit.headers, body: hit.body });
      }
      let res;
      try {
        res = await route.fetch();
      } catch {
        return route.fallback();
      }
      this.misses++;
      const body = await res.body();
      const headers = res.headers();
      const cc = headers['cache-control'] ?? '';
      if (res.status() === 200 && !/no-store|private/i.test(cc) && body.length <= MAX_ENTRY) {
        const key = /user-agent/i.test(headers['vary'] ?? '') ? uaKey : url;
        this.put(key, { status: 200, headers, body });
      }
      return route.fulfill({ response: res, body });
    });
  }

  private put(key: string, e: Entry) {
    const prev = this.map.get(key);
    if (prev) {
      this.bytes -= prev.body.length;
      this.map.delete(key);
    }
    this.map.set(key, e);
    this.bytes += e.body.length;
    for (const [k, v] of this.map) {
      if (this.bytes <= this.maxBytes) break;
      this.map.delete(k);
      this.bytes -= v.body.length;
    }
  }
}
