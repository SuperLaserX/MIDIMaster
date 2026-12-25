// Polish, UX stage 3 (intdocs/polish/PROGRESS.md), part 2: undo, redo, compare and the state line of an editor page
// (U3). js/devices/generic/edits.js keeps the steps; views/editor.js shows them and tells the unit.
//  - A step is one move of one control; a read, a file and a typed name are steps too.
//  - Undo, redo and compare send what a change on the page sends: each setting that differs as its own message. The
//    whole sound goes only where that send stores nothing in the unit and asks nothing.
//  - Nothing is sent while changes wait for a send (live changes off), without a connection, or when no message
//    carries the change: the state line then says "Changed, not sent".
//  - An object whose changes always wait for a send (notLive: true) keeps steps too: undo, redo and compare change
//    the editor only, and "not sent" ends with a send that the page knows of.
//  - A page of the definition's own that keeps its steps itself shows them in the same state line (panel.state).
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { editState, look, noteChange, noteTold, noteSent, noteLost, noteLoad, noteEdit, stepBack, stepOn, isChanged, isUnsent, chip, chipFor, keepsHistory, waits, knowsSends, sameBytes } from '../js/devices/generic/edits.js';
import { PAUSE } from '../js/devices/generic/history.js';

let restore;
const kept = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let toasts;
const docKeys = []; // the page's key handler (the small test DOM has no events on the document)
before(() => {
  restore = installFakeDom();
  toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  document.addEventListener = (type, fn) => { if (type === 'keydown') docKeys.push(fn); };
  document.removeEventListener = (type, fn) => { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); };
  document.querySelector = () => null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
  const P = Element.prototype;
  P.focus = function focus() { document.activeElement = this; this.dispatchEvent(new Event('focus')); };
  P.contains = function contains(c) { for (let x = c; x; x = x.parentNode) if (x === this) return true; return false; };
  P.querySelectorAll = function all(sel) { const c = sel.replace(/^\./, ''); return this.findAll((e) => e.classList.contains(c)); };
  P.setSelectionRange = function range(a, b) { this.selectionStart = a; this.selectionEnd = b; };
  const takesFocus = (e) => e.attributes.tabindex !== undefined || ['SELECT', 'INPUT', 'BUTTON'].includes(e.tagName);
  P.matches = function matches(sel) { return sel === '[tabindex]' ? this.attributes.tabindex !== undefined : false; };
  P.querySelector = function first(sel) { return sel.includes('[tabindex]') ? this.findAll(takesFocus)[0] || null : this.querySelectorAll(sel)[0] || null; };
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const B = (...x) => Uint8Array.from(x);

// ------------------------------------------------------------ edits.js: the steps
const plain = (more = {}) => ({ key: 'patch', label: 'Patch', params: [{ key: 'a', offset: 0 }], ...more });
function state(data = B(1, 2, 3, 4), more = {}, g = { objectData: {} }) {
  const obj = plain(more);
  g.objectData[obj.key] = data;
  return { g, obj, E: editState(g, obj, data) };
}

test('edits: which objects keep steps', () => {
  assert.equal(keepsHistory(plain()), true);
  assert.equal(keepsHistory(plain({ history: false })), false, 'the object opts out');
  assert.equal(keepsHistory(plain({ panel: () => ({}) })), false, 'a page of the definition\'s own keeps its own, or none');
  assert.equal(keepsHistory(plain({ notLive: true })), true, 'changes wait for a send: steps in the editor');
  assert.equal(keepsHistory(plain({ readOnly: true })), false);
  assert.equal(keepsHistory(plain({ params: [] })), false);
  const byState = Object.defineProperty(plain(), 'notLive', { get: () => true });
  assert.equal(keepsHistory(byState), true, 'a definition that says notLive by the unit\'s state (live changes on / off)');
  const g = { objectData: {} };
  assert.equal(editState(g, plain({ key: 'big' }), new Uint8Array((1 << 20) + 1)), null, 'a very large object keeps no steps');
  const E = editState(g, plain(), B(1, 2));
  assert.equal(editState(g, plain(), B(9, 9)), E, 'one state per object on the device, kept while other pages are shown');
});

test('edits: one move of one control is one step; a pause or another control starts the next', () => {
  const { E } = state();
  const d = B(1, 2, 3, 4);
  assert.equal(look(E, d, 'a', 0), false, 'nothing changed');
  d[0] = 5; assert.equal(look(E, d, 'a', 0), true);
  d[0] = 6; look(E, d, 'a', 300);
  d[0] = 7; look(E, d, 'a', 600); // the same control, no pause: the same step
  d[1] = 9; look(E, d, 'b', 700); // another control
  d[1] = 8; look(E, d, 'b', 700 + PAUSE + 1); // the same control after a pause
  assert.deepEqual([...stepBack(E, d)], [7, 9, 3, 4]);
  assert.deepEqual([...stepBack(E, B(7, 9, 3, 4))], [7, 2, 3, 4]);
  assert.deepEqual([...stepBack(E, B(7, 2, 3, 4))], [1, 2, 3, 4]);
  assert.equal(stepBack(E, B(1, 2, 3, 4)), null, 'no step before the first');
  assert.deepEqual([...stepOn(E, B(1, 2, 3, 4))], [7, 2, 3, 4]);
  // a change made now leaves nothing to do again
  const x = B(7, 2, 3, 0);
  assert.equal(stepOn(E, x), null);
  assert.equal(E.H.canRedo, false);
  assert.deepEqual([...stepBack(E, x)], [7, 2, 3, 4], 'the change found by that look is a step of its own');
});

test('edits: a load is a step and the new "as read"; default values that nobody changed are replaced without a step', () => {
  const g = { objectData: {} };
  const obj = plain();
  g.objectData.patch = B(0, 0);
  const E = editState(g, obj, g.objectData.patch, { fresh: true });
  assert.deepEqual(chip(E, g.objectData.patch, { loaded: false }), { kind: 'default', text: 'Not read: default values' });
  assert.equal(chip(E, g.objectData.patch, { loaded: false, readable: false }).text, 'Default values');
  // the first read
  const put = (next, how) => { noteLoad(g, 'patch', next, how); g.objectData.patch = next; };
  put(B(4, 4), { fromUnit: true });
  assert.equal(E.H.canUndo, false, 'nothing of the person\'s was there');
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'read', text: 'As read' });
  assert.equal(g.unitHolds.has('patch'), true);
  // a change, then another read: the changed sound is one step back
  g.objectData.patch[0] = 9;
  assert.equal(noteChange(E, g.objectData.patch, 'a', true, 0), true);
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'changed', text: 'Changed' });
  put(B(5, 5), { fromUnit: true });
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'read', text: 'As read' });
  assert.deepEqual([...stepBack(E, g.objectData.patch)], [9, 4]);
  // a file: known not to be on the unit; a library sound or an action: nothing is said about the unit
  put(B(7, 7), { unsent: true });
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'unsent', text: 'Loaded, not sent' });
  put(B(8, 8));
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'loaded', text: 'As loaded' });
  assert.equal(g.unitHolds.has('patch'), false);
  // a typed name goes the same way but is a change, not a load: "as read" stays what it was
  put(B(8, 1), { edit: true, key: 'name', sent: true });
  assert.deepEqual([...E.base], [8, 8]);
  assert.equal(chip(E, g.objectData.patch).text, 'Changed');
  // a change made in place before a load is a step of its own
  g.objectData.patch[1] = 2;
  put(B(3, 3), { fromUnit: true });
  assert.deepEqual([...stepBack(E, g.objectData.patch)], [8, 2]);
  assert.deepEqual([...stepBack(E, B(8, 2))], [8, 1]);
});

