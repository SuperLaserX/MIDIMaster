// Polish, UX stage 3 (intdocs/polish/PROGRESS.md), part 4: the edited sound is kept when the device is left (U15).
// js/devices/generic/kept.js keeps it on this computer; edits.js and views/editor.js show it.
//  - A sound that was changed and not stored stays when the device closes; with Compare on, the edited version.
//  - When the device opens again it is in the editor: nothing is read over it and nothing is sent.
//  - The state line says "Kept, not sent", with the time, and "Discard" removes it. Undo brings it back.
//  - This computer only: one entry for each device and object; in demo mode in memory only.
// No MIDI port is used.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { UX } from '../js/core/ux.js';
import { editState, noteChange, noteLoad, noteSent, noteDiscard, stepBack, chip, chipFor, sameBytes } from '../js/devices/generic/edits.js';
import { restoreKept, keepEdits, keptEdit, dropKept, toKeep, MAX_OBJECT, BUDGET } from '../js/devices/generic/kept.js';

let restore;
const disk = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let full = false; // the storage takes nothing more
let toasts;
const docKeys = [];
before(() => {
  restore = installFakeDom();
  toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  document.addEventListener = (type, fn) => { if (type === 'keydown') docKeys.push(fn); };
  document.removeEventListener = (type, fn) => { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); };
  document.querySelector = () => null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); disk.set(k, String(v)); },
    removeItem: (k) => disk.delete(k),
  } });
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
beforeEach(() => { disk.clear(); full = false; UX.keepEdits = true; });

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const B = (...x) => Uint8Array.from(x);
const INDEX = 'midimaster.kept';
const entryOf = (id, key) => JSON.parse(disk.get(`${INDEX}.${id}.${key}`) || 'null');
const indexNow = () => JSON.parse(disk.get(INDEX) || '{}');

// ------------------------------------------------------------ kept.js: the store
const SIZE = 8;
const plain = (more = {}) => ({ key: 'patch', label: 'Patch', init: () => new Uint8Array(SIZE), params: [{ key: 'a', offset: 0 }], ...more });
/** A device context as the store sees it: `objs` with their data as read from the unit, and their pages shown. */
function device(id = 'dev-a', objs = [plain()], { demo = false, shown = true } = {}) {
  const g = { entry: { id, model: 'Test' }, def: { objects: objs }, demo, objectData: {}, loadedKeys: new Set(), unitHolds: new Set() };
  g.setObjectData = function set(key, data, how) { noteLoad(this, key, Uint8Array.from(data), how); this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); };
  for (const o of objs) {
    g.objectData[o.key] = o.init();
    g.loadedKeys.add(o.key);
    g.unitHolds.add(o.key);
    if (shown) editState(g, o, g.objectData[o.key]);
  }
  return g;
}
/** A change of one byte, as a control of the page makes it. */
function change(g, key, at, value, sent = true) {
  g.objectData[key][at] = value;
  noteChange(g.edits[key], g.objectData[key], `p${at}`, sent);
}

test('store: a changed sound is kept, one entry for each device and object; as read again, the entry goes', () => {
  const g = device();
  keepEdits(g, 1000);
  assert.equal(disk.size, 0, 'a sound as read is not kept');
  change(g, 'patch', 0, 5);
  keepEdits(g, 2000);
  assert.deepEqual(indexNow(), { 'dev-a': { patch: { at: 2000, n: disk.get(`${INDEX}.dev-a.patch`).length } } });
  assert.deepEqual([entryOf('dev-a', 'patch').at, entryOf('dev-a', 'patch').len], [2000, SIZE]);
  const k = keptEdit(g, g.def.objects[0]);
  assert.deepEqual([k.at, [...k.data]], [2000, [5, 0, 0, 0, 0, 0, 0, 0]]);
  // the same bytes again: not written again (the time of the entry stays)
  keepEdits(g, 3000);
  assert.equal(entryOf('dev-a', 'patch').at, 2000);
  // another value: written
  change(g, 'patch', 1, 6);
  keepEdits(g, 4000);
  assert.equal(entryOf('dev-a', 'patch').at, 4000);
  // 8-bit data comes back as it was
  change(g, 'patch', 2, 255);
  keepEdits(g, 5000);
  assert.deepEqual([...keptEdit(g, g.def.objects[0]).data.slice(0, 3)], [5, 6, 255]);
  // the changes taken back: nothing to keep
  g.objectData.patch.fill(0);
  noteChange(g.edits.patch, g.objectData.patch, null, true);
  keepEdits(g, 6000);
  assert.equal(disk.size, 0, 'the entry and the index are gone');
  assert.equal(keptEdit(g, g.def.objects[0]), null);
});

