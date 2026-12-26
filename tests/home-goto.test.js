// The "Go to" row of the front page (js/shell/gotorow.js): the groups of the list as it is sorted.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, change } from './helpers/fakedom.js';
import { homeView, groupDevices, loadPlanned } from '../js/shell/home.js';
import { letterOf, byLetter } from '../js/shell/gotorow.js';
import { DEVICES } from '../js/devices/registry.js';

let restore;
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
before(() => {
  restore = installFakeDom();
  const kept = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

test('the letter of a name', () => {
  assert.deepEqual(['Roland', 'opsix', '1010music', 'Écho', '', '(x)'].map(letterOf), ['R', 'O', '0-9', 'E', '0-9', '0-9']);
  assert.deepEqual(byLetter([['Akai', 1], ['Alesis', 2], ['Boss', 3]]), [{ label: 'A', el: 1 }, { label: 'B', el: 3 }]);
});

test('the row follows the order, the filters and the search; the keys move along it', async () => {
  await loadPlanned();
  const root = document.createElement('div'), v = homeView(root, { on: () => () => {}, go() {} });
  const nav = root.findAll((e) => e.classList?.contains('dev-goto'))[0], links = () => nav.findAll((e) => e.classList?.contains('index-link')), texts = () => links().map((a) => a.textContent);
  const ready = DEVICES.filter((d) => d.openable && d.hasDef), select = (name) => root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes(name))[0];
  const key = (a, k) => a.dispatchEvent(Object.assign(new Event('keydown'), { key: k, preventDefault() {} }));
  assert.equal(nav.getAttribute('aria-label'), 'Go to');
  const types = groupDevices(ready).map((g) => g.label), named = links().slice(0, types.length).map((a) => a.getAttribute('aria-label'));
  assert.deepEqual(named, types, 'the whole name for a screen reader');
  assert.deepEqual(texts().slice(0, 3), ['FM', 'Analog', 'Virtual analog']);
  assert.equal(texts()[types.length], 'Planned');
  change(select('Sort by type'), 'maker');
  const letters = texts().filter((t) => t.length === 1);
  assert.ok(letters.length > 15 && letters.every((l, i) => !i || l > letters[i - 1]), letters.join());
  // Enter brings the group to the top and the focus to its first device
  const k = links().find((a) => a.textContent === 'K');
  let to = null, focused = null;
  const family = root.findAll((e) => e.classList?.contains('dev-family')).find((e) => letterOf(e.textContent) === 'K');
  family.scrollIntoView = () => { to = family; };
  const card = family.findAll((e) => e.classList?.contains('dev-card'))[0];
  card.focus = () => { focused = card; };
  key(k, 'Enter');
  assert.equal(to, family);
  assert.equal(focused, card);
  // one Tab stop; the arrow keys move it
  assert.equal(links().filter((a) => String(a.getAttribute('tabindex')) === '0').length, 1);
  key(links()[0], 'ArrowRight');
  assert.deepEqual(links().slice(0, 2).map((a) => String(a.getAttribute('tabindex'))), ['-1', '0']);
  key(links()[1], 'End');
  assert.equal(String(links().at(-1).getAttribute('tabindex')), '0');
  change(select('Sort by type'), 'name');
  assert.ok(texts().includes('D') && texts().includes('0-9'));
  // a search: its own order, no row
  const q = root.findAll((e) => e.tagName === 'INPUT')[0];
  q.value = 'dx7'; q.dispatchEvent(new Event('input'));
  assert.equal(nav.hidden, true);
  q.value = ''; q.dispatchEvent(new Event('input'));
  assert.equal(nav.hidden, false);
  v.destroy();
});
