// Polish, UI stage 3 "the control" (intdocs/polish/PROGRESS.md): the control grid of a card, cards packed without
// empty boxes, the knob (arc from its zero, a value that arrives glides, Ctrl + click sets the default, a value typed
// over the shown one), the number field, lists that hold only their choice until they are used, the line that names
// the control under the pointer, the compact density and the motion of this stage.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { knob, fader, numberField, selectField, textWidth, cellSpan, listSpan, LAZY_LIST } from '../js/core/ui/controls.js';
import { packCards, packSpan, PACK_ROW } from '../js/core/ui/pack.js';
import { shownValue, readoutOf, controlReadout } from '../js/core/ui/readout.js';

let restore;
before(() => { restore = installFakeDom(); Element.prototype.select ??= function select() {}; }); // (a typed value is selected when its box opens)
after(() => restore());

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = read('css/app.css').replace(/\r\n/g, '\n');
const rule = (sel) => {
  const at = app.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `css/app.css has the rule ${sel}`);
  return app.slice(at, app.indexOf('}', at));
};
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const part = (root, c) => root.findAll((e) => e.getAttribute('class') === c)[0] || null; // (an svg part: its class is an attribute)
const tag = (root, t) => root.findAll((e) => e.tagName === t.toUpperCase());
const fire = (el, type, more = {}) => { const ev = new Event(type, { bubbles: true }); Object.assign(ev, more); el.dispatchEvent(ev); return ev; };
const key = (el, k, more = {}) => fire(el, 'keydown', { key: k, ...more });
/** Runs f in a browser that has pointer events (lists may then hold only their choice). */
const withPointer = (f) => { globalThis.PointerEvent = function PointerEvent() {}; try { return f(); } finally { delete globalThis.PointerEvent; } };
const withPointerAsync = async (f) => { globalThis.PointerEvent = function PointerEvent() {}; try { return await f(); } finally { delete globalThis.PointerEvent; } };

// ------------------------------------------------------------ the knob
test('knob: the arc is one dash of the track from the zero position to the value; the pointer is one turned line', () => {
  const k = knob({ label: 'Cutoff', value: 64, min: 0, max: 127 });
  const arc = part(k, 'k-arc'), track = part(k, 'k-track'), ptr = part(k, 'k-ptr');
  assert.equal(arc.getAttribute('d'), track.getAttribute('d'), 'the arc is the track\'s own path');
  assert.equal(String(arc.getAttribute('pathLength')), '1');
  assert.equal(arc.style.strokeDasharray, `${(64 / 127).toFixed(4)} 2`);
  assert.equal(Number(arc.style.strokeDashoffset), 0);
  assert.equal(ptr.style.transform, `rotate(${(135 + 270 * 64 / 127).toFixed(2)}deg)`);
  assert.equal(ptr.style.transformOrigin, '23px 23px');
  assert.equal(part(k, 'k-zero'), null, 'no mark where the arc starts at the lower end');
  // the name above the dial, the value under it, in a box of its own
  assert.deepEqual(k.childNodes.map((c) => c.className || c.tagName), ['k-label', 'SVG', 'k-value']);
  assert.equal(cls(k, 'k-value')[0].firstChild.tagName, 'SPAN');
  assert.equal(k.getAttribute('aria-valuetext'), '64');
});

test('knob: a range that crosses zero starts its arc there and marks the place; at zero no arc shows', () => {
  const k = knob({ label: 'Detune', value: 0, min: -64, max: 63, format: (v) => (v > 0 ? `+${v}` : String(v)) });
  const arc = part(k, 'k-arc');
  assert.ok(part(k, 'k-zero'), 'the zero position has a mark on the track');
  assert.equal(arc.style.visibility, 'hidden');
  k.setValue(-32, false);
  assert.equal(arc.style.visibility, '');
  assert.equal(arc.style.strokeDasharray, `${(32 / 127).toFixed(4)} 2`);
  assert.equal(arc.style.strokeDashoffset, (-(32 / 127)).toFixed(4), 'the dash starts at the value, below zero');
  k.setValue(20, false);
  assert.equal(arc.style.strokeDashoffset, (-(64 / 127)).toFixed(4), 'above zero it starts at zero');
});