test('store: this computer only, and in demo mode in memory only', () => {
  const g = device('dev-demo', [plain()], { demo: true });
  change(g, 'patch', 0, 9);
  keepEdits(g, 1000);
  assert.equal(disk.size, 0, 'nothing is persisted in demo mode');
  assert.deepEqual([...keptEdit(g, g.def.objects[0]).data.slice(0, 1)], [9]);
  // the same device opened again in demo mode has it; outside demo mode it does not
  const again = device('dev-demo', [plain()], { demo: true, shown: false });
  assert.equal(restoreKept(again), 1);
  assert.equal(again.objectData.patch[0], 9);
  const real = device('dev-demo', [plain()], { shown: false });
  assert.equal(restoreKept(real), 0);
  dropKept(g, 'patch');
  assert.equal(keptEdit(g, g.def.objects[0]), null);
});

test('store: with Compare on, the edited version is kept, not the one shown', () => {
  const g = device();
  change(g, 'patch', 0, 7);
  const E = g.edits.patch;
  E.compare = { edited: Uint8Array.from(g.objectData.patch) };
  g.objectData.patch = Uint8Array.from(E.base); // (the sound as read is shown)
  E.cur = Uint8Array.from(E.base);
  assert.equal(toKeep(E, g.objectData.patch), true);
  keepEdits(g, 1000);
  assert.equal(keptEdit(g, g.def.objects[0]).data[0], 7);
});

test('store: a sound stored in a slot just now is not kept; one that was only sent is', () => {
  const g = device();
  change(g, 'patch', 0, 7);
  const E = g.edits.patch;
  noteSent(E, g.objectData.patch); // the whole sound went to the edit buffer: the unit can lose it
  keepEdits(g, 1000);
  assert.ok(keptEdit(g, g.def.objects[0]), 'changed and sent: kept');
  E.stored = { label: 'A12', data: Uint8Array.from(g.objectData.patch) };
  keepEdits(g, 2000);
  assert.equal(disk.size, 0, 'stored: the unit has it');
  change(g, 'patch', 1, 3); // changed again after the store
  keepEdits(g, 3000);
  assert.ok(keptEdit(g, g.def.objects[0]));
});

test('store: an object that keeps no steps, or whose page was not shown, is not kept', () => {
  const objs = [plain({ key: 'ro', readOnly: true }), plain({ key: 'own', history: false }), plain({ key: 'unseen' })];
  const g = device('dev-b', objs, { shown: false });
  for (const o of objs) g.objectData[o.key][0] = 9;
  keepEdits(g, 1000);
  assert.equal(disk.size, 0);
});

test('store: one object of at most MAX_OBJECT bytes', () => {
  const big = plain({ key: 'big', init: () => new Uint8Array(MAX_OBJECT + 1) });
  const g = device('dev-big', [big]);
  change(g, 'big', 0, 1);
  keepEdits(g, 1000);
  assert.equal(disk.size, 0, 'too large for one entry');
});

