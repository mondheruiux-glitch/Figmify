import { describe, expect, it } from 'vitest';
import { changedFraction, clickableIsSafe, locatorFor } from '../../src/discover/click-probe.js';
import { simhash64 } from '../../src/discover/fingerprint.js';
import {
  isSoft404,
  NOT_FOUND_PHRASE,
  randomPaths,
  wordsOf,
  type NotFoundFingerprint,
} from '../../src/discover/soft404.js';
import type { Clickable } from '../../src/discover/page-clickables.js';

const fp = (text: string, h1 = 'page not found'): NotFoundFingerprint => ({
  url: 'http://s.test/__lmcap-aaaa',
  status: 200,
  finalCanonical: 'http://s.test/__lmcap-aaaa',
  textHash: 'hash-404',
  simhash: simhash64(wordsOf(text)),
  text,
  h1,
});
const NOT_FOUND_TEXT =
  'acme page not found the page you asked for does not exist go back to the home page or search the help center';

describe('soft-404 detection', () => {
  it('asks for two random addresses: the top and one under the start page folder', () => {
    let n = 0;
    expect(randomPaths('http://s.test/', () => `r${n++}`)).toEqual(['/__lmcap-r0']);
    n = 0;
    expect(randomPaths('http://s.test/spa/', () => `r${n++}`)).toEqual(['/__lmcap-r0', '/spa/__lmcap-r1']);
  });

  it('rejects a page whose text digest is the not-found digest', () => {
    expect(isSoft404({ textHash: 'hash-404' }, [fp(NOT_FOUND_TEXT)])).toBe(true);
    expect(isSoft404({ textHash: 'other' }, [fp(NOT_FOUND_TEXT)])).toBe(false);
  });

  it('rejects a near copy of the not-found text only when it also says so', () => {
    const near = NOT_FOUND_TEXT.replace('acme', 'beta');
    const subject = { textHash: 'x', textSimhash: simhash64(wordsOf(near)), textSample: near };
    expect(isSoft404(subject, [fp(NOT_FOUND_TEXT)])).toBe(true);
    // the same words without any not-found phrase and without the heading: a thin real page, kept
    const thin = 'acme the you asked for go back to the home or search the help center';
    const quiet = { textHash: 'x', textSimhash: simhash64(wordsOf(NOT_FOUND_TEXT)), textSample: thin };
    expect(isSoft404(quiet, [fp(NOT_FOUND_TEXT, 'welcome')])).toBe(false);
  });

  it('keeps a real page that merely shares the 404 page layout (different text)', () => {
    const real = 'acme settings notification schedule default language and time zone live here';
    const subject = { textHash: 'x', textSimhash: simhash64(wordsOf(real)), textSample: real };
    expect(isSoft404(subject, [fp(NOT_FOUND_TEXT)])).toBe(false);
  });

  it('uses the fingerprint heading as the phrase', () => {
    const heading = 'oops nothing here';
    const text = `acme ${heading} please use the menu`;
    const f = fp(text, heading);
    const subject = { textHash: 'x', textSimhash: simhash64(wordsOf(text)), textSample: text };
    expect(NOT_FOUND_PHRASE.test(text)).toBe(false);
    expect(isSoft404(subject, [f])).toBe(true);
  });

  it('an empty not-found page says nothing about a page the site links to, only about a guessed address', () => {
    const empty = { textHash: 'hash-404' };
    expect(isSoft404(empty, [fp('', '')], true)).toBe(false);
    expect(isSoft404(empty, [fp('', '')])).toBe(true);
    expect(isSoft404(empty, [fp('Not found', '')], true)).toBe(true);
    expect(isSoft404(empty, [fp(NOT_FOUND_TEXT)], true)).toBe(true);
  });

  it('with no fingerprint nothing is rejected', () => {
    expect(isSoft404({ textHash: 'hash-404' }, [])).toBe(false);
  });
});

describe('click probe helpers', () => {
  it('changedFraction: 0 for the same words, near 1 for different ones', () => {
    expect(changedFraction(['a', 'b'], ['b', 'a'])).toBe(0);
    expect(changedFraction(['a', 'b'], ['c', 'd'])).toBe(1);
    expect(changedFraction(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'e'])).toBeCloseTo(2 / 5);
    expect(changedFraction([], [])).toBe(0);
  });

  const c = (p: Partial<Clickable>): Clickable => ({
    key: 'body > main > div',
    label: 'See plans',
    role: null,
    tag: 'div',
    type: null,
    href: null,
    inForm: false,
    testId: null,
    region: 'main',
    explorer: false,
    ...p,
  });

  it('never clicks what changes something, submits a form or has no name', () => {
    expect(clickableIsSafe(c({}))).toBe(true);
    for (const label of [
      'Log out',
      'Delete account',
      'Send message',
      'Place order',
      'Pay now',
      'Unsubscribe',
    ])
      expect(clickableIsSafe(c({ label })), label).toBe(false);
    expect(clickableIsSafe(c({ label: '' }))).toBe(false);
    expect(clickableIsSafe(c({ tag: 'button', role: 'button', inForm: true }))).toBe(false);
    expect(clickableIsSafe(c({ tag: 'button', type: 'submit' }))).toBe(false);
  });

  it('a control with a role and a name is found by role; anything else by its path', () => {
    expect(locatorFor({ role: 'button', label: 'Grid', key: '#g' })).toEqual({
      role: 'button',
      name: 'Grid',
      exact: true,
    });
    expect(locatorFor({ role: null, label: 'Saved', key: 'body > ul > li' })).toEqual({
      css: 'body > ul > li',
    });
    expect(locatorFor({ role: 'button', label: '', key: '#x' })).toEqual({ css: '#x' });
  });
});