test('edits: what the unit holds: a change that is not sent, a step that is not told, a failed send, the whole send', () => {
  const g = { objectData: {} };
  const obj = plain();
  g.objectData.patch = B(1, 1);
  const E = editState(g, obj, g.objectData.patch);
  noteLoad(g, 'patch', B(2, 2), { fromUnit: true }); g.objectData.patch = B(2, 2);
  const d = g.objectData.patch;
  // live changes off: the change stays in the editor
  d[0] = 9; noteChange(E, d, 'a', false, 0);
  assert.equal(isUnsent(E, d), true);
  assert.equal(chip(E, d).text, 'Changed, not sent');
  // undo, not told either: the editor shows what the unit holds again
  const back = stepBack(E, d);
  noteTold(E, d, back, false);
  assert.equal(chip(E, back).text, 'As read');
  // a change that is sent: the unit follows
  const e = Uint8Array.from(back); e[1] = 7; noteChange(E, e, 'b', true, 5000);
  assert.equal(chip(E, e).text, 'Changed');
  // undo told with single messages, then redo told with the whole sound
  const u = stepBack(E, e); noteTold(E, e, u, 'params');
  assert.equal(chip(E, u).text, 'As read');
  const r = stepOn(E, u); noteTold(E, u, r, 'whole');
  assert.equal(isUnsent(E, r), false);
  // a send failed: not known any more; the whole send puts it right
  noteLost(E);
  assert.equal(chip(E, r).text, 'Changed, not sent');
  noteSent(E, r);
  assert.equal(chip(E, r).text, 'Changed');
  // a change that is sent while the unit lacks an earlier one does not make it whole
  const f = Uint8Array.from(r); f[0] = 3; noteChange(E, f, 'a', false, 9000);
  f[1] = 4; noteChange(E, f, 'b', true, 9100);
  assert.equal(chip(E, f).text, 'Changed, not sent');
  // without a connection from the start: nothing is known about the unit, but the change was not sent
  const g2 = { objectData: { patch: B(0) } };
  const E2 = editState(g2, obj, g2.objectData.patch, { fresh: true });
  g2.objectData.patch[0] = 1; noteChange(E2, g2.objectData.patch, 'a', false, 0);
  assert.equal(chip(E2, g2.objectData.patch, { loaded: false }).text, 'Changed, not sent');
  // a mapped controller away from the page: a step of that control
  g2.objectData.patch[0] = 2; noteEdit(g2, 'patch', 'a');
  assert.equal(E2.H.canUndo, true);
  assert.ok(sameBytes(E2.cur, B(2)));
});

test('edits: compare shows the sound as read; a change made meanwhile goes on from there and keeps the edited version', () => {
  const { E } = state(B(1, 1));
  const d = B(5, 1);
  noteChange(E, d, 'a', true, 0);
  assert.equal(isChanged(E, d), true);
  E.compare = { edited: Uint8Array.from(d) };
  E.cur = Uint8Array.from(E.base);
  assert.deepEqual(chip(E, E.base), { kind: 'compare', text: 'Compare: as loaded' }, 'a sound that was not read from the unit');
  E.fromUnit = true;
  assert.deepEqual(chip(E, E.base), { kind: 'compare', text: 'Compare: as read' });
  assert.equal(isChanged(E, E.base), true, 'Compare can be pressed again');
  assert.equal(stepBack(E, E.base), null, 'no undo while the sound as read is shown');
  const x = B(1, 8); // a control moved on the sound as read
  noteChange(E, x, 'b', true, 5000);
  assert.equal(E.compare, null);
  assert.deepEqual([...stepBack(E, x)], [1, 1]);
  assert.deepEqual([...stepBack(E, B(1, 1))], [5, 1], 'the edited version is one more step back');
});

test('edits: "Stored in ..." until the next change', () => {
  const { E } = state(B(1, 1));
  const d = B(2, 1);
  noteChange(E, d, 'a', true, 0);
  E.stored = { label: 'A12', data: Uint8Array.from(d) };
  assert.deepEqual(chip(E, d), { kind: 'stored', text: 'Stored in A12' });
  d[1] = 9; noteChange(E, d, 'b', true, 5000);
  assert.equal(chip(E, d).text, 'Changed');
});

// ------------------------------------------------------------ the editor page
/**
 * An editor page of a live patch: three dials (CC 74-76), 30 "wide" settings in a second card, a list whose `after`
 * derives another byte, and a name box. more: changes to the object; sent: every message that went out.
 */
async function page(more = {}, opts = {}) {
  const SIZE = 48;
  const init = () => { const d = new Uint8Array(SIZE); d.set([10, 20, 30]); d.set([73, 110, 105, 116], 40); return d; };
  const obj = {
    key: 'patch', label: 'Patch', size: SIZE, init,
    params: [
      { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, send: (v) => [[0xb0, 74, v]] },
      { key: 'res', label: 'Resonance', group: 'Main', offset: 1, min: 0, max: 127, send: (v) => [[0xb0, 75, v]] },
      { key: 'env', label: 'Envelope', group: 'Main', offset: 2, min: 0, max: 127, send: (v) => [[0xb0, 76, v]] },
      { key: 'mode', label: 'Mode', group: 'Main', offset: 3, options: [[0, 'One'], [1, 'Two'], [2, 'Three']], send: (v) => [[0xb0, 77, v]], after: (d, v) => { d[4] = v * 10; return null; } },
      { key: 'twin', label: 'Twin', group: 'Main', offset: 4, min: 0, max: 127, send: (v) => [[0xb0, 78, v]] },
      ...Array.from({ length: 30 }, (_, i) => ({ key: `w${i}`, label: `Wide ${i + 1}`, group: 'Wide', offset: 8 + i, min: 0, max: 127, send: (v) => [[0xb0, 20 + i, v]] })),
    ],
    nameField: {
      length: 4, get: (d) => String.fromCharCode(...d.slice(40, 44)).trimEnd(),
      set: (d, text) => { const o = Uint8Array.from(d); for (let i = 0; i < 4; i++) o[40 + i] = (text[i] || ' ').charCodeAt(0); return o; },
      send: (d) => [[0xf0, 0x7d, 1, ...d.slice(40, 44), 0xf7]],
    },
  };
  Object.defineProperties(obj, Object.getOwnPropertyDescriptors(more)); // (a getter stays a getter)
  return mount(obj, {}, opts);
}
/**
 * The editor page of `obj`. `on`: a device context made before (the page opened again), or what a new one takes from
 * a definition ({def, entry, ctx}); data: the object's bytes (else its default values).
 */