test('store: the oldest entries go first when all of them are too much', () => {
  const size = 200000; // about 266 700 characters as text: five fit, the sixth does not
  const text = Math.ceil(size / 3) * 4;
  assert.ok(size <= MAX_OBJECT && text * 5 < BUDGET && text * 6 > BUDGET);
  const mk = (id) => device(id, [plain({ init: () => new Uint8Array(size) })]);
  const devs = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(mk);
  for (const [i, d] of devs.entries()) { change(d, 'patch', 0, i + 1); keepEdits(d, 1000 * (i + 1)); }
  assert.deepEqual(Object.keys(indexNow()).sort(), ['d2', 'd3', 'd4', 'd5', 'd6'], 'the oldest went');
  assert.equal(disk.has(`${INDEX}.d1.patch`), false);
  assert.equal(keptEdit(devs[5], devs[5].def.objects[0]).data[0], 6);
  // d2 is written again: it is the newest now, and d3 goes for the next one
  change(devs[1], 'patch', 1, 9); keepEdits(devs[1], 9000);
  change(devs[0], 'patch', 1, 9); keepEdits(devs[0], 10000);
  assert.deepEqual(Object.keys(indexNow()).sort(), ['d1', 'd2', 'd4', 'd5', 'd6']);
});

test('store: a full or missing storage breaks nothing; core/ux.js keepEdits false keeps nothing', () => {
  const g = device();
  change(g, 'patch', 0, 5);
  full = true;
  assert.doesNotThrow(() => keepEdits(g, 1000));
  assert.equal(disk.size, 0);
  assert.equal(keptEdit(g, g.def.objects[0]), null);
  full = false;
  keepEdits(g, 2000);
  assert.ok(keptEdit(g, g.def.objects[0]), 'kept at the next try');
  UX.keepEdits = false;
  const off = device('dev-off');
  change(off, 'patch', 0, 5);
  keepEdits(off, 3000);
  assert.equal(indexNow()['dev-off'], undefined);
  assert.equal(restoreKept(device('dev-a', [plain()], { shown: false })), 0, 'and nothing comes back');
  UX.keepEdits = true;
  // an entry that cannot be read is dropped
  disk.set(`${INDEX}.dev-a.patch`, '{"at":1,"len":8,"d":"***"}');
  assert.equal(keptEdit(g, g.def.objects[0]), null);
  assert.equal(disk.size, 0);
});

test('store: at open the kept sound is in the editor, marked kept; another layout or a missing object drops the entry', () => {
  const g = device('dev-c', [plain(), plain({ key: 'other' })]);
  change(g, 'patch', 0, 5);
  change(g, 'other', 3, 8);
  keepEdits(g, 1000);
  // the device opens again
  const g2 = device('dev-c', [plain(), plain({ key: 'other' })], { shown: false });
  g2.unitHolds.clear();
  assert.equal(restoreKept(g2), 2);
  assert.deepEqual([g2.objectData.patch[0], g2.objectData.other[3]], [5, 8]);
  assert.ok(g2.loadedKeys.has('patch'), 'its page reads nothing at open');
  assert.deepEqual(g2.kept, { patch: { at: 1000 }, other: { at: 1000 } });
  // nothing changed and no page shown: the entries stay as they are
  keepEdits(g2, 2000);
  assert.equal(entryOf('dev-c', 'patch').at, 1000);
  // a read replaces one of them without its page: that entry goes
  g2.setObjectData('other', B(1, 1, 1, 1, 1, 1, 1, 1), { fromUnit: true });
  keepEdits(g2, 3000);
  assert.deepEqual(Object.keys(indexNow()['dev-c']), ['patch']);
  // the definition changed: the object has another size, or is gone
  const g3 = device('dev-c', [plain({ init: () => new Uint8Array(SIZE + 1) })], { shown: false });
  assert.equal(restoreKept(g3), 0);
  assert.equal(disk.size, 0, 'dropped');
  change(g, 'patch', 1, 5); keepEdits(g, 4000);
  const g4 = device('dev-c', [plain({ key: 'renamed' })], { shown: false });
  assert.equal(restoreKept(g4), 0);
  assert.equal(disk.size, 0);
});

