/**
 * What one run has already fetched and shrunk, so that the next screen with the same picture costs nothing.
 * Owned by one run and never shared: a run can have a login.
 */
export interface CachedImage {
  body: Buffer;
  type: string;
  /** For a small copy: how much less the capture sends than with the original, as base64. */
  saved?: number;
}

const MAX_BYTES = 256 * 1024 * 1024;

export class ImageCache {
  /** `null`: looked at before, and not worth shrinking. */
  private readonly items = new Map<string, CachedImage | null>();
  private bytes = 0;

  constructor(private readonly maxBytes = MAX_BYTES) {}

  get(key: string): CachedImage | null | undefined {
    return this.items.get(key);
  }

  set(key: string, value: CachedImage | null): void {
    const size = (k: string, v: CachedImage | null) => k.length + (v?.body.length ?? 0);
    const old = this.items.get(key);
    if (old !== undefined) this.bytes -= size(key, old);
    this.items.delete(key);
    if (size(key, value) > this.maxBytes) return;
    this.items.set(key, value);
    this.bytes += size(key, value);
    // Oldest out first: a map keeps the order things were put in.
    for (const [k, v] of this.items) {
      if (this.bytes <= this.maxBytes) break;
      this.items.delete(k);
      this.bytes -= size(k, v);
    }
  }
}