async function mount(obj, on = {}, { connected = true, loaded = true, data = null } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  let g = on;
  if (!(g instanceof Emitter)) {
    g = new Emitter();
    const sent = [];
    Object.assign(g, {
      def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
      objectData: { [obj.key]: data || obj.init() }, slotNames: {}, loadedKeys: new Set(loaded ? [obj.key] : []), loading: new Set(), setBusy() {}, connected,
      pages: [{ key: obj.key, label: obj.label }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
      host: { error: () => {} }, error: GenericContext.prototype.error, sent,
      client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
      setObjectData: GenericContext.prototype.setObjectData,
      setParam: GenericContext.prototype.setParam,
    }, on);
    if (loaded) (g.unitHolds = new Set()).add(obj.key); // as after a read from the unit
  }
  const sent = g.sent;
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const control = (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0];
  const state = () => cls(root, 'obj-state')[0] || null;
  const button = (label) => byText(state(), 'button', label);
  return { g, obj, sent, root, view, control, state, button, chipText: () => cls(root, 'state-chip')[0]?.textContent ?? null,
    data: () => g.objectData[obj.key], E: () => g.edits?.[obj.key] ?? null,
    /** A key pressed somewhere in the window. */
    key: (ev) => { for (const f of [...docKeys]) f(ev); } };
}
/** Move a dial with the keyboard: End (the highest value) or Home (the lowest). */
function press(p, label, key) {
  const k = p.control(label);
  const ev = new Event('keydown', { bubbles: true });
  Object.assign(ev, { key, target: k });
  k.dispatchEvent(ev);
}
const ctrl = (key, more = {}) => ({ key, ctrlKey: true, target: { tagName: 'BODY' }, preventDefault() { this.prevented = true; }, ...more });

test('page: the state line; a change, Undo and Redo, each told to the unit as the setting\'s own message', async () => {
  const p = await page();
  assert.ok(p.state(), 'the state line is in the head');
  assert.equal(p.chipText(), 'As read');
  assert.equal(p.button('Undo').disabled, true);
  assert.equal(p.button('Redo').disabled, true);
  assert.equal(p.button('Compare').disabled, true);
  press(p, 'Cutoff', 'End');
  assert.equal(p.data()[0], 127);
  assert.deepEqual(p.sent, [[0xb0, 74, 127]]);
  assert.equal(p.chipText(), 'Changed');
  assert.equal(p.button('Undo').disabled, false);
  assert.equal(p.button('Compare').disabled, false);
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.data()[0], 10);
  assert.deepEqual(p.sent.at(-1), [0xb0, 74, 10], 'the old value went to the unit as the setting\'s own message');
  assert.equal(p.sent.length, 2);
  assert.equal(p.chipText(), 'As read');
  assert.equal(p.button('Undo').disabled, true);
  assert.equal(p.button('Redo').disabled, false);
  assert.match(p.control('Cutoff').textContent, /10/, 'the dial shows the value');
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.data()[0], 127);
  assert.deepEqual(p.sent.at(-1), [0xb0, 74, 127]);
  assert.equal(p.chipText(), 'Changed');
  p.view.destroy();
});

test('page: Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z; not from a text box; not after the page is gone', async () => {
  const p = await page();
  press(p, 'Cutoff', 'End');
  press(p, 'Resonance', 'End');
  const z = ctrl('z');
  p.key(z);
  assert.equal(z.prevented, true);
  assert.equal(p.data()[1], 20);
  p.key(ctrl('Z', { metaKey: true, ctrlKey: false })); // Cmd+Z, caps lock
  assert.equal(p.data()[0], 10);
  p.key(ctrl('y'));
  assert.equal(p.data()[0], 127);
  p.key(ctrl('z', { shiftKey: true }));
  assert.equal(p.data()[1], 127);
  // a text box keeps its own undo
  const typed = ctrl('z', { target: { tagName: 'INPUT', type: 'text' } });
  p.key(typed);
  assert.equal(typed.prevented, undefined);
  assert.equal(p.data()[1], 127);
  // a slider or a tick box is no text box
  p.key(ctrl('z', { target: { tagName: 'INPUT', type: 'range' } }));
  assert.equal(p.data()[1], 20);
  // other keys and plain Z are not taken
  for (const ev of [ctrl('x'), { ...ctrl('z'), ctrlKey: false }, ctrl('z', { altKey: true })]) { p.key(ev); assert.equal(ev.prevented, undefined); }
  p.view.destroy();
  assert.equal(docKeys.length, 0, 'the key handler goes with the page');
});

test('page: Compare shows and sends the sound as read, then the edited version again; Undo and Redo wait', async () => {
  const p = await page();
  press(p, 'Cutoff', 'End');
  press(p, 'Envelope', 'Home');
  p.sent.length = 0;
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 3)], [10, 20, 30], 'as read');
  assert.deepEqual(p.sent, [[0xb0, 74, 10], [0xb0, 76, 30]]);
  assert.equal(p.chipText(), 'Compare: as read');
  assert.match(p.state().textContent, /Shown: the patch as read\. Compare again brings your version back\./);
  assert.equal(p.button('Compare').getAttribute('aria-pressed'), 'true');
  assert.equal(p.button('Undo').disabled, true);
  assert.equal(p.button('Redo').disabled, true);
  p.key(ctrl('z'));
  assert.deepEqual([...p.data().slice(0, 3)], [10, 20, 30], 'no undo while the sound as read is shown');
  p.sent.length = 0;
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 3)], [127, 20, 0]);
  assert.deepEqual(p.sent, [[0xb0, 74, 127], [0xb0, 76, 0]]);
  assert.equal(p.chipText(), 'Changed');
  assert.equal(p.button('Undo').disabled, false);
  // leaving the page while Compare is on puts the edited version back and tells the unit
  p.button('Compare').click();
  await settle(2);
  p.sent.length = 0;
  p.view.destroy();
  assert.deepEqual([...p.data().slice(0, 3)], [127, 20, 0]);
  assert.deepEqual(p.sent, [[0xb0, 74, 127], [0xb0, 76, 0]]);
  assert.equal(p.E().compare, null);
});

