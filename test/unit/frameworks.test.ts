import { describe, expect, it } from 'vitest';
import { parseNextBuildManifest } from '../../src/discover/frameworks.js';

describe('parseNextBuildManifest', () => {
  it('returns static page routes only', () => {
    const js =
      'self.__BUILD_MANIFEST=function(s){return{__rewrites:{},"/":[s],"/about":[s],sortedPages:["/","/_app","/_error","/about","/blog/[slug]","/api/x","/pricing"]}}(1);';
    expect(parseNextBuildManifest(js)).toEqual(['/', '/about', '/pricing']);
  });
  it('returns [] for anything else', () => expect(parseNextBuildManifest('nope')).toEqual([]));
});