// ------------------------------------------------------------ edits.js: the state of a kept sound
test('edits: a kept sound says "Kept, not sent"; changed, compared, sent and read from there', () => {
  const obj = plain();
  const g = { objectData: { patch: B(5, 0, 0, 0, 0, 0, 0, 0) }, kept: { patch: { at: 1000 } } };
  const E = editState(g, obj, g.objectData.patch);
  assert.deepEqual([E.kept, E.fromUnit, E.unit, E.behind], [{ at: 1000 }, false, null, true]);
  assert.deepEqual(chip(E, g.objectData.patch), { kind: 'kept', text: 'Kept, not sent', unsent: true });
  assert.deepEqual(chip(E, g.objectData.patch, { tracked: false }), { kind: 'kept', text: 'Kept', unsent: false }, 'a page that does not know its sends never says "not sent"');
  assert.equal(toKeep(E, g.objectData.patch), true, 'it stays kept until it went somewhere');
  // changed further: the usual words, and Compare shows the kept version
  const d = g.objectData.patch;
  d[1] = 9; noteChange(E, d, 'b', true);
  assert.equal(chip(E, d).text, 'Changed, not sent', 'one setting was sent; the unit still lacks the kept ones');
  E.compare = { edited: Uint8Array.from(d) };
  assert.equal(chip(E, E.base).text, 'Compare: as kept');
  E.compare = null;
  // the whole sound was sent: the unit has it
  noteSent(E, d);
  assert.equal(E.kept, null);
  assert.equal(chip(E, d).text, 'Changed');
  // facts alone
  assert.deepEqual(chipFor({ kept: true, unsent: true }), { kind: 'kept', text: 'Kept, not sent', unsent: true });
  assert.equal(chipFor({ kept: true, fromUnit: true }).text, 'As read', 'a sound read from the unit is not a kept one');
  assert.equal(chipFor({ kept: true, changed: true, unsent: true }).text, 'Changed, not sent');
});

test('edits: a read replaces the kept sound as one undo step', () => {
  const obj = plain();
  const g = { objectData: {}, loadedKeys: new Set() };
  noteLoad(g, 'patch', B(5, 5, 0, 0, 0, 0, 0, 0), { kept: { at: 1000 } }); // (kept.js restoreKept, before a page is shown)
  g.objectData.patch = B(5, 5, 0, 0, 0, 0, 0, 0);
  assert.deepEqual(g.kept, { patch: { at: 1000 } });
  const E = editState(g, obj, g.objectData.patch);
  assert.equal(chip(E, g.objectData.patch).text, 'Kept, not sent');
  const read = B(1, 2, 3, 4, 0, 0, 0, 0);
  noteLoad(g, 'patch', read, { fromUnit: true });
  g.objectData.patch = read;
  assert.equal(E.kept, null);
  assert.equal(g.kept.patch, undefined);
  assert.equal(chip(E, read).text, 'As read');
  assert.equal(toKeep(E, read), false);
  assert.deepEqual([...stepBack(E, read)], [5, 5, 0, 0, 0, 0, 0, 0], 'Undo brings the kept sound back');
  // a kept sound that arrives while its page is shown (after a definition's own restore): no step for the defaults
  const g2 = { objectData: { patch: new Uint8Array(SIZE) } };
  const E2 = editState(g2, obj, g2.objectData.patch, { fresh: true });
  noteLoad(g2, 'patch', B(7, 0, 0, 0, 0, 0, 0, 0), { kept: { at: 5 } });
  assert.deepEqual([E2.kept, E2.H.canUndo, E2.behind], [{ at: 5 }, false, true]);
});