test('page: a read is a step: Undo brings the edited sound back and tells the unit; one control with a derived value is one step', async () => {
  const p = await page();
  const list = p.control('Mode').findAll((e) => e.tagName === 'SELECT')[0];
  list.value = '2'; list.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(2);
  assert.deepEqual([...p.data().slice(3, 5)], [2, 20], 'the list and what its change derives');
  assert.equal(p.chipText(), 'Changed');
  // a read replaces it: nothing is asked, the edited sound is one step back
  const read = p.obj.init(); read[0] = 55;
  p.g.setObjectData('patch', read, { fromUnit: true });
  await settle(2);
  assert.equal(p.chipText(), 'As read');
  p.sent.length = 0;
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 5)], [10, 20, 30, 2, 20], 'the edited sound');
  assert.deepEqual(p.sent, [[0xb0, 74, 10], [0xb0, 77, 2], [0xb0, 78, 20]], 'only the settings that differ, each as its own message');
  assert.equal(p.chipText(), 'Changed');
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(3, 5)], [0, 0], 'the list and its derived value went back together');
  assert.equal(p.button('Undo').disabled, true);
  p.view.destroy();
});

test('page: more than 24 settings go as the whole sound only where that send stores nothing; else as single messages', async () => {
  const many = (d) => { const o = Uint8Array.from(d); for (let i = 0; i < 30; i++) o[8 + i] = 100 + (i % 20); return o; };
  const whole = (d) => [[0xf0, 0x7d, 0x10, ...d.slice(0, 4), 0xf7]];
  // a sound whose whole send goes to the edit buffer
  let p = await page({ toCommon: () => ({}), sendAll: { label: 'Send to Test', build: whole, memory: false } });
  p.g.setObjectData('patch', many(p.data()), { fromUnit: true });
  await settle(2);
  p.sent.length = 0;
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0][0], 0xf0, 'one whole send');
  assert.equal(p.chipText(), 'Changed');
  p.view.destroy();
  // the same sound, three settings: single messages
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Send to Test', build: whole, memory: false } });
  press(p, 'Cutoff', 'End'); press(p, 'Resonance', 'End'); press(p, 'Envelope', 'End');
  p.sent.length = 0;
  for (let i = 0; i < 3; i++) p.button('Undo').click();
  assert.deepEqual(p.sent, [[0xb0, 76, 30], [0xb0, 75, 20], [0xb0, 74, 10]]);
  p.view.destroy();
  // a whole send that writes what the unit keeps, one that asks first, and settings (no sound): never the whole
  for (const more of [
    { toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true } },
    { toCommon: () => ({}), sendAll: { label: 'Write', build: whole, question: () => 'This replaces program 1.' } },
    { sendAll: { label: 'Send settings', build: whole } },
  ]) {
    p = await page(more);
    p.g.setObjectData('patch', many(p.data()), { fromUnit: true });
    await settle(2);
    p.sent.length = 0;
    p.button('Undo').click();
    await settle(2);
    assert.equal(p.sent.length, 30, `${more.sendAll.label}: 30 single messages`);
    assert.ok(p.sent.every((m) => m[0] === 0xb0), 'no whole send');
    p.view.destroy();
  }
  // the device asks before sends of this kind (def.sendQuestion): never the whole either
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Send to Test', build: whole, memory: false } });
  p.g.def.sendQuestion = () => 'This overwrites program 11.';
  p.g.setObjectData('patch', many(p.data()), { fromUnit: true });
  await settle(2);
  p.sent.length = 0;
  p.button('Undo').click();
  await settle(2);
  assert.ok(p.sent.length === 30 && p.sent.every((m) => m[0] === 0xb0));
  p.view.destroy();
});

test('page: a change that no message carries stays in the editor: "Changed, not sent", and the send button is marked', async () => {
  // the name travels only with the whole sound, and the whole send writes memory: undo of a name tells nothing
  const whole = (d) => [[0xf0, 0x7d, 0x10, ...d.slice(40, 44), 0xf7]];
  const p = await page({ toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true },
    nameField: { length: 4, get: (d) => String.fromCharCode(...d.slice(40, 44)).trimEnd(), set: (d, text) => { const o = Uint8Array.from(d); for (let i = 0; i < 4; i++) o[40 + i] = (text[i] || ' ').charCodeAt(0); return o; } } });
  const box = cls(p.root, 'name-input')[0];
  box.value = 'Bass'; box.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(2);
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Changed, not sent');
  const send = byText(p.root, 'button', 'Write');
  assert.ok(send.classList.contains('attn'), 'the send button is marked');
  assert.match(cls(p.root, 'state-chip')[0].title, /does not have all of this\. "Write" sends the whole patch\./);
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.sent.length, 0, 'nothing went out: the unit still holds the sound as read');
  assert.equal(p.chipText(), 'As read');
  assert.equal(byText(p.root, 'button', 'Write').classList.contains('attn'), false);
  // the whole send puts it right
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.chipText(), 'Changed, not sent');
  byText(p.root, 'button', 'Write').click();
  await settle(4);
  assert.equal(p.sent.length, 1);
  assert.equal(p.chipText(), 'Changed');
  p.view.destroy();
});

test('page: a step that the single messages carry only in part: those go, and the state line says that something was not sent', async () => {
  // byte 5 has no message and there is no whole send for settings
  const p = await page({ params: [
    { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, send: (v) => [[0xb0, 74, v]] },
    { key: 'kept', label: 'Kept', group: 'Main', offset: 5, min: 0, max: 127 },
  ] });
  const read = p.obj.init(); read[0] = 90; read[5] = 3;
  p.g.setObjectData('patch', read, { fromUnit: true });
  await settle(2);
  p.sent.length = 0;
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual([p.data()[0], p.data()[5]], [10, 0]);
  assert.deepEqual(p.sent, [[0xb0, 74, 10]], 'the message there is');
  assert.equal(p.chipText(), 'Changed, not sent');
  p.button('Redo').click();
  await settle(2);
  assert.deepEqual(p.sent.at(-1), [0xb0, 74, 90]);
  assert.equal(p.chipText(), 'As read, not sent', 'what the unit holds is not known any more');
  p.view.destroy();
});

test('page: a typed name is one step, sent as the name\'s own message, and Undo sends the old name', async () => {
  const p = await page();
  const box = cls(p.root, 'name-input')[0];
  box.value = 'Bass'; box.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(2);
  assert.deepEqual(p.sent, [[0xf0, 0x7d, 1, 66, 97, 115, 115, 0xf7]]);
  assert.equal(p.chipText(), 'Changed');
  assert.deepEqual([...p.E().base.slice(40, 44)], [73, 110, 105, 116], '"as read" is still the sound that was read');
  p.button('Undo').click();
  await settle(2);
  assert.equal(cls(p.root, 'name-input')[0].value, 'Init');
  assert.deepEqual(p.sent.at(-1), [0xf0, 0x7d, 1, 73, 110, 105, 116, 0xf7]);
  assert.equal(p.chipText(), 'As read');
  p.view.destroy();
});