test('knob: opts.zero names the centre of a value stored from 0 up (a pan stored as 0-127)', () => {
  const pan = knob({ label: 'Pan', value: 100, min: 0, max: 127, zero: 64, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`) });
  const arc = part(pan, 'k-arc');
  assert.ok(part(pan, 'k-zero'));
  assert.equal(arc.style.strokeDasharray, `${(36 / 127).toFixed(4)} 2`);
  assert.equal(arc.style.strokeDashoffset, (-(64 / 127)).toFixed(4));
  pan.setValue(64, false);
  assert.equal(arc.style.visibility, 'hidden', 'at the centre: the mark alone');
  // a zero outside the range is not taken
  assert.equal(part(knob({ label: 'X', value: 1, min: 0, max: 10, zero: 99 }), 'k-zero'), null);
});

test('knob: a value from outside glides (.k-move), a turn by the person does not; Ctrl + click sets the default', () => {
  const got = [];
  const k = knob({ label: 'Level', value: 10, min: 0, max: 127, reset: 100, onChange: (v) => got.push(v) });
  k.setValue(50);
  assert.ok(k.classList.contains('k-move'), 'setValue: the arc moves there');
  assert.deepEqual(got, [], 'a value from outside is not sent back');
  k.setValue(60, false);
  assert.ok(!k.classList.contains('k-move'), 'glide false: at once (a graph that is dragged)');
  k.setValue(70);
  key(k, 'ArrowUp');
  assert.ok(!k.classList.contains('k-move'), 'the person\'s own step is followed at once');
  assert.deepEqual(got, [71]);
  // Ctrl + click on the dial: the default (the Command key on a Mac)
  const icon = tag(k, 'svg')[0];
  icon.setPointerCapture = () => {};
  fire(icon, 'pointerdown', { ctrlKey: true, button: 0, pointerId: 1, clientY: 0 });
  assert.deepEqual(got, [71, 100]);
  assert.ok(!k.classList.contains('dragging'), 'that click starts no drag');
  fire(icon, 'pointerdown', { button: 0, pointerId: 1, clientY: 0 });
  assert.ok(k.classList.contains('dragging'));
  fire(icon, 'pointerup', { pointerId: 1 });
  assert.ok(!k.classList.contains('dragging'));
  // without a known default the click changes nothing
  const plain = knob({ label: 'A', value: 5, min: 0, max: 9, onChange: (v) => got.push(['plain', v]) });
  const pi = tag(plain, 'svg')[0];
  pi.setPointerCapture = () => {};
  fire(pi, 'pointerdown', { ctrlKey: true, button: 0, pointerId: 1, clientY: 0 });
  assert.deepEqual(got, [71, 100]);
});

test('knob: a value is typed in a box that lies over the shown one, so nothing moves', () => {
  const got = [];
  const k = knob({ label: 'Tune', value: 0, min: -12, max: 12, format: (v) => `${v} st`, onChange: (v) => got.push(v) });
  const box = cls(k, 'k-value')[0];
  box.click();
  assert.ok(box.classList.contains('editing'), 'the shown value stays in place, hidden (css .editing > span)');
  const inp = tag(box, 'input')[0];
  assert.equal(inp.value, '0 st', 'the box starts with the value as shown');
  assert.equal(box.firstChild.tagName, 'SPAN', 'the value\'s own text is still there: the box keeps its size');
  inp.value = '7';
  key(inp, 'Enter');
  assert.deepEqual(got, [7]);
  assert.ok(!box.classList.contains('editing'));
  assert.equal(tag(box, 'input').length, 0);
  assert.equal(box.textContent, '7 st');
  // Esc leaves the value
  box.click();
  tag(box, 'input')[0].value = '-3';
  key(tag(box, 'input')[0], 'Escape');
  assert.deepEqual(got, [7]);
  // a read-only knob takes no typing and no focus
  const ro = knob({ label: 'R', value: 3, min: 0, max: 9, readOnly: true });
  assert.ok(ro.classList.contains('readonly'));
  cls(ro, 'k-value')[0].click();
  assert.equal(tag(ro, 'input').length, 0);
  assert.equal(String(ro.getAttribute('tabindex')), '-1');
  // the small dial for strips and table heads
  assert.ok(knob({ label: 'S', value: 0, min: 0, max: 9, size: 's' }).classList.contains('s'));
});

test('fader: the same zero, glide and typed value as the knob', () => {
  const got = [];
  const f = fader({ label: 'Level', value: 10, min: 0, max: 127, onChange: (v) => got.push(v) });
  f.setValue(90);
  assert.ok(f.classList.contains('k-move'));
  f.setValue(91, false);
  assert.ok(!f.classList.contains('k-move'));
  const box = cls(f, 'f-value')[0];
  box.click();
  assert.ok(box.classList.contains('editing'));
  tag(box, 'input')[0].value = '33';
  key(tag(box, 'input')[0], 'Enter');
  assert.deepEqual(got, [33]);
});

// ------------------------------------------------------------ the number field
test('number field: a unit in the box, a reading under it, Shift + arrow steps ten, a limit shows, empty keeps the value', async () => {
  const got = [];
  const n = numberField({ label: 'Delay', value: 20, min: 0, max: 100, unit: 'ms', onChange: (v) => got.push(v) });
  const inp = tag(n, 'input')[0];
  assert.ok(n.classList.contains('num'));
  assert.equal(cls(n, 'num-unit')[0].textContent, 'ms');
  assert.equal(inp.getAttribute('aria-label'), 'Delay (ms)');
  assert.match(String(cls(n, 'num-in')[0].getAttribute('style')), /--unit-w: 2ch/);
  assert.equal(cls(n, 'num-out')[0].textContent, '', 'no reading: the number says it');
  // Shift + Up / Down: ten at a time
  key(inp, 'ArrowUp', { shiftKey: true });
  assert.deepEqual(got, [30]);
  assert.equal(String(inp.value), '30');
  key(inp, 'ArrowUp'); // (the browser's own step of one: nothing done here)
  assert.deepEqual(got, [30]);
  // a number outside the range: the limit, and the box shows that for a moment
  change(inp, '250');
  assert.deepEqual(got, [30, 100]);
  assert.equal(String(inp.value), '100');
  assert.ok(n.classList.contains('limited'));
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(!n.classList.contains('limited'));
  // nothing typed: the value stays and nothing is sent
  change(inp, '');
  assert.deepEqual(got, [30, 100]);
  assert.equal(String(inp.value), '100');
  // what the value reads as; hidden where it is the number itself
  const f = numberField({ label: 'Format', value: 12, min: 0, max: 20, format: (v) => (v === 12 ? 'format 12 (OS 5)' : String(v)) });
  assert.equal(cls(f, 'num-out')[0].textContent, 'format 12 (OS 5)');
  f.setValue(3);
  assert.equal(cls(f, 'num-out')[0].textContent, '');
  assert.equal(cls(f, 'num-unit').length, 0);
  assert.equal(tag(f, 'input')[0].getAttribute('aria-label'), 'Format');
});

// ------------------------------------------------------------ the control grid: how many columns a control takes
test('control grid: the columns a control takes come from its widest text (2 to 7), for the column width where it stands', () => {
  assert.ok(textWidth('WWWW') > textWidth('iiii') * 2, 'wide and narrow letters differ');
  assert.equal(textWidth(''), 0);
  assert.equal(textWidth(null), 0);
  assert.equal(cellSpan(0), 2, 'never under two columns');
  assert.equal(cellSpan(80), 2);
  assert.equal(cellSpan(81), 3);
  assert.equal(cellSpan(5000), 7, 'never over seven');
  // narrower columns (the rows of a card: 28 px, the compact density: 32 px) need more of them
  assert.equal(cellSpan(100, 28), 3);
  assert.equal(cellSpan(100, 36), 3);
  assert.equal(cellSpan(120, 28), 4);
  assert.equal(cellSpan(120, 36), 3);
  // a list: its longest choice plus the list's own edge and arrow
  const short = [[0, 'Off'], [1, 'On']];
  const long = [[0, 'Off'], [1, 'REVERBERATION: HALL 1 with a long name']];
  assert.equal(listSpan(short), 2);
  assert.equal(listSpan(long), 7);
  assert.equal(listSpan([{ value: 0, label: 'Triangle' }, { value: 1, label: 'Sawtooth up' }]), listSpan([[0, 'Triangle'], [1, 'Sawtooth up']]));
  assert.ok(listSpan([[0, 'All Waves']], 28) > listSpan([[0, 'All Waves']], 36), 'the same list in a row of a card takes more columns');
  assert.equal(listSpan([]), 3);
  assert.equal(listSpan(short), 2, 'reckoned once for a definition\'s own list');
});

// ------------------------------------------------------------ lists that hold only their choice until they are used
test('list: a lazy list holds only its choice until the pointer, the focus or a key reaches it (browsers with pointer events)', () => {
  const options = Array.from({ length: 40 }, (_, i) => ({ value: i, label: `Wave ${i}` }));
  const count = (el) => tag(el, 'option').length;
  // no pointer events (this test DOM): the list is whole, as it was
  assert.equal(count(selectField({ label: 'Wave', value: 3, options, lazy: true })), 40);
  withPointer(() => {
    const got = [];
    const el = selectField({ label: 'Wave', value: 3, options, lazy: true, onChange: (v) => got.push(v) });
    const sel = tag(el, 'select')[0];
    assert.equal(count(el), 1);
    assert.equal(sel.value, '3');
    assert.equal(tag(el, 'option')[0].textContent, 'Wave 3');
    // a value from outside before it is used: still one choice, the new one
    el.setValue(17);
    assert.equal(count(el), 1);
    assert.equal(sel.value, '17');
    assert.equal(tag(el, 'option')[0].textContent, 'Wave 17');
    // the pointer goes down on it: every choice is there before the browser opens the list
    fire(sel, 'pointerdown');
    assert.equal(count(el), 40);
    assert.equal(sel.value, '17', 'the choice is kept');
    change(sel, '21');
    assert.deepEqual(got, [21]);
    el.setValue(5);
    assert.equal(count(el), 40);
    assert.equal(sel.value, '5');
    // the focus and a key fill it too; fill() does it for a list that stands where its width comes from its choices
    for (const how of ['focus', 'keydown', 'mousedown']) {
      const e2 = selectField({ label: 'Wave', value: 0, options, lazy: true });
      fire(tag(e2, 'select')[0], how);
      assert.equal(count(e2), 40, how);
    }
    const e3 = selectField({ label: 'Wave', value: 0, options, lazy: true });
    e3.fill();
    assert.equal(count(e3), 40);
    e3.fill();
    assert.equal(count(e3), 40, 'once');
    // a value that is not one of the choices is named as that, before and after
    const odd = selectField({ label: 'Wave', value: 99, options, lazy: true });
    assert.equal(tag(odd, 'option')[0].textContent, '99 (unlisted)');
    odd.fill();
    assert.equal(count(odd), 41);
    assert.equal(tag(odd, 'select')[0].value, '99');
    // short lists and lists that did not ask stay whole
    assert.equal(count(selectField({ label: 'Mode', value: 0, options: options.slice(0, LAZY_LIST), lazy: true })), LAZY_LIST);
    assert.equal(count(selectField({ label: 'Wave', value: 3, options })), 40);
  });
});

// ------------------------------------------------------------ packed cards
test('packed cards: without a layout to measure nothing is done; with one each card takes the rows its height needs', () => {
  assert.equal(PACK_ROW, 4);
  assert.equal(packSpan(100, 16), 29);
  assert.equal(packSpan(0, 0), 1);
  // this test DOM has no ResizeObserver: the plain grid
  const plain = document.createElement('div');
  const none = packCards(plain);
  none.pack(); none.disconnect();
  assert.equal(plain.dataset.pack, undefined);
  // a browser: a grid of three cards, two columns
  const watched = [];
  let fired = null;
  const saved = { RO: globalThis.ResizeObserver, gcs: globalThis.getComputedStyle };
  globalThis.ResizeObserver = class { constructor(cb) { fired = cb; } observe(el) { watched.push(el); } disconnect() { watched.length = 0; } };
  globalThis.getComputedStyle = () => ({ columnGap: '16px', gridTemplateColumns: '380px 380px' });
  try {
    const card = (h) => ({ offsetHeight: h, style: {} });
    const make = (heights, connected) => ({ isConnected: connected, offsetWidth: 776, dataset: {}, children: heights.map(card) });
    const grid = make([100, 252, 40], true);
    const memo = {};
    const p = packCards(grid, memo);
    assert.equal(grid.dataset.pack, '2', 'two columns or more: a card marked lone may take two (css)');
    assert.deepEqual(grid.children.map((c) => c.style.gridRowEnd), ['span 29', 'span 67', 'span 14']);
    assert.deepEqual(memo.spans, [29, 67, 14]);
    assert.equal(watched.length, 4, 'the grid and its cards are watched');
    // a card got higher (a note was opened): its rows follow, the others are left alone
    grid.children[2].style.gridRowEnd = 'kept';
    fired([{ target: grid.children[0], borderBoxSize: [{ blockSize: 140.4 }] }]);
    assert.equal(grid.children[0].style.gridRowEnd, 'span 39');
    assert.equal(grid.children[2].style.gridRowEnd, 'kept');
    assert.deepEqual(memo.spans, [39, 67, 14]);
    // the grid itself changed (the window): every card again
    grid.children[0].offsetHeight = 140;
    grid.children[1].offsetHeight = 300;
    fired([{ target: grid }]);
    assert.equal(grid.children[1].style.gridRowEnd, 'span 79');
    p.disconnect();
    assert.equal(watched.length, 0);
    // the page drawn again: a grid given before it is on the page starts as the last one was, mark and rows
    const next = make([140, 300, 40], false);
    const p2 = packCards(next, memo);
    assert.equal(next.dataset.pack, '2');
    assert.deepEqual(next.children.map((c) => c.style.gridRowEnd), ['span 39', 'span 79', 'span 14'], 'the rows of the last time, before any layout');
    next.isConnected = true;
    next.children[2].offsetHeight = 60; // one card differs now
    p2.pack();
    assert.deepEqual(next.children.map((c) => c.style.gridRowEnd), ['span 39', 'span 79', 'span 19']);
    p2.disconnect();
    // another number of cards: the memo is not used
    const other = make([10, 10], false);
    packCards(other, memo).disconnect();
    assert.deepEqual(other.children.map((c) => c.style.gridRowEnd), [undefined, undefined]);
    // one column
    globalThis.getComputedStyle = () => ({ columnGap: '10px', gridTemplateColumns: '700px' });
    const one = make([100], true);
    packCards(one).disconnect();
    assert.equal(one.dataset.pack, '1');
    assert.equal(one.children[0].style.gridRowEnd, 'span 28');
  } finally {
    globalThis.ResizeObserver = saved.RO;
    globalThis.getComputedStyle = saved.gcs;
  }
});

// ------------------------------------------------------------ the editor page
const PAN = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const WAVES = Array.from({ length: 40 }, (_, i) => [i, `Wave ${i}`]);
async function page(extra = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const obj = {
    key: 'patch', label: 'Patch', size: 24, init: () => new Uint8Array(24),
    sendParam: (p, v) => [0xb0, p.offset, v & 0x7f],
    params: [
      { key: 'wave', label: 'Wave', group: 'Oscillator', offset: 0, options: WAVES },
      { key: 'sync', label: 'Oscillator sync', group: 'Oscillator', offset: 1, options: [[0, 'Off'], [1, 'On']], help: 'Starts the wave again with each cycle of oscillator 1.' },
      { key: 'pan', label: 'Pan', group: 'Oscillator', offset: 2, min: 0, max: 127, format: PAN },
      { key: 'lvl', label: 'Oscillator level', group: 'Oscillator', offset: 3, min: 0, max: 127 },
      { key: 'dly', label: 'Delay', group: 'Times', offset: 4, min: 0, max: 100, control: 'number', unit: 'ms' },
      { key: 'fmt', label: 'Format', group: 'Times', offset: 5, min: 0, max: 20, control: 'number', format: (v) => `format ${v} (OS 5)` },
      { key: 'raw', label: 'Raw', group: 'Times', offset: 11, min: 0, max: 127, control: 'number' },
      { key: 'f1', label: 'Slide 1', group: 'Panel', offset: 6, min: 0, max: 127, control: 'fader' },
      { key: 'fw', label: 'Panel wave', group: 'Panel', offset: 7, options: WAVES },
      { key: 'r1', label: 'Rate 1', group: 'Rows', offset: 8, min: 0, max: 99 },
      { key: 'r2', label: 'Rate 2', group: 'Rows', offset: 9, min: 0, max: 99 },
      { key: 'rw', label: 'Rate shape', group: 'Rows', offset: 10, options: WAVES },
    ],
    layout: [{ group: 'Oscillator' }, { group: 'Times' }, { group: 'Panel' }, { group: 'Rows', rows: [{ label: 'Rate', keys: ['r1', 'r2', 'rw'] }], wide: true }],
    ...extra,
  };
  const g = new Emitter();
  const sent = [];
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { patch: obj.init() }, slotNames: {}, loadedKeys: new Set(['patch']), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: 'patch', label: 'Patch' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: (err) => { throw err; } }, error: (err) => { throw err; },
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const card = (name) => cls(root, 'card').find((c) => tag(c, 'h2')[0]?.textContent === name);
  const control = (name) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield') || e.classList.contains('fader'))
    && e.findAll((x) => x.classList.contains('k-label') || x.classList.contains('p-label') || x.classList.contains('f-label'))[0]?.textContent === name)[0];
  return { g, obj, sent, root, view, card, control };
}
const span = (el) => Number([...el.classList.set].find((c) => /^w\d$/.test(c))?.slice(1));

test('editor page: a card\'s controls stand on the control grid; a card with faders and a step grid\'s head keep the wrapping row', async () => {
  const p = await page();
  const params = (name) => cls(p.card(name), 'params');
  assert.ok(params('Oscillator')[0].classList.contains('pgrid'));
  assert.ok(params('Times')[0].classList.contains('pgrid'));
  assert.ok(!params('Panel')[0].classList.contains('pgrid'), 'faders are the rows of a panel: the wrapping row');
  assert.ok(params('Rows')[0].classList.contains('pgrid'), 'the rows of a card are grids too (css: columns of 28 px)');
  // every control says how many columns it takes
  assert.equal(span(p.control('Pan')), 2);
  assert.equal(span(p.control('Sync')), 2, 'a switch of short words');
  assert.equal(span(p.control('Wave')), listSpan(WAVES));
  assert.equal(span(p.control('Raw')), 2, 'a number');
  assert.ok(span(p.control('Format')) > span(p.control('Raw')), 'room for what the value reads as');
  // in a row of a card the columns are narrower, so the same list takes more of them
  assert.equal(span(p.control('Shape')), listSpan(WAVES, 28));
  assert.ok(span(p.control('Shape')) >= span(p.control('Wave')));
  assert.equal(cellSpan(textWidth('Wave 39') + 46, 28), listSpan(WAVES, 28));
  p.view.destroy();
});

test('editor page: names, tooltips, units and the centre of a knob', async () => {
  const p = await page();
  // the card shows a short form of a name; the control keeps the whole of it for the line that names it and its tooltip
  const sync = p.control('Sync');
  assert.equal(sync.dataset.name, 'Oscillator sync');
  assert.equal(tag(sync, 'button')[0].getAttribute('title'), 'Oscillator sync\nStarts the wave again with each cycle of oscillator 1.');
  assert.equal(p.control('Pan').dataset.name, undefined, 'a name shown whole needs no copy');
  assert.equal(p.control('Level').dataset.name, 'Oscillator level');
  // a pan stored as 0-127 that reads L64 ... C ... R63: the arc starts at C
  const pan = p.control('Pan');
  assert.ok(part(pan, 'k-zero'), 'the centre is found from the shown texts');
  assert.equal(part(pan, 'k-arc').style.strokeDasharray, `${(64 / 127).toFixed(4)} 2`, 'at L64 the arc runs from the left end to the centre');
  pan.setValue(64, false);
  assert.equal(part(pan, 'k-arc').style.visibility, 'hidden');
  assert.equal(part(p.control('Level'), 'k-zero'), null, 'a level starts at its lower end');
  // a number: the unit alone stands in the box; a reading stands under it
  const dly = p.control('Delay');
  assert.equal(cls(dly, 'num-unit')[0].textContent, 'ms');
  assert.equal(cls(dly, 'num-out')[0].textContent, '');
  const fmt = p.control('Format');
  assert.equal(cls(fmt, 'num-unit').length, 0);
  assert.equal(cls(fmt, 'num-out')[0].textContent, 'format 0 (OS 5)');
  p.view.destroy();
});

test('editor page: long lists on the grid hold only their choice until used; in a wrapping row they are whole', async () => {
  const p = await page();
  assert.equal(tag(p.control('Wave'), 'option').length, 40, 'no pointer events here: whole');
  p.view.destroy();
  await withPointerAsync(async () => {
    const q = await page();
    const wave = q.control('Wave');
    assert.equal(tag(wave, 'option').length, 1, 'on the grid the list has the width of its cell');
    assert.equal(tag(q.control('Shape'), 'option').length, 1, 'in a row of a card too');
    const inPanel = cls(q.card('Panel'), 'pfield')[0];
    assert.equal(tag(inPanel, 'option').length, 40, 'beside faders the width comes from the choices: whole');
    // used: every choice, and the change goes out as before
    const sel = tag(wave, 'select')[0];
    fire(sel, 'focus');
    assert.equal(tag(wave, 'option').length, 40);
    change(sel, '9');
    await settle(2);
    assert.equal(q.g.objectData.patch[0], 9);
    assert.deepEqual(q.sent.at(-1), [0xb0, 0, 9]);
    // a value that arrives for a list not used yet
    q.g.objectData.patch[10] = 12;
    q.g.emit('object', 'patch');
    await settle(2);
    assert.equal(tag(q.control('Shape'), 'select')[0].value, '12');
    assert.equal(tag(q.control('Shape'), 'option')[0].textContent, 'Wave 12');
    assert.equal(tag(q.control('Shape'), 'option').length, 1);
    q.view.destroy();
  });
});

test('editor page: a card alone between wide cards is marked; another section fades in, a redraw does not', async () => {
  const p = await page({
    layout: [{ group: 'Rows', rows: [{ label: 'Rate', keys: ['r1', 'r2', 'rw'] }], wide: true }, { group: 'Oscillator' }, { group: 'Panel', wide: true }, { group: 'Times' }],
  });
  assert.ok(p.card('Oscillator').classList.contains('lone'), 'between two wide cards');
  assert.ok(p.card('Times').classList.contains('lone'), 'the last card after a wide one');
  assert.ok(!p.card('Rows').classList.contains('lone'));
  const grid = () => cls(p.root, 'grid')[0];
  assert.ok(!grid().classList.contains('enter'), 'the page as it opens');
  assert.equal(grid().dataset.pack, undefined, 'no layout to measure here: the plain grid');
  p.view.destroy();
  // sections: picking one lets its cards fade in once
  const q = await page({
    sections: [{ key: 'a', label: 'One' }, { key: 'b', label: 'Two' }],
    params: [
      { key: 'x', label: 'X', group: 'First', section: 'a', offset: 0, min: 0, max: 9 },
      { key: 'y', label: 'Y', group: 'Second', section: 'b', offset: 1, min: 0, max: 9 },
    ],
    layout: undefined,
  });
  const qgrid = () => cls(q.root, 'grid')[0];
  assert.ok(!qgrid().classList.contains('enter'));
  const tabs = q.root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0];
  fire(tabs, 'wa-tab-show', { detail: { name: 'b' } }); // the person picks the tab "Two"
  await settle(2);
  assert.ok(q.control('Y'), 'the other section shows');
  assert.ok(qgrid().classList.contains('enter'), 'its cards fade in');
  q.g.emit('object', 'patch');
  await settle(2);
  assert.ok(!qgrid().classList.contains('enter'), 'a redraw for arrived values does not fade');
  q.view.destroy();
});

// ------------------------------------------------------------ the line that names the control under the pointer
test('read-out line: the card, the whole name and the value of a control; nothing without a page to hear', () => {
  const el = (text) => ({ textContent: text });
  const control = ({ name, label, value, kind, card = 'Filter', unit, reads }) => ({
    dataset: name ? { name } : {},
    matches: (s) => kind === 'knob' && s === '[aria-valuetext]',
    getAttribute: (a) => (a === 'aria-valuetext' ? value : null),
    closest: (s) => (s === '.card' ? { querySelector: () => el(card) } : null),
    querySelector: (s) => {
      if (s === '[aria-valuetext]') return null;
      if (s === 'select') return kind === 'list' ? { selectedOptions: [el(value)] } : null;
      if (s === 'button.switch') return kind === 'switch' ? el(value) : null;
      if (s === 'input') return kind === 'number' ? { value } : null;
      if (s === '.num-out') return reads ? el(reads) : null;
      if (s === '.num-unit') return unit ? el(unit) : null;
      if (s === '.k-label, .f-label, .p-label') return el(label);
      return null;
    },
  });
  assert.deepEqual(readoutOf(control({ name: 'Filter cutoff frequency', label: 'Cutoff frequency', value: '8.2 kHz', kind: 'knob' })),
    { card: 'Filter', name: 'Filter cutoff frequency', value: '8.2 kHz' });
  assert.deepEqual(readoutOf(control({ label: 'Type', value: '  Low-Pass\n 24dB ', kind: 'list' })), { card: 'Filter', name: 'Type', value: 'Low-Pass 24dB' });
  assert.equal(shownValue(control({ label: 'Key sync', value: 'ON', kind: 'switch' })), 'ON');
  assert.equal(shownValue(control({ label: 'Delay', value: '20', kind: 'number', unit: 'ms' })), '20 ms');
  assert.equal(shownValue(control({ label: 'Format', value: '12', kind: 'number', reads: 'format 12 (OS 5)' })), 'format 12 (OS 5)');
  assert.equal(shownValue(control({ label: 'Byte', value: '7', kind: 'number' })), '7');
  assert.equal(shownValue(control({ label: 'Note', kind: 'none' })), '');
  // no page area, or one that cannot be searched (this test DOM): nothing is started, and stopping it is safe
  controlReadout(null)();
  const root = document.createElement('div');
  document.createElement('div').append(root);
  controlReadout(root)();
  assert.equal(root.parentNode.childNodes.length, 1, 'no line was added');
});

// ------------------------------------------------------------ the style sheet
test('style sheet: the control grid, its tokens and the compact density', () => {
  assert.match(app, /\n {2}--cell: 36px;\n {2}--cell-pad: 12px;\n {2}--knob: 48px;/);
  assert.match(app, /\n:root\[data-density="compact"\] \{ --cell: 32px; --cell-pad: 8px; --knob: 40px; \}/);
  const grid = rule('.params.pgrid');
  assert.match(grid, /display: grid; grid-template-columns: repeat\(auto-fill, minmax\(var\(--cell\), 1fr\)\); gap: 0 8px;/);
  assert.match(grid, /container: pgrid \/ inline-size/);
  // a cell: name, control and value on the lines of its neighbours (the same rules for a control in a pair)
  assert.match(rule(':is(.pgrid, .pair) > :is(.knob, .pfield)'), /display: grid; grid-template-rows: subgrid; grid-row: span 3;/);
  for (let n = 2; n <= 7; n++) assert.match(app, new RegExp(`\\n:is\\(\\.pgrid, \\.pair\\) > \\.w${n} \\{ grid-column: span ${n}; \\}`));
  // two controls that read as one: one cell that hands the grid's lines on; a card too narrow for it lets them go
  assert.match(rule('.pgrid > .pair'), /display: grid; grid-template-columns: subgrid; grid-template-rows: subgrid; grid-row: span 3;/);
  for (const [px, k] of [[255, 6], [343, 8], [519, 12]]) assert.ok(app.includes(`@container pgrid (max-width: ${px}px) { .pgrid > .pair.w${k} { display: contents; } }`), `pair w${k}`);
  // a cell wider than its card takes the line (never wider than the card)
  for (const [px, n] of [[123, 3], [167, 4], [211, 5], [255, 6], [299, 7]]) {
    assert.ok(app.includes(`@container pgrid (max-width: ${px}px) { :is(.pgrid, .pair) > .w${n} { grid-column: 1 / -1; } }`), `w${n}`);
  }
  // names: at most three lines; the names of a dial and of a list beside it end on one line
  const name = rule(':is(.pgrid, .pair) > .knob > .k-label, :is(.pgrid, .pair) > .pfield > .p-label');
  assert.match(name, /-webkit-line-clamp: 3/);
  assert.match(name, /grid-row: 1; align-self: end;/);
  assert.match(name, /margin-bottom: 4px/);
  assert.match(rule(':is(.pgrid, .pair) > .knob > svg'), /grid-row: 2; margin-top: -3px;/);
  // a control that starts a line of its card: an empty line of no height ends the line before
  assert.ok(app.includes('\n.pgrid > * { grid-column: 1 / -1; }'));
  assert.match(rule('.pgrid > .pbreak'), /height: 0;/);
  // the focus ring of a dial on the grid: drawn inside the cell at its lower edge (the name of the dial below starts there)
  assert.match(rule(':is(.pgrid, .pair) > .knob:focus-visible'), /outline: none;/);
  assert.match(rule(':is(.pgrid, .pair) > .knob:focus-visible::after'), /position: absolute; inset: -4px -4px calc\(var\(--cell-pad\) \/ 3\) -4px; border: 2px solid var\(--accent\);[^}]*pointer-events: none;/);
  // the rows of a card: narrower columns; a wide card on a wide page has the room for the usual ones
  assert.match(rule('.param-row > .params.pgrid'), /--cell: 28px; --cell-pad: 4px;/);
  assert.ok(app.includes('@container (min-width: 1000px) { .card.wide .param-row > .params.pgrid { --cell: 36px; } }'));
  // the dial follows the token; the small dial; the value is a target of 24 px that takes no more room than a line
  assert.match(rule('.knob svg'), /width: var\(--knob\); height: var\(--knob\);/);
  assert.match(rule('.knob.s svg'), /width: 36px; height: 36px;/);
  assert.match(rule('.knob .k-value'), /min-width: 44px; min-height: 24px;[^}]*margin: -4px 0 -5px;/);
  assert.match(rule(':is(.pgrid, .pair) > .knob > .k-value'), /margin: -3px 0 0;/);
  assert.match(app, /\n:is\(\.knob \.k-value, \.fader \.f-value\)\.editing > span \{ visibility: hidden; \}/);
  // the number field
  assert.match(rule('.num-unit'), /position: absolute;[^}]*pointer-events: none;/);
  assert.match(app, /\n\.num-out:empty \{ display: none; \}/);
  assert.match(rule('.pfield.num.limited input'), /border-color: var\(--warn\)/);
});

test('style sheet: the busy line of the top bar gives way and is cut with an ellipsis; the chips keep their width', () => {
  assert.match(rule('.busy'), /white-space: nowrap; min-width: 14px; flex: 0 100 auto;/, 'never narrower than its spinner');
  assert.match(rule('.busy > #busy-text'), /min-width: 0; overflow: hidden; text-overflow: ellipsis;/);
  // the order of giving way: connection, device name, busy text; the chips and the buttons last (factor 1)
  assert.match(rule('.topbar > .conn'), /flex-shrink: 300;/);
  assert.match(rule('.topbar > .crumb'), /flex-shrink: 200;/);
  assert.ok(app.includes('\n#module-status { overflow: clip; overflow-clip-margin: 4px; }'), 'a device\'s gauges are cut at the edge, the bar stays in the window');
  assert.ok(app.includes('\n  #module-status { overflow: hidden; flex-shrink: 2400; }'), 'under 760 px the chips give way first, as before');
  assert.ok(app.includes('\n@media (max-width: 480px) { .brand-name { display: none; } .brand { padding-right: 4px; margin-right: 0; } }'), 'under 480 px the buttons of the bar need the place of the name');
  assert.match(read('index.html'), /<span class="brand-name">MIDIMaster<\/span>/);
  assert.match(read('js/shell/app.js'), /shell\.el\.busy\.title = shell\.deviceJob\(\) \? `\$\{say\}\. Show it on the Branch Library page\.` : say;/, 'the whole text is the tooltip');
});

test('style sheet: packed cards are marked by an attribute, not a class; the motion of this stage uses the tokens', () => {
  assert.match(rule('.grid[data-pack]'), /grid-auto-rows: 4px; row-gap: 0;/);
  assert.match(rule('.grid[data-pack="2"] > .card.lone'), /grid-column: span 2;/);
  // a class set on the grid after it is on the page costs a style pass over every control in it (measured: 45 ms on
  // the largest editor): no rule may ask for one
  assert.ok(!/\.grid\.(packed|multi)\b/.test(app.replace(/\/\*[\s\S]*?\*\//g, '')), 'no class for the packed state');
  const pack = read('js/core/ui/pack.js');
  assert.ok(!/grid\.classList/.test(pack), 'pack.js sets no class on the grid');
  assert.match(pack, /grid\.dataset\.pack = /);
  // motion: a value that arrives, another section, the row that was read or written, the dock and the drawer
  assert.match(rule('.knob.k-move .k-arc'), /transition: stroke-dasharray var\(--t-med\) var\(--ease\), stroke-dashoffset var\(--t-med\) var\(--ease\);/);
  assert.match(rule('.knob.k-move .k-ptr'), /transition: transform var\(--t-med\) var\(--ease\);/);
  assert.match(rule('.fader.k-move :is(.f-fill, .f-cap)'), /transition: bottom var\(--t-med\) var\(--ease\), height var\(--t-med\) var\(--ease\);/);
  assert.match(rule('.grid.enter'), /animation: grid-in var\(--t-fast\) var\(--ease\);/);
  assert.match(rule('.slots tr.flash td'), /animation: row-flash/);
  assert.match(rule('.keyboard-dock'), /grid-area: dock/);
  assert.ok(app.includes('.keyboard-dock { transition: translate var(--t-med) var(--ease); }'));
  assert.ok(app.includes('@starting-style { .keyboard-dock { translate: 0 100%; } }'));
  assert.ok(app.includes('@starting-style { #app.nav-open .sidebar { translate: -100% 0; } }'));
  assert.ok(app.includes('@starting-style { .nav-scrim { opacity: 0; } }'));
  // the read-out line: in the page's own grid cell, takes no click, stays a moment after the pointer left
  const line = rule('.readout');
  assert.match(line, /grid-area: main; align-self: end; justify-self: start;/);
  assert.match(line, /pointer-events: none; opacity: 0; transition: opacity var\(--t-med\) var\(--ease\); transition-delay: calc\(2 \* var\(--t-med\)\);/);
  assert.match(rule('.readout.on'), /opacity: 1; transition-delay: 0s;/);
  assert.match(rule('.readout.away'), /justify-self: end;/);
  // the compact density: rows of the slot list and the keys of the audition keyboard
  assert.match(app, /\n:root\[data-density="compact"\] :is\(\.kbd, \.kbd \.wk\) \{ height: 40px; \}/);
  assert.match(app, /\n:root\[data-density="compact"\] \.grid\[data-pack\] \{ row-gap: 0; margin-bottom: -10px; \}/);
});