test('edits: Discard without a read: default values, and the kept sound is the step before', () => {
  const obj = plain();
  const g = { objectData: { patch: B(5, 5, 0, 0, 0, 0, 0, 0) }, kept: { patch: { at: 1000 } }, loadedKeys: new Set(['patch']) };
  const E = editState(g, obj, g.objectData.patch);
  const init = obj.init();
  noteDiscard(g, 'patch', init);
  g.objectData.patch = init;
  g.loadedKeys.delete('patch');
  assert.deepEqual([E.kept, g.kept.patch, E.fresh, E.behind], [null, undefined, true, false]);
  assert.equal(chip(E, init, { loaded: false }).text, 'Not read: default values');
  assert.equal(toKeep(E, init), false);
  // a read now replaces the default values without a step of their own: one Undo gives the kept sound
  const read = B(1, 2, 3, 4, 0, 0, 0, 0);
  noteLoad(g, 'patch', read, { fromUnit: true });
  g.objectData.patch = read;
  assert.deepEqual([...stepBack(E, read)], [5, 5, 0, 0, 0, 0, 0, 0]);
  assert.equal(E.H.canUndo, false);
  // without a read: Undo brings it back as a changed sound, which is kept again
  const g2 = { objectData: { patch: B(5, 5, 0, 0, 0, 0, 0, 0) }, kept: { patch: { at: 1000 } } };
  const E2 = editState(g2, obj, g2.objectData.patch);
  noteDiscard(g2, 'patch', obj.init());
  const back = stepBack(E2, obj.init());
  assert.deepEqual([...back], [5, 5, 0, 0, 0, 0, 0, 0]);
  assert.equal(E2.fresh, false, 'a read after that is a step: the sound is the person\'s again');
  assert.equal(chip(E2, back, { loaded: false }).text, 'Changed');
  assert.equal(toKeep(E2, back), true);
});

// ------------------------------------------------------------ the device and its page
const P_SIZE = 16;
const pInit = () => { const d = new Uint8Array(P_SIZE); d.set([10, 20, 30]); return d; };
/** A device with one live patch: two dials (CC 74, 75), a whole send, and a read that the test answers. */
function synth(more = {}) {
  const unit = { reads: 0, data: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), fail: false };
  const obj = {
    key: 'patch', label: 'Patch', init: pInit,
    params: [
      { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, send: (v) => [[0xb0, 74, v]] },
      { key: 'res', label: 'Resonance', group: 'Main', offset: 1, min: 0, max: 127, send: (v) => [[0xb0, 75, v]] },
    ],
    fetch: async () => { unit.reads++; if (unit.fail) throw new Error('No reply from the unit'); return Uint8Array.from(unit.data); },
    sendAll: { label: 'Send to device', build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] },
    ...more,
  };
  return { entry: { id: 'kept-synth', title: 'Kept synth', maker: 'Test', model: 'KS-1', type: 'syn' }, def: { objects: [obj] }, obj, unit };
}
function fakeHost({ demo = false, connected = true } = {}) {
  const sent = [], errors = [];
  const settings = Object.assign(new Emitter(), { value: { midi: { sysexGap: 0, replyTimeout: 300, bytesPerSecond: 1000000, defaultOutput: '' } }, update() {}, get: () => undefined });
  const transport = Object.assign(new Emitter(), { input: connected ? { name: 'in' } : null, output: connected ? { name: 'out' } : null, connected, send: (b) => { sent.push([...b]); } });
  return {
    demo, transport, settings, sent, errors,
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, setChannel() {}, setStatus() {}, setOnline() {}, error: (e) => { errors.push(e); }, nav() {},
    shell: Object.assign(new Emitter(), { real: { access: null }, settings, device: null }),
    useTransport(t) { this.transport = t; },
  };
}
/** The device opened, and its Patch page shown. */
async function open(s, host, params = {}) {
  const { createGenericModule } = await import('../js/devices/generic/module.js');
  const inst = await createGenericModule(s.entry, s.def).create(host);
  const g = inst.context;
  await g.restoring;
  const root = document.createElement('div');
  const view = inst.render('patch', root, params);
  await settle(4);
  const state = () => cls(root, 'obj-state')[0] || null;
  return { inst, g, root, view, state, sent: host.sent,
    button: (label) => byText(state(), 'button', label), head: (label) => byText(root, 'button', label),
    chip: () => cls(root, 'state-chip')[0] || null, note: () => cls(root, 'state-note')[0]?.textContent ?? '',
    control: (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0],
    data: () => g.objectData.patch, E: () => g.edits?.patch ?? null,
    close() { view.destroy(); inst.destroy(); } };
}
function press(p, label, key) {
  const k = p.control(label);
  const ev = new Event('keydown', { bubbles: true });
  Object.assign(ev, { key, target: k });
  k.dispatchEvent(ev);
}