test('page: live changes off (notLive by the unit\'s state): a change, Undo, Redo and Compare send nothing; on: they go the live way', async () => {
  let live = false;
  const writes = [];
  const p = await page({
    get notLive() { return !live; },
    params: [
      { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, sendKey: 'program' },
      { key: 'res', label: 'Resonance', group: 'Main', offset: 1, min: 0, max: 127, sendKey: 'program' },
    ],
    // each change overwrites the user program: only while live changes are on
    sendParam: (_p, _v, d) => { if (!live) return null; writes.push([...d.slice(0, 2)]); return [[0xf0, 0x7d, 0x20, d[0], d[1], 0xf7]]; },
    toCommon: () => ({}), sendAll: { label: 'Write and load', build: (d) => [[0xf0, 0x7d, 0x21, d[0], d[1], 0xf7]], question: () => 'This replaces user program 1.' },
    nameField: undefined,
  });
  assert.ok(p.state(), 'the page keeps steps');
  press(p, 'Cutoff', 'End');
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Changed, not sent');
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.data()[0], 10);
  assert.equal(p.chipText(), 'As read', 'the unit never had the change');
  p.button('Redo').click();
  await settle(2);
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[0], 10);
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[0], 127);
  p.key(ctrl('z')); p.key(ctrl('y'));
  assert.equal(p.sent.length, 0, 'nothing was sent while live changes were off');
  assert.equal(writes.length, 0, 'and the definition was not asked for a write');
  assert.equal(p.chipText(), 'Changed, not sent');
  // live changes on: the person agreed that each change overwrites the program; undo goes the same way, once
  live = true;
  press(p, 'Resonance', 'End');
  assert.deepEqual(p.sent, [[0xf0, 0x7d, 0x20, 127, 127, 0xf7]]);
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual(p.sent.at(-1), [0xf0, 0x7d, 0x20, 127, 20, 0xf7], 'the same write, never the whole send that asks');
  assert.equal(p.sent.length, 2);
  p.view.destroy();
});

test('page: without a connection nothing is sent and the state line says so; a failed send marks it too', async () => {
  let p = await page({ fetch: async () => new Uint8Array(48) }, { connected: false, loaded: false });
  assert.equal(p.chipText(), 'Not read: default values');
  assert.equal(cls(p.root, 'notice').some((n) => /Default values shown/.test(n.textContent)), false, 'the state line says it: no second notice');
  press(p, 'Cutoff', 'End');
  assert.equal(p.chipText(), 'Changed, not sent');
  p.sent.length = 0;
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Not read: default values');
  p.view.destroy();
  p = await page();
  press(p, 'Cutoff', 'End');
  assert.equal(p.chipText(), 'Changed');
  p.g.emit('error', { context: 'Send', err: new Error('No MIDI output selected') });
  assert.equal(p.chipText(), 'Changed, not sent');
  p.view.destroy();
});

test('page: a mapped controller away from the page is one step of its setting; an object that opts out has no state line', async () => {
  let p = await page();
  p.view.destroy();
  for (const v of [40, 41, 42]) p.g.setParam(p.obj, p.obj.params[0], v);
  assert.deepEqual(p.sent, [[0xb0, 74, 40], [0xb0, 74, 41], [0xb0, 74, 42]]);
  const E = p.E();
  assert.deepEqual([...stepBack(E, p.data()).slice(0, 1)], [10], 'three values of one sweep: one step');
  for (const more of [{ history: false }, { panel: () => ({ render() {}, shows: () => false }) }]) {
    p = await page(more, { loaded: false });
    assert.equal(p.state(), null);
    assert.equal(p.E(), null);
    p.view.destroy();
  }
  // without a state line the notice about default values stays (a readable object)
  p = await page({ history: false, fetch: async () => new Uint8Array(48) }, { loaded: false });
  assert.ok(cls(p.root, 'notice').some((n) => /Default values shown/.test(n.textContent)));
  p.view.destroy();
});

test('page: Compare where a setting\'s message changes what the unit keeps: the tooltip says so; a lost connection or a closed page keeps the edited version', async () => {
  const whole = (d) => [[0xf0, 0x7d, 0x10, ...d.slice(0, 4), 0xf7]];
  const tip = (p) => cls(p.root, 'state-chip')[0].title;
  // no edit buffer: the unit keeps what each setting's message changes (sendAll.memory)
  let p = await page({ toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true } });
  press(p, 'Cutoff', 'End');
  assert.match(p.button('Compare').title, /Press again for your version\. The Test stores what is shown\.$/);
  p.sent.length = 0;
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual(p.sent, [[0xb0, 74, 10]], 'the setting\'s own message, never the whole send that writes');
  assert.equal(tip(p), 'The patch, as read. The Test stores what is shown.');
  // the connection ends while the sound as read is shown: Compare again brings the edited version back, in the editor
  p.g.connected = false;
  p.sent.length = 0;
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[0], 127, 'the edited version is back');
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Changed, not sent', 'and the state line says that the unit does not have it');
  assert.equal(p.button('Undo').disabled, false, 'its steps are still there');
  p.view.destroy();
  // the connection ends, then the page closes: the edited version is the object's data, and Compare is over
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true } });
  press(p, 'Cutoff', 'End');
  press(p, 'Resonance', 'Home');
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 2)], [10, 20]);
  p.g.connected = false;
  p.sent.length = 0;
  p.view.destroy();
  assert.deepEqual([...p.data().slice(0, 2)], [127, 0], 'the edited version');
  assert.equal(p.E().compare, null);
  assert.equal(p.sent.length, 0);
  // the page opened again: the edited version, its steps, and "not sent"
  const again = await mount(p.obj, p.g);
  assert.equal(again.chipText(), 'Changed, not sent');
  assert.equal(again.button('Undo').disabled, false);
  again.button('Undo').click();
  await settle(2);
  assert.deepEqual([...again.data().slice(0, 2)], [127, 20]);
  again.view.destroy();
  // a read that arrives while the sound as read is shown: the edited version is two steps back
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true } });
  press(p, 'Cutoff', 'End');
  p.button('Compare').click();
  await settle(2);
  const read = p.obj.init(); read[1] = 77;
  p.g.setObjectData('patch', read, { fromUnit: true });
  await settle(2);
  assert.equal(p.chipText(), 'As read');
  p.button('Undo').click(); // (the sound that was shown when the read came)
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 2)], [10, 20]);
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.data()[0], 127, 'the edited version');
  p.view.destroy();
  // a sound with an edit buffer, and a page that sends nothing: no such line
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Send to Test', build: whole, memory: false } });
  press(p, 'Cutoff', 'End');
  p.button('Compare').click();
  await settle(2);
  assert.equal(tip(p), 'The patch, as read.');
  p.view.destroy();
  p = await page({ toCommon: () => ({}), sendAll: { label: 'Write', build: whole, memory: true } }, { connected: false });
  press(p, 'Cutoff', 'End');
  p.button('Compare').click();
  await settle(2);
  assert.equal(tip(p), 'The patch, as read.', 'nothing goes to the unit: its memory does not change');
  p.view.destroy();
});

