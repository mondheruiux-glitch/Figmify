import { describe, expect, it } from 'vitest';
import { changesSomething, classifyControl, type ControlInfo } from '../../src/interactions/safety.js';

const c = (o: Partial<ControlInfo>): ControlInfo => ({
  kind: 'disclosure',
  tag: 'button',
  role: 'button',
  name: 'Menu',
  type: 'button',
  href: null,
  inForm: false,
  testId: null,
  ...o,
});

describe('classifyControl', () => {
  it.each([
    [c({}), true],
    [c({ kind: 'tab', role: 'tab', name: 'Monthly' }), true],
    [c({ kind: 'details', tag: 'summary', role: null, name: 'Shipping FAQ' }), true],
    [c({ name: 'Delete project' }), false],
    [c({ name: 'Log out' }), false],
    [c({ name: 'Sign out' }), false],
    [c({ name: 'Buy now' }), false],
    [c({ name: 'Accept all cookies' }), false],
    [c({ name: 'Open', testId: 'remove-item-toggle' }), false],
    [c({ tag: 'a', role: 'link', name: 'Docs', href: '/docs' }), false],
    [c({ tag: 'a', role: 'button', name: 'More', href: '#more' }), true],
    [c({ name: 'Filters', inForm: true, type: 'submit' }), false],
    [c({ name: 'Filters', inForm: true, type: null }), false], // <button> in a form defaults to submit
    [
      c({ kind: 'validation', tag: 'form', role: 'form', name: 'Contact form', inForm: true, type: null }),
      true,
    ],
    [c({ name: '' }), false],
    [c({ name: 'Follow' }), false],
    [c({ name: 'Like 12' }), false],
    [c({ name: 'Add to cart' }), false],
    [c({ name: 'Follow the guide' }), true],
    [c({ name: 'Grid', lang: 'ja' }), false],
    [c({ name: 'Grid', lang: 'en-US' }), true],
    [c({ kind: 'tab', role: 'tab', name: 'Grid', lang: 'ja' }), true],
    [c({ name: 'Supprimer le compte' }), false],
    [c({ name: 'Déconnexion' }), false],
    [c({ name: 'Eliminar' }), false],
    [c({ name: 'Löschen' }), false],
    [c({ name: 'Elimina' }), false],
    [c({ name: 'حذف الحساب' }), false],
    [c({ name: 'Payer maintenant' }), false],
    [c({ name: 'Payeur' }), true], // whole words only
    [c({ name: 'Voir les offres' }), true],
    [c({ name: 'القائمة' }), true],
  ])('%j -> safe=%s', (control, safe) => expect(classifyControl(control).safe).toBe(safe));
});

describe('changesSomething', () => {
  it.each([
    ['/items/7/delete', true],
    ['/api?action=remove', true],
    ['/api/deleteItem', true],
    ['/posts/1/like', true],
    ['/compte/supprimer', true],
    ['/api/%D8%AD%D8%B0%D9%81', true],
    ['/items?order=asc', false],
    ['/api/payments', false],
    ['/likes', false],
    ['/blog/how-to-follow-up', true], // errs towards holding back
    ['/api/list', false],
  ])('%s -> %s', (path, yes) => expect(changesSomething(path)).toBe(yes));
});