test('device: a changed sound is there again when the device opens; nothing is read and nothing is sent', async () => {
  const s = synth();
  const h1 = fakeHost();
  const a = await open(s, h1);
  assert.equal(s.unit.reads, 1, 'a page that is opened first reads its object');
  assert.equal(a.chip().textContent, 'As read');
  press(a, 'Cutoff', 'End');
  await settle(4);
  assert.deepEqual(h1.sent, [[0xb0, 74, 127]]);
  assert.equal(a.chip().textContent, 'Changed');
  assert.equal(a.button('Discard').hidden, true, 'nothing kept is shown');
  a.close();
  assert.equal(indexNow()['kept-synth'].patch.at > 0, true, 'kept on this computer as the device closes');
  // the device opens again
  const h2 = fakeHost();
  const b = await open(s, h2);
  await settle(8);
  assert.equal(s.unit.reads, 1, 'no read at open: it would replace the kept sound');
  assert.deepEqual(h2.sent, [], 'nothing is sent on return');
  assert.deepEqual([...b.data().slice(0, 3)], [127, 2, 3]);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  assert.ok(b.chip().classList.contains('kept') && b.chip().classList.contains('unsent'));
  assert.match(b.chip().title, /as kept on this computer \(today, .+\)\. Nothing was sent when the page opened\. "Send to device" sends the whole patch\. Get from device reads the patch from the KS-1\./);
  assert.match(b.note(), /^Kept on this computer: today, .+\. Nothing was sent\.$/);
  assert.equal(b.button('Discard').hidden, false);
  assert.match(b.button('Discard').title, /^Remove the kept version\. The patch is then read from the KS-1\. Undo brings the kept version back\.$/);
  assert.ok(b.head('Send to device').classList.contains('attn'), 'the send button is marked');
  assert.equal(b.button('Undo').disabled, true);
  assert.equal(b.button('Compare').disabled, true);
  assert.deepEqual(h2.errors, []);
  // left again without a change: it stays kept, with the time of the first keeping
  const at = entryOf('kept-synth', 'patch').at;
  b.close();
  assert.equal(entryOf('kept-synth', 'patch').at, at);
  // the whole send: the unit has it, the mark and the note go; it is not kept any more
  const h3 = fakeHost();
  const c = await open(s, h3);
  c.head('Send to device').click();
  await settle(4);
  assert.equal(h3.sent.length, 1);
  assert.equal(h3.sent[0][0], 0xf0);
  assert.equal(c.chip().textContent, 'As loaded');
  assert.equal(c.note(), '');
  assert.equal(c.button('Discard').hidden, true);
  c.close();
  assert.equal(disk.size, 0);
});

test('device: Discard reads the object in place of the kept sound; Undo brings the kept sound back', async () => {
  const s = synth();
  const a = await open(s, fakeHost());
  press(a, 'Cutoff', 'End');
  press(a, 'Resonance', 'Home');
  a.close();
  const h2 = fakeHost();
  const b = await open(s, h2);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  // a read that fails leaves the kept sound
  s.unit.fail = true;
  b.button('Discard').click();
  await settle(6);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  assert.deepEqual([...b.data().slice(0, 2)], [127, 0]);
  assert.ok(keptEdit(b.g, s.obj), 'still kept');
  assert.equal(h2.errors.length, 1);
  // the read works
  s.unit.fail = false;
  b.button('Discard').click();
  await settle(6);
  assert.equal(b.chip().textContent, 'As read');
  assert.deepEqual([...b.data().slice(0, 2)], [1, 2]);
  assert.equal(b.button('Discard').hidden, true);
  assert.equal(disk.size, 0, 'the entry is gone');
  assert.deepEqual(h2.sent, [], 'nothing was sent');
  // Undo: the kept sound again, told to the unit as a change on the page is
  b.button('Undo').click();
  await settle(4);
  assert.deepEqual([...b.data().slice(0, 2)], [127, 0]);
  assert.deepEqual(h2.sent, [[0xb0, 74, 127], [0xb0, 75, 0]]);
  assert.equal(b.chip().textContent, 'Changed');
  b.close();
  assert.ok(entryOf('kept-synth', 'patch'), 'and kept again when the device is left');
});

