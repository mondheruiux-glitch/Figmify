import { describe, expect, it } from 'vitest';
import { ImageCache } from '../../src/capture/image-cache.js';

const image = (bytes: number) => ({ body: Buffer.alloc(bytes), type: 'image/png' });

describe('ImageCache', () => {
  it('puts the oldest out when it is full, and remembers what is not worth shrinking', () => {
    const cache = new ImageCache(250);
    cache.set('a', image(100));
    cache.set('b', image(100));
    cache.set('none', null);
    cache.set('c', image(100));
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')?.body.length).toBe(100);
    expect(cache.get('none')).toBeNull();
    expect(cache.get('c')).toBeDefined();
  });

  it('never keeps one larger than the whole cache', () => {
    const cache = new ImageCache(50);
    cache.set('small', image(10));
    cache.set('huge', image(100));
    expect(cache.get('huge')).toBeUndefined();
    expect(cache.get('small')).toBeDefined();
  });
});
