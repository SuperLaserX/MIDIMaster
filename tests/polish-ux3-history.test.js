// Polish, UX stage 3 (intdocs/polish/PROGRESS.md), part 2: undo, redo, compare and the state line of an editor page
// (U3, live objects). js/devices/generic/edits.js keeps the steps; views/editor.js shows them and tells the unit.
//  - A step is one move of one control; a read, a file and a typed name are steps too.
//  - Undo, redo and compare send what a change on the page sends: each setting that differs as its own message. The
//    whole sound goes only where that send stores nothing in the unit and asks nothing.
//  - Nothing is sent while changes wait for a send (live changes off), without a connection, or when no message
//    carries the change: the state line then says "Changed, not sent".
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { editState, look, noteChange, noteTold, noteSent, noteLost, noteLoad, noteEdit, stepBack, stepOn, isChanged, isUnsent, chip, keepsHistory, sameBytes } from '../js/devices/generic/edits.js';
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
  assert.equal(keepsHistory(plain({ panel: () => ({}) })), false, 'a page of the definition\'s own: not yet');
  assert.equal(keepsHistory(plain({ notLive: true })), false, 'changes always wait for a send: not yet');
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
async function page(more = {}, { connected = true, loaded = true } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const sent = [];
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
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { patch: init() }, slotNames: {}, loadedKeys: new Set(loaded ? ['patch'] : []), loading: new Set(), setBusy() {}, connected,
    pages: [{ key: 'patch', label: 'Patch' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: () => {} }, error: GenericContext.prototype.error,
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData: GenericContext.prototype.setObjectData,
    setParam: GenericContext.prototype.setParam,
  });
  if (loaded) (g.unitHolds = new Set()).add('patch'); // as after a read from the unit
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const control = (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0];
  const state = () => cls(root, 'obj-state')[0] || null;
  const button = (label) => byText(state(), 'button', label);
  return { g, obj, sent, root, view, control, state, button, chipText: () => cls(root, 'state-chip')[0]?.textContent ?? null,
    data: () => g.objectData.patch, E: () => g.edits?.patch ?? null,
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
  assert.match(p.state().textContent, /The patch as read is shown\. Compare again brings your version back\./);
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
  for (const more of [{ history: false }, { notLive: true }, { panel: () => ({ render() {} }) }]) {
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