test('device: Discard without a connection shows default values; nothing is sent; Undo brings the kept sound back', async () => {
  const s = synth();
  const a = await open(s, fakeHost());
  press(a, 'Cutoff', 'End');
  a.close();
  const h2 = fakeHost({ connected: false });
  const b = await open(s, h2);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  assert.match(b.button('Discard').title, /Default values are then shown\./);
  b.button('Discard').click();
  await settle(4);
  assert.equal(b.chip().textContent, 'Not read: default values');
  assert.deepEqual([...b.data().slice(0, 3)], [10, 20, 30]);
  assert.equal(b.g.loadedKeys.has('patch'), false, 'the page reads the object once the unit is there');
  assert.equal(disk.size, 0);
  assert.equal(b.button('Discard').hidden, true);
  b.button('Undo').click();
  await settle(4);
  assert.deepEqual([...b.data().slice(0, 3)], [127, 2, 3]);
  assert.equal(b.chip().textContent, 'Changed, not sent');
  assert.deepEqual(h2.sent, []);
  assert.equal(s.unit.reads, 1);
  b.close();
  assert.ok(entryOf('kept-synth', 'patch'));
});

test('device: with Compare on, the edited version is kept: when the page goes and when the device closes', async () => {
  const s = synth();
  const a = await open(s, fakeHost());
  press(a, 'Cutoff', 'End');
  a.button('Compare').click();
  await settle(4);
  assert.equal(a.data()[0], 1, 'the sound as read is shown');
  a.g.keepNow(); // (the window closes: pagehide)
  assert.equal(keptEdit(a.g, s.obj).data[0], 127);
  a.close();
  assert.equal(keptEdit(a.g, s.obj).data[0], 127);
  const b = await open(s, fakeHost());
  assert.equal(b.data()[0], 127);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  // changed further and compared: the kept version is what Compare shows
  press(b, 'Resonance', 'End');
  assert.equal(b.chip().textContent, 'Changed, not sent');
  b.button('Compare').click();
  await settle(4);
  assert.equal(b.chip().textContent, 'Compare: as kept');
  assert.equal(b.button('Discard').hidden, true, 'not while the kept version is compared');
  b.button('Compare').click();
  await settle(4);
  assert.equal(b.data()[1], 127);
  b.close();
});

test('device: kept soon after a change, and what a definition restores itself comes first', async () => {
  const s = synth();
  const a = await open(s, fakeHost());
  press(a, 'Cutoff', 'End');
  assert.ok(a.g.keepTimer, 'written soon, not at every move');
  a.g.keepNow();
  assert.equal(a.g.keepTimer, null);
  assert.equal(keptEdit(a.g, s.obj).data[0], 127);
  a.close();
  // a definition that puts its own kept state back at open: the person's edit is the newer one
  const own = synth();
  own.def.restore = async (g) => { g.setObjectData('patch', new Uint8Array(P_SIZE).fill(3)); };
  const b = await open(own, fakeHost());
  assert.equal(b.data()[0], 127);
  assert.equal(b.chip().textContent, 'Kept, not sent');
  b.close();
  // a page of another device is not touched
  const other = synth();
  other.entry = { ...other.entry, id: 'other-synth' };
  const c = await open(other, fakeHost());
  assert.equal(c.chip().textContent, 'As read');
  c.close();
});

test('device: a page that does not know its sends says "Kept", never "not sent"', async () => {
  const waitsFor = { notLive: true, sendAll: undefined, actions: [{ label: 'Send as a bulk dump', run: () => {} }] };
  const s = synth(waitsFor);
  const a = await open(s, fakeHost());
  press(a, 'Cutoff', 'End');
  assert.equal(a.chip().textContent, 'Changed');
  a.close();
  const h2 = fakeHost();
  const b = await open(s, h2);
  assert.equal(b.chip().textContent, 'Kept');
  assert.ok(!b.chip().classList.contains('unsent'));
  assert.equal(b.button('Discard').hidden, false);
  assert.deepEqual(h2.sent, []);
  b.close();
});