test('page: a setting that the definition holds back is not sent by Undo, Redo or Compare; each sender is called once', async () => {
  // "Hold" and "Algorithm" have a sender that gives nothing (the unit stops at a new algorithm); "Depth" is a value of
  // the algorithm. The whole send asks first.
  const calls = { cut: 0, hold: 0, val: 0, alg: 0, dep: 0 };
  const held = (sendAll) => ({
    params: [
      { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, send: (v) => { calls.cut++; return [[0xb0, 74, v]]; } },
      { key: 'hold', label: 'Hold', group: 'Main', offset: 1, min: 0, max: 127, send: () => { calls.hold++; return null; } },
      { key: 'val', label: 'Value', group: 'Main', offset: 2, min: 0, max: 127, send: (v) => { calls.val++; return [[0xb0, 76, v]]; } },
      { key: 'alg', label: 'Algorithm', group: 'Main', offset: 3, options: [[0, 'One'], [1, 'Two'], [2, 'Three']], relayout: true, send: () => { calls.alg++; return null; } },
      { key: 'dep', label: 'Depth', group: 'Main', offset: 4, min: 0, max: 127, send: (v) => { calls.dep++; return [[0xb0, 79, v]]; } },
    ],
    nameField: undefined, toCommon: () => ({}), sendAll,
  });
  const whole = (d) => [[0xf0, 0x7d, 0x10, ...d.slice(0, 5), 0xf7]];
  const pick = async (p, v) => { const list = p.control('Algorithm').findAll((e) => e.tagName === 'SELECT')[0]; list.value = String(v); list.dispatchEvent(new Event('change', { bubbles: true })); await settle(2); };
  let p = await page(held({ label: 'Store and load', build: whole, question: () => 'This replaces user program 1.' }));
  await pick(p, 2);
  assert.equal(p.data()[3], 2);
  assert.equal(p.sent.length, 0, 'by hand: nothing goes');
  assert.equal(p.chipText(), 'Changed, not sent');
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.data()[3], 0);
  assert.equal(p.chipText(), 'As read', 'the unit never had the new algorithm');
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.data()[3], 2);
  assert.equal(p.chipText(), 'Changed, not sent');
  p.key(ctrl('z')); p.key(ctrl('y'));
  assert.equal(p.sent.length, 0, 'Undo and Redo: nothing');
  // other changes in the same step: a setting before the algorithm goes as its own message; the held settings do
  // not go, in no form; a value of the algorithm that the unit did not get stays back with it
  press(p, 'Cutoff', 'End');
  press(p, 'Hold', 'End');
  press(p, 'Value', 'Home');
  press(p, 'Depth', 'End');
  assert.deepEqual(p.sent, [[0xb0, 74, 127], [0xb0, 76, 0], [0xb0, 79, 127]], 'by hand');
  p.sent.length = 0;
  Object.assign(calls, { cut: 0, hold: 0, val: 0, alg: 0, dep: 0 });
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual([...p.data().slice(0, 5)], [10, 20, 30, 0, 0], 'the editor shows the sound as read');
  assert.deepEqual(p.sent, [[0xb0, 74, 10], [0xb0, 76, 30]], 'the settings before the algorithm that have messages');
  assert.deepEqual(calls, { cut: 1, hold: 1, val: 1, alg: 1, dep: 0 }, 'each sender was asked once at most, and what it gave was sent');
  p.button('Compare').click();
  await settle(2);
  assert.deepEqual(p.sent.slice(2), [[0xb0, 74, 127], [0xb0, 76, 0]]);
  assert.ok(p.sent.every((m) => m[0] === 0xb0 && (m[1] === 74 || m[1] === 76)), 'no message for a held setting and no whole send');
  assert.equal(p.chipText(), 'Changed, not sent', 'the state line says that the unit does not have all of it');
  assert.ok(byText(p.root, 'button', 'Store and load').classList.contains('attn'), 'and the send that carries it is marked');
  p.view.destroy();
  // the same where the whole send writes memory, and where there is none
  for (const sendAll of [{ label: 'Write', build: whole, memory: true }, undefined]) {
    p = await page(held(sendAll));
    await pick(p, 1);
    press(p, 'Cutoff', 'End');
    p.sent.length = 0;
    for (const b of ['Undo', 'Undo', 'Redo', 'Redo', 'Compare', 'Compare']) { p.button(b).click(); await settle(2); }
    assert.deepEqual(p.sent, [[0xb0, 74, 10], [0xb0, 74, 127], [0xb0, 74, 10], [0xb0, 74, 127]], sendAll?.label || 'no whole send');
    p.view.destroy();
  }
  // a sound with an edit buffer: its whole send stores nothing and asks nothing (the send that "Send" and audition
  // make without a question), and it is the way this definition gives for a setting without a message
  p = await page(held({ label: 'Send to Test', build: whole, memory: false }));
  await pick(p, 1);
  assert.equal(p.sent.length, 0);
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual(p.sent, [[0xf0, 0x7d, 0x10, 10, 20, 30, 0, 0, 0xf7]], 'the edit buffer send');
  p.view.destroy();
});

