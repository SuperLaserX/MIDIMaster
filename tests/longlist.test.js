// Long lists with a search line (js/core/ui/longlist.js).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { h } from '../js/core/ui/dom.js';
import { UX } from '../js/core/ux.js';
import { fits, bestOf, numberAndName, openLongList, openList, longLists } from '../js/core/ui/longlist.js';

let restore, hadWindow, win;
const bus = () => { const l = {}; return { l, addEventListener: (t, f) => { (l[t] ??= []).push(f); }, removeEventListener: (t, f) => { l[t] = (l[t] || []).filter((x) => x !== f); }, fire(t, ev) { for (const f of [...(l[t] || [])]) f(ev); } }; };
before(() => {
  restore = installFakeDom();
  hadWindow = globalThis.window;
  win = globalThis.window = Object.assign(bus(), { innerWidth: 1000, innerHeight: 800 });
  Object.assign(document, bus());
});
after(() => { openList()?.close(false); globalThis.window = hadWindow; restore(); });

/** A list as the pages make it; the fake page has no `options` of its own. */
function list(labels, value, { disabled = [] } = {}) {
  const sent = [];
  const sel = h('select', { 'aria-label': 'Program', onchange: () => sent.push(sel.value) }, labels.map((l, i) => h('option', { value: i, disabled: disabled.includes(i) }, l)));
  sel.value = String(value);
  Object.defineProperty(sel, 'options', { get: () => sel.findAll((e) => e.tagName === 'OPTION') });
  sel.getBoundingClientRect = () => ({ left: 10, right: 210, top: 100, bottom: 130, width: 200, height: 30 });
  document.body.append(sel);
  return { sel, sent };
}
const names = ['Piano 1', 'Strings', 'Slow Strings', 'Brass 12'];
const labels = Array.from({ length: 128 }, (_, i) => `${String(i + 1).padStart(3, '0')}: ${names[i % 4]}`);
const typeIn = (p, text) => { p.input.value = text; for (const f of p.input.listeners.input) f({ target: p.input }); };
const press = (p, key, extra = {}) => { const ev = { type: 'keydown', key, preventDefault() { this.done = true; }, stopPropagation() {}, ...extra }; for (const f of p.panel.listeners.keydown) f(ev); return ev; };

test('matching: every word in any order; a number finds its own choice first, with or without the zeros', () => {
  assert.deepEqual(numberAndName('012: Strings'), ['012', 'Strings']);
  assert.deepEqual(numberAndName('A-11 Brass'), ['A-11', 'Brass']);
  assert.equal(numberAndName('Grand Piano'), null);
  assert.ok(fits('002: Slow Strings', 'str slow'));
  assert.ok(!fits('002: Slow Strings', 'brass'));
  assert.ok(fits('002: Slow Strings', ''));
  assert.equal(bestOf(labels, '12'), 11);
  assert.equal(bestOf(labels, '012'), 11);
  assert.equal(bestOf(labels, 'strings'), 1);
  assert.equal(bestOf(labels, 'xylo'), -1);
});

test('the panel: the choice shown is marked; typing filters; Enter sets the list and says so once', () => {
  const { sel, sent } = list(labels, 5);
  const p = openLongList(sel);
  assert.equal(openList(), p);
  assert.equal(p.shown().length, 128);
  assert.equal(p.at(), '006: Strings');
  assert.equal(p.input.getAttribute('aria-label'), 'Program: search');
  typeIn(p, 'slow');
  assert.equal(p.shown().length, 32);
  assert.equal(p.at(), '003: Slow Strings');
  press(p, 'ArrowDown');
  assert.equal(p.at(), '007: Slow Strings');
  press(p, 'PageUp');
  assert.equal(p.at(), '003: Slow Strings', 'it stays at the ends');
  press(p, 'Enter');
  assert.equal(openList(), null);
  assert.equal(sel.value, '2');
  assert.deepEqual(sent, ['2']);
  // the choice it had, Escape and Tab send nothing
  press(openLongList(sel), 'Enter');
  for (const key of ['Escape', 'Tab']) { const q = openLongList(sel); typeIn(q, 'brass'); press(q, key); assert.equal(openList(), null, key); }
  assert.deepEqual(sent, ['2']);
  assert.equal(document.body.findAll((e) => e.classList.contains('longlist')).length, 0, 'no panel is left');
  sel.remove();
});

test('nothing found; a choice that is off is shown and cannot be chosen', () => {
  const { sel, sent } = list(labels, 0, { disabled: [2] });
  const p = openLongList(sel, 'xylo');
  assert.equal(p.shown().length, 0);
  assert.equal(press(p, 'Enter').done, true);
  assert.equal(openList(), p, 'Enter with nothing found leaves the list open');
  typeIn(p, '3');
  assert.ok(p.shown().includes('003: Slow Strings'));
  p.choose(2);
  assert.deepEqual(sent, []);
  p.close(false);
  sel.remove();
});

test('which lists: more choices than the switch says, with the mouse or a key; a touch and short lists stay as they are', () => {
  assert.equal(UX.listSearch, 40);
  const off = longLists(40);
  const { sel } = list(labels, 0), short = list(labels.slice(0, 40), 0).sel;
  const ev = (target, extra) => ({ target, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra });
  let e = ev(short);
  win.fire('mousedown', e);
  assert.ok(!e.defaultPrevented && !openList(), 'a short list');
  win.fire('pointerdown', ev(sel, { pointerType: 'touch' }));
  win.fire('mousedown', e = ev(sel));
  assert.ok(!e.defaultPrevented && !openList(), 'a touch');
  win.fire('pointerdown', ev(sel, { pointerType: 'mouse' }));
  win.fire('mousedown', e = ev(sel));
  assert.ok(e.defaultPrevented && openList(), 'the mouse');
  // a press on its own list closes it and does not open it again
  openList().panel.contains = () => false;
  const down = ev(sel, { pointerType: 'mouse' });
  win.fire('pointerdown', down);
  document.fire('pointerdown', down);
  win.fire('mousedown', ev(sel));
  assert.equal(openList(), null);
  win.fire('keydown', e = ev(sel, { key: 'ArrowDown' }));
  assert.ok(!e.defaultPrevented && !openList(), 'an arrow key steps, as before');
  win.fire('keydown', ev(sel, { key: 's' }));
  assert.equal(openList().input.value, 's', 'a letter starts the search');
  openList().close();
  sel.dataset.plain = '';
  win.fire('keydown', ev(sel, { key: 's' }));
  assert.equal(openList(), null, 'data-plain');
  off();
  assert.equal(win.l.mousedown.length, 0);
  sel.remove(); short.remove();
});