test('page: the Studio Quad\'s new algorithm (the unit stops at one) does not go out with Undo, Redo or Compare', async () => {
  const { M } = await import('../js/devices/defs/digitech-studioquad.js');
  const { P, def } = M, prog = def.objects[0];
  const target = M.unit.target;
  const ctx = { channel: 0, loaded: new Set(['program']), data: {} };
  const d = P.make(1, 'Live');
  M.isLive(ctx); // (a new session: the definition forgets the unit it knew)
  M.unit.mirror = Uint8Array.from(d); // the unit plays this program, as after "Store and load"
  const p = await mount(prog, { def, entry: { id: 'digitech-studioquad', model: 'Studio Quad' }, ctx }, { data: d });
  ctx.data = p.g.objectData;
  assert.ok(M.isLive(ctx));
  assert.ok(p.state(), 'the program page keeps steps');
  const kinds = () => p.sent.map((m) => M.parse(Uint8Array.from(m))?.kind || 'other');
  const size = P.structure(d).effects[0].size, was = p.data()[P.at(P.structure(d).effects[0].i)] & 127;
  const next = P.ALG[size].findIndex((m, i) => i !== was && m.name === 'Delay');
  assert.ok(next >= 0);
  const algOf = () => p.data()[P.at(P.structure(p.data()).effects[0].i)] & 127;
  const list = p.control('Algorithm').findAll((e) => e.tagName === 'SELECT')[0];
  list.value = String(next); list.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(2);
  assert.equal(algOf(), next);
  assert.equal(p.sent.length, 0, 'by hand: the Quad takes another algorithm only with Store and load');
  assert.equal(p.chipText(), 'Changed, not sent');
  assert.equal(M.isLive(ctx), false);
  p.button('Undo').click();
  await settle(2);
  assert.equal(algOf(), was);
  assert.ok(M.isLive(ctx), 'the editor shows what the unit plays again');
  p.button('Redo').click();
  await settle(2);
  assert.equal(algOf(), next);
  p.button('Compare').click();
  await settle(2);
  assert.equal(algOf(), was);
  p.button('Compare').click();
  await settle(2);
  assert.equal(algOf(), next);
  p.key(ctrl('z')); p.key(ctrl('y'));
  await settle(2);
  assert.equal(algOf(), next);
  assert.deepEqual(kinds().filter((k) => k === 'module' || k === 'program'), [], 'no message carries an algorithm');
  assert.equal(p.sent.length, 0, 'nothing went out at all');
  assert.equal(p.chipText(), 'Changed, not sent');
  // a value that goes live by hand goes the same way with Undo: its own message, once
  p.button('Undo').click();
  await settle(2);
  assert.ok(M.isLive(ctx));
  const field = p.root.findAll((e) => e.classList.contains('pfield') && cls(e, 'p-label')[0]?.textContent === 'Effect')[0];
  cls(field, 'switch')[0].click(); // Effect 1 off: this goes live
  await settle(2);
  const byHand = p.sent.map((m) => m.join());
  assert.equal(byHand.length, 1, 'by hand: one value message');
  assert.equal(kinds()[0], 'value');
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.sent.length, 2, 'Undo: the same setting\'s message with the old value, once');
  assert.equal(kinds()[1], 'value');
  assert.notEqual(p.sent[1].join(), byHand[0]);
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.sent[2].join(), byHand[0], 'Redo: the message that went by hand');
  assert.ok(kinds().every((k) => k === 'value'), 'never Store and load');
  assert.ok(M.isLive(ctx));
  p.view.destroy();
  M.unit.target = target; M.unit.mirror = null;
});

// ------------------------------------------------------------ objects whose changes wait for a send (notLive: true)
// settings without senders: a send of the page carries them
const quiet = () => ({ notLive: true, nameField: undefined, params: [
  { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127 },
  { key: 'res', label: 'Resonance', group: 'Main', offset: 1, min: 0, max: 127 },
  { key: 'env', label: 'Envelope', group: 'Main', offset: 2, min: 0, max: 127 },
] });
test('page: changes that wait for a send: Undo, Redo and Compare change the editor only, and the whole send ends "not sent"', async () => {
  const whole = (d) => [[0xf0, 0x7d, 0x10, ...d.slice(0, 4), 0xf7]];
  let p = await page({ ...quiet(), sendAll: { label: 'Send to Test', build: whole } });
  assert.ok(p.state(), 'the page has the state line');
  assert.equal(p.chipText(), 'As read');
  press(p, 'Cutoff', 'End');
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Changed, not sent');
  const chipEl = () => cls(p.root, 'state-chip')[0];
  assert.equal(chipEl().title, 'The Test does not have all of this. "Send to Test" sends the whole patch.');
  const send = () => byText(p.root, 'button', 'Send to Test');
  assert.ok(send().classList.contains('attn'), 'the send button is marked');
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.data()[0], 10);
  assert.equal(p.chipText(), 'As read', 'the unit still has the sound as read');
  assert.equal(send().classList.contains('attn'), false);
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.data()[0], 127);
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[0], 10);
  assert.equal(p.chipText(), 'Compare: as read');
  assert.match(p.state().textContent, /Shown: the patch as read, in the editor only\. Compare again brings your version back\./);
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[0], 127);
  p.key(ctrl('z')); p.key(ctrl('y'));
  assert.equal(p.sent.length, 0, 'nothing went out');
  // the whole send: the unit has it
  send().click();
  await settle(4);
  assert.equal(p.sent.length, 1);
  assert.equal(p.chipText(), 'Changed');
  assert.equal(chipEl().title, 'The patch, as read and then changed.');
  assert.equal(send().classList.contains('attn'), false);
  // Undo after the send: the editor is one step behind what the unit has
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.sent.length, 1, 'Undo sends nothing');
  assert.equal(p.chipText(), 'As read, not sent');
  assert.ok(send().classList.contains('attn'));
  p.button('Redo').click();
  await settle(2);
  assert.equal(p.chipText(), 'Changed');
  p.view.destroy();
  // default values: the tooltip says how this page sends
  p = await page({ ...quiet(), sendAll: { label: 'Send to Test', build: whole }, fetch: async () => new Uint8Array(48) }, { loaded: false });
  assert.equal(p.chipText(), 'Not read: default values');
  assert.equal(chipEl().title, 'Default values are shown. Get from device reads the patch from the Test. Changes stay in the editor until you send them.');
  p.view.destroy();
});

test('page: changes that wait for a send: a slot\'s Store and an action that says it sent end "not sent"', async () => {
  const stored = [];
  const slots = { label: 'Patches', banks: [[0, 'User']], count: () => 4, slotLabel: (_b, i) => `U${i + 1}`, store: (_b, i, _ctx, d) => { stored.push(i); return [[0xf0, 0x7d, 0x30, i, d[0], 0xf7]]; } };
  // the unit has it only through Store
  let p = await page({ ...quiet(), slots });
  const chipEl = () => cls(p.root, 'state-chip')[0];
  press(p, 'Resonance', 'End');
  assert.equal(p.sent.length, 0);
  assert.equal(p.chipText(), 'Changed, not sent');
  assert.equal(chipEl().title, 'The Test does not have all of this. Store keeps it in the Test.');
  const card = cls(p.root, 'slots')[0];
  const store = () => cls(card, 'slot-acts')[0].findAll((e) => e.tagName === 'BUTTON' && !e.hidden).at(-1);
  assert.match(store().textContent, /^Store/);
  assert.ok(store().classList.contains('attn'), 'Store is marked: it is the send');
  card.findAll((e) => e.tagName === 'TBODY')[0].findAll((e) => e.tagName === 'TR')[1].click();
  await settle(2);
  store().click();
  await answer('Store');
  await settle(4);
  assert.deepEqual(stored, [1]);
  assert.deepEqual(p.sent, [[0xf0, 0x7d, 0x30, 1, 10, 0xf7]]);
  assert.equal(p.chipText(), 'Stored in U2');
  assert.equal(store().classList.contains('attn'), false);
  press(p, 'Envelope', 'End');
  assert.equal(p.chipText(), 'Changed, not sent');
  assert.ok(store().classList.contains('attn'));
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.chipText(), 'Changed', 'back at what was stored: the unit has it');
  assert.equal(store().classList.contains('attn'), false);
  p.view.destroy();
  // an action that sends the object and says so
  let agree = true;
  const acts = [{ label: 'Send changes', sends: true, run: async (api) => { if (!agree) return undefined; api.send([[0xf0, 0x7d, 0x40, api.data[0], 0xf7]]); return true; } }, { label: 'Play', run: async (api) => { api.send([[0x90, 60, 100]]); return true; } }];
  p = await page({ ...quiet(), actions: acts });
  press(p, 'Cutoff', 'End');
  assert.equal(p.chipText(), 'Changed, not sent');
  const act = (label) => byText(p.root, 'button', label);
  assert.ok(act('Send changes').classList.contains('attn'));
  assert.equal(act('Play').classList.contains('attn'), false);
  act('Play').click();
  await settle(3);
  assert.equal(p.chipText(), 'Changed, not sent', 'an action that does not send the object changes nothing');
  agree = false;
  act('Send changes').click();
  await settle(3);
  assert.equal(p.chipText(), 'Changed, not sent', 'the person cancelled: run() did not give true');
  agree = true;
  act('Send changes').click();
  await settle(3);
  assert.equal(p.chipText(), 'Changed');
  assert.equal(act('Send changes').classList.contains('attn'), false);
  p.view.destroy();
});

test('page: a waiting object whose send the page does not know of says "Changed", never "not sent"', async () => {
  // "Send settings" does not say whether it sent (no action.sends): the page cannot take "not sent" back
  const p = await page({ ...quiet(), actions: [{ label: 'Send settings', run: async () => {} }] });
  assert.equal(knowsSends(p.obj), false);
  press(p, 'Cutoff', 'End');
  assert.equal(p.chipText(), 'Changed');
  assert.equal(cls(p.root, 'state-chip')[0].title, 'The patch, as read and then changed. Changes stay in the editor until you send them.');
  assert.equal(byText(p.root, 'button', 'Send settings').classList.contains('attn'), false);
  p.button('Undo').click();
  await settle(2);
  assert.equal(p.chipText(), 'As read');
  assert.equal(p.sent.length, 0);
  p.view.destroy();
  // which objects the page knows the sends of
  const o = (more) => ({ key: 'x', label: 'X', params: [{ key: 'a', offset: 0 }], ...more });
  assert.equal(waits(o({ notLive: true })), true);
  assert.equal(waits(o({})), false);
  assert.equal(waits(Object.defineProperty(o({}), 'notLive', { get: () => true })), false, 'by the unit\'s state: not always');
  assert.equal(knowsSends(o({})), true, 'a live object: each change says whether it went');
  assert.equal(knowsSends(o({ notLive: true })), false, 'nothing sends it');
  assert.equal(knowsSends(o({ notLive: true, sendAll: { label: 'Send', build: () => [] } })), true);
  assert.equal(knowsSends(o({ notLive: true, slots: { store: () => [] } })), true);
  assert.equal(knowsSends(o({ notLive: true, actions: [{ label: 'Send changes', sends: true }] })), true);
  assert.equal(knowsSends(o({ notLive: true, sendAll: { label: 'Send', build: () => [] }, actions: [{ label: 'Write to slot...' }] })), false, 'a send action that does not say');
  assert.equal(knowsSends(o({ notLive: true, sendAll: { label: 'Send', build: () => [] }, actions: [{ label: 'Send a test note', sends: false }, { label: 'Init' }, { label: 'Save as WAV' }] })), true);
});

test('page: a page of the definition\'s own that keeps its steps shows them in the same state line, with the same keys', async () => {
  // the panel's own model: a list of versions and what the unit has
  const model = { steps: [], redo: [], first: null, edited: null, unsent: false };
  const calls = [];
  let hooks = null;
  const panel = (e) => {
    hooks = e;
    model.first ??= Uint8Array.from(e.data());
    const put = (d) => { e.data().set(d); e.stateChanged(); };
    return {
      render(body) { body.append(document.createElement('div')); }, shows: () => false,
      state: () => ({ compare: !!model.edited, fromUnit: true, changed: !sameBytes(model.edited || e.data(), model.first), unsent: model.unsent, canUndo: model.steps.length > 0 && !model.edited, canRedo: model.redo.length > 0 && !model.edited }),
      undo() { calls.push('undo'); if (model.edited || !model.steps.length) return; model.redo.push(Uint8Array.from(e.data())); put(model.steps.pop()); },
      redo() { calls.push('redo'); if (model.edited || !model.redo.length) return; model.steps.push(Uint8Array.from(e.data())); put(model.redo.pop()); },
      compare() { calls.push('compare'); if (model.edited) { const x = model.edited; model.edited = null; put(x); } else { model.edited = Uint8Array.from(e.data()); put(model.first); } },
    };
  };
  const p = await page({ panel, toCommon: () => ({}), sendAll: { label: 'Send to Test', build: (d) => [[0xf0, 0x7d, 0x10, d[0], 0xf7]] } });
  assert.equal(p.E(), null, 'the editor keeps no steps for it');
  assert.ok(p.state(), 'the state line is in the head');
  assert.equal(p.chipText(), 'As read');
  assert.equal(p.button('Undo').disabled, true);
  assert.equal(p.button('Compare').disabled, true);
  // a change made on the panel
  model.steps.push(Uint8Array.from(p.data())); p.data()[0] = 99; hooks.stateChanged();
  assert.equal(p.chipText(), 'Changed');
  assert.equal(p.button('Undo').disabled, false);
  p.button('Compare').click();
  assert.equal(p.chipText(), 'Compare: as read');
  assert.equal(p.data()[0], 10);
  assert.equal(p.button('Undo').disabled, true);
  assert.match(p.state().textContent, /Shown: the patch as read\. Compare again brings your version back\./);
  p.button('Compare').click();
  assert.equal(p.data()[0], 99);
  p.key(ctrl('z'));
  assert.equal(p.data()[0], 10);
  assert.equal(p.chipText(), 'As read');
  p.key(ctrl('y'));
  assert.equal(p.data()[0], 99);
  p.key(ctrl('z', { shiftKey: true }));
  assert.deepEqual(calls, ['compare', 'compare', 'undo', 'redo', 'redo']);
  const typing = ctrl('z', { target: { tagName: 'INPUT', type: 'text' } });
  p.key(typing);
  assert.equal(calls.length, 5, 'a text box keeps its own undo');
  // the unit does not have it: the chip and the mark on the send button
  model.unsent = true; hooks.stateChanged();
  assert.equal(p.chipText(), 'Changed, not sent');
  assert.ok(byText(p.root, 'button', 'Send to Test').classList.contains('attn'));
  p.view.destroy();
  p.key(ctrl('z'));
  assert.equal(calls.length, 5, 'not after the page is gone');
});
