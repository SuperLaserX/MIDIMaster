// Polish, UX stage 3 (intdocs/polish/PROGRESS.md), part 1: three defects.
//  - A read that the person asked for goes before the names read in the background, no names read starts while the
//    unit did not answer the page's own read, and the busy line of the person's read stays (finding 17).
//  - A reply in which the unit refuses a request is not data: a dump does not save it and says so, the Head Library
//    import leaves it out (finding 20, def.refusal).
//  - What the person types is kept when the page is drawn again; a box that is removed sets nothing (finding 28).
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
const kept = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let toasts;
before(() => {
  restore = installFakeDom();
  toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
  // the focus and the caret, which the small test DOM leaves out: enough for "the box with the focus"
  const P = Element.prototype;
  P.focus = function focus() { document.activeElement = this; this.dispatchEvent(new Event('focus')); };
  P.contains = function contains(c) { for (let x = c; x; x = x.parentNode) if (x === this) return true; return false; };
  P.querySelectorAll = function all(sel) { const c = sel.replace(/^\./, ''); return this.findAll((e) => e.classList.contains(c)); };
  P.setSelectionRange = function range(a, b) { this.selectionStart = a; this.selectionEnd = b; };
  P.select ??= function select() { this.selectionStart = 0; this.selectionEnd = String(this.value ?? '').length; };
  const takesFocus = (e) => e.attributes.tabindex !== undefined || ['SELECT', 'INPUT', 'BUTTON'].includes(e.tagName);
  P.matches = function matches(sel) { return sel === '[tabindex]' ? this.attributes.tabindex !== undefined : false; };
  P.querySelector = function first(sel) { return sel.includes('[tabindex]') ? this.findAll(takesFocus)[0] || null : this.querySelectorAll(sel)[0] || null; };
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => wait(1);
const until = async (ok, ms = 3000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(5); return ok(); };
const toastTexts = () => toasts.childNodes.map((x) => x.textContent);
const clearToasts = () => { for (const x of [...toasts.childNodes]) x.remove(); };
const fire = (el, type, init = {}) => { const ev = new Event(type, { bubbles: true }); Object.assign(ev, init); el.dispatchEvent(ev); return ev; };

function makeG(more = {}) {
  const g = new Emitter();
  Object.assign(g, {
    ctx: { deviceId: 0 }, connected: true, objectData: {}, slotNames: {}, busy: [],
    setBusy(n, t, bg) { this.busy.push([n, t, !!bg]); },
    error: (e) => { throw e; },
    setObjectData() {},
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); },
    ...more,
  });
  return g;
}

// ------------------------------------------------------------ finding 17: the person's read first
test('a read the person asked for: the names read sends no further request while it waits or runs, then goes on', async () => {
  const { askedRead, readBankNames } = await import('../js/devices/generic/objects.js');
  const g = makeG();
  const order = [];
  const gates = [];
  const out = (label, value) => new Promise((r) => { order.push(label); gates.push(() => r(value)); });
  const obj = { key: 'program', label: 'Program', slots: { count: 3, banks: [[0, 'A']], fetchName: (_api, _b, i) => out(`name ${i}`, `N${i}`) } };
  const names = readBankNames(g, obj, 0, {});
  await tick();
  assert.deepEqual(order, ['name 0'], 'the first names request is out');
  // the person asks while that request waits for its reply (the client's queue sends the read after it)
  const read = askedRead(g, () => out('read', 'data'));
  await tick();
  assert.equal(g.askedReads, 1);
  gates[0](); // the names request is answered
  await settle(3);
  assert.deepEqual(order, ['name 0', 'read'], 'no second names request: the read is the next message');
  gates[1]();
  assert.equal(await read, 'data');
  assert.equal(g.askedReads, 0);
  await settle(2);
  assert.deepEqual(order, ['name 0', 'read', 'name 1'], 'the names read goes on');
  gates[2]();
  await settle(2);
  gates[3]();
  await names;
  assert.deepEqual([...g.slotNames.program.values()], ['N0', 'N1', 'N2']);
});

test('a read the person asked for: a bank dump waits to start; a failed read lets the names go on; Stop ends the wait', async () => {
  const { askedRead, readBankNames } = await import('../js/devices/generic/objects.js');
  const g = makeG();
  let started = 0;
  const obj = { key: 'program', label: 'Program', slots: { count: 2, banks: [[0, 'A']], scanBank: async (_api, _b, each) => { started++; each(0, 'A'); each(1, 'B'); } } };
  let fail = null;
  const read = askedRead(g, () => new Promise((_r, reject) => { fail = reject; }));
  const names = readBankNames(g, obj, 0, {});
  await settle(2);
  assert.equal(started, 0, 'the dump request waits for the read');
  fail(new Error('No reply'));
  await assert.rejects(read, /No reply/);
  await names;
  assert.equal(started, 1);
  assert.equal(g.askedReads, 0);
  // stopped while it waits: nothing is sent afterwards
  let stop = false;
  let done = null;
  const read2 = askedRead(g, () => new Promise((r) => { done = r; }));
  const names2 = readBankNames(g, obj, 0, { shouldStop: () => stop });
  await tick();
  stop = true;
  done('x');
  await read2;
  await names2;
  assert.equal(started, 1, 'no dump request after Stop');
});

test('busy line: the line of a read in the background does not replace or take away the line of what the person asked for', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const shown = [];
  const g = { host: { setBusy: (n, text) => shown.push(n ? text ?? true : null) }, job: null };
  const busy = (...a) => GenericContext.prototype.setBusy.call(g, ...a);
  busy(1, 'Reading Voice names 0/128', true);
  busy(1, 'Reading Voice'); // the person presses Get from device
  busy(1, 'Reading Voice names 1/128', true);
  assert.deepEqual(shown, ['Reading Voice names 0/128', 'Reading Voice', 'Reading Voice'], 'the person\'s read stays in front');
  busy(0, undefined, true); // the names read ends (no reply): the read still waits
  assert.equal(shown.at(-1), 'Reading Voice', 'the line does not go away early');
  assert.equal(g.opBusy, 'Reading Voice');
  busy(0);
  assert.equal(shown.at(-1), null);
  assert.equal(g.opBusy, null);
  // the other way round: the read is over while names are still read: their line shows again
  busy(1, 'Reading Voice names 5/128', true);
  busy(1, 'Reading A-3');
  busy(0);
  assert.equal(shown.at(-1), 'Reading Voice names 5/128');
  busy(0, undefined, true);
  assert.equal(shown.at(-1), null);
  // as before for everything that names no background: one line, cleared by 0; a dump keeps its line
  busy(1, 'Sending');
  busy(0);
  assert.deepEqual(shown.slice(-2), ['Sending', null]);
  g.job = { title: 'Complete dump' };
  busy(0);
  assert.equal(shown.at(-1), 'Complete dump');
});

/** An editor page with a slot list whose names are read in the background (fetchName). */
async function slotPage({ failRead = false, heard = false } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const st = { failRead, heard, reads: 0, names: [], inRead: [] };
  const g = new Emitter();
  const obj = {
    key: 'patch', label: 'Patch', size: 8, init: () => new Uint8Array(8),
    params: [{ key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127 }, { key: 'res', label: 'Resonance', group: 'Main', offset: 1, min: 0, max: 127 }],
    fetch: async () => {
      st.reads++; st.inRead.push(g.askedReads);
      if (st.heard) g.client.stats.received++; // the unit sent something, but not what was asked for
      if (st.failRead) throw new Error('No reply from the Test within 1500 ms');
      g.client.stats.received++;
      return new Uint8Array(8);
    },
    slots: {
      count: 3, banks: [[0, 'A']], label: 'Patches',
      fetchName: async (_api, _b, i) => { st.names.push(i); return `N${i}`; },
      fetch: async (_api, _b, i) => { st.inRead.push(g.askedReads); return Uint8Array.of(i + 1, 0, 0, 0, 0, 0, 0, 0); },
      store: () => [[0xf0, 0x7d, 0xf7]], recall: () => [[0xc0, 0]],
    },
  };
  const said = [];
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { patch: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(), setBusy() {}, connected: true, demo: false,
    pages: [{ key: 'intro', label: 'Connect' }, { key: 'patch', label: 'Patch' }], nav() {},
    transport: { input: { name: 'Hub 1' }, output: { name: 'Hub 1' }, on: () => () => {} },
    host: { error: (err, context) => said.push([context, err.message]) },
    error: GenericContext.prototype.error,
    client: { stats: { received: 0 }, on() {}, off() {}, sendNow() {}, send: async () => ({ sent: true }) },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', key); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, {}, obj);
  return { g, obj, st, said, root, view, banner: () => cls(root, 'obj-error')[0] || null };
}

test('editor page: no names read in the background while the page\'s read failed; it starts with the next good read', async () => {
  const p = await slotPage({ failRead: true });
  assert.ok(await until(() => !!p.banner()), 'the read made when the page opens failed');
  await settle(4);
  assert.equal(p.st.reads, 1);
  assert.deepEqual(p.st.names, [], 'no names request: "Try again" has nothing in front of it');
  assert.equal(p.g.namesJob ?? null, null);
  // "Try again" fails again: still nothing in the background
  byText(p.banner(), 'button', 'Try again').click();
  await settle(4);
  assert.equal(p.st.reads, 2);
  assert.deepEqual(p.st.names, []);
  // the unit answers: the banner goes and the names are read
  p.st.failRead = false;
  byText(p.banner(), 'button', 'Try again').click();
  assert.ok(await until(() => p.st.names.length === 3), `names asked: ${p.st.names}`);
  assert.equal(p.banner(), null);
  assert.deepEqual([...p.g.slotNames.patch.values()], ['N0', 'N1', 'N2']);
  // the reads of the page count as asked for by the person while they run
  assert.deepEqual(p.st.inRead, [1, 1, 1]);
  assert.equal(p.g.askedReads, 0);
  p.view.destroy();
});

test('editor page: a read that fails while the unit does send something (an echo, another message) holds the names read back too', async () => {
  const p = await slotPage({ failRead: true, heard: true });
  assert.ok(await until(() => !!p.banner()));
  await settle(4);
  assert.deepEqual(p.st.names, [], 'the simulated unit and a unit behind a thru port send something: still no names request');
  // the bank shown again (the list drawn again) starts nothing either
  p.g.emit('names-job', null);
  await settle(2);
  assert.deepEqual(p.st.names, []);
  p.st.failRead = false;
  byText(p.banner(), 'button', 'Try again').click();
  assert.ok(await until(() => p.st.names.length === 3), 'read with the next good read');
  p.view.destroy();
});

test('editor page: a page that reads nothing when it opens reads the names as before; Edit on a slot is a read the person asked for', async () => {
  const p = await slotPage();
  assert.ok(await until(() => p.st.names.length === 3));
  assert.equal(p.st.reads, 1);
  // Edit on the selected slot (Enter on the list): the names read would wait for it
  const row = cls(p.root, 'slots')[0]?.findAll((e) => e.tagName === 'TR')[1];
  assert.ok(row, 'a row of the slot list');
  row.click();
  await settle(2);
  const edit = p.root.findAll((e) => e.tagName === 'BUTTON' && /Edit/.test(e.textContent)).find((b) => !b.disabled);
  assert.ok(edit, 'the Edit button of the slot list');
  edit.click();
  await settle(4);
  assert.equal(p.st.inRead.at(-1), 1, 'the slot read ran as a read asked for');
  assert.equal(p.g.askedReads, 0);
  p.view.destroy();
});

// ------------------------------------------------------------ finding 20: a refusal is not data
const REFUSAL = Uint8Array.of(0xf0, 0x7d, 0x26, 0xf7);
const refusal = (raw) => (raw[1] === 0x7d && raw[2] === 0x26 ? 'message format error' : null);
/** A unit that answers request byte 1 with data, 2 with a refusal, 3 with data and then a refusal, 4 with nothing. */
function dumpDevice(def = { objects: [], refusal }) {
  const transport = new Emitter();
  const saved = [];
  const g = new Emitter();
  const answer = (b) => { const say = (...m) => setTimeout(() => { for (const x of m) transport.emit('sysex', x); }, 2); if (b[1] === 1) say(Uint8Array.of(0xf0, 0x41, 0xf7)); else if (b[1] === 2) say(REFUSAL); else if (b[1] === 3) say(Uint8Array.of(0xf0, 0x43, 0xf7), REFUSAL); };
  Object.assign(g, {
    entry: { id: 'test-synth', maker: 'Test', model: 'Test' }, def, ctx: {}, job: null, destroyed: false, transport,
    client: { s: { minGap: 0 }, send: async (b) => { answer(b); return { sent: true }; } },
    host: { device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async (e) => { saved.push(e); return saved.length; } } },
    setBusy() {}, error: (e) => { throw e; }, nav() {},
  });
  return { g, saved, transport };
}
const step = (label, n, more = {}) => ({ label, bytes: () => [0xf0, n, 0xf7], timeout: 60, quiet: 30, ...more });

test('dump step: a refusal is not recorded; with nothing else in, the step ends at once and carries the unit\'s words', async () => {
  const { requestAndRecord, runFullDump } = await import('../js/devices/generic/fulldump.js');
  const { g, transport } = dumpDevice();
  const io = { transport, client: g.client, ctx: {}, refusal };
  const t0 = Date.now();
  const got = await requestAndRecord(io, step('All data', 2, { timeout: 5000 }));
  assert.equal(got.length, 0);
  assert.equal(got.refused, 'message format error');
  assert.ok(Date.now() - t0 < 1000, 'no wait for the timeout: the unit answered');
  // data, then a refusal: the data is the step's; the refusal is not
  const both = await requestAndRecord(io, step('Bank', 3));
  assert.deepEqual(both.map((m) => m[1]), [0x43]);
  assert.equal(both.refused, 'message format error');
  // without the definition's hook everything is recorded as before; a step may bring its own test
  const plain = await requestAndRecord({ transport, client: g.client, ctx: {} }, step('All data', 2));
  assert.deepEqual(plain.map((m) => [...m]), [[...REFUSAL]]);
  assert.equal(plain.refused, undefined);
  const own = await requestAndRecord({ transport, client: g.client, ctx: {} }, step('All data', 2, { refusal: () => 'wrong mode' }));
  assert.equal(own.length, 0);
  assert.equal(own.refused, 'wrong mode');
  // the results of a whole run: refused, not "no reply"
  const run = await runFullDump(io, [step('Current program', 1), step('All data', 2), step('Card', 4)]);
  assert.deepEqual(run.results.map((r) => [r.label, r.count, r.refused ?? null]), [['Current program', 1, null], ['All data', 0, 'message format error'], ['Card', 0, null]]);
  assert.equal(run.messages.length, 1);
});

test('complete dump: a refused request is not saved and the message names it; nothing but refusals saves nothing', async () => {
  const { startCompleteDump } = await import('../js/devices/generic/dumpjob.js');
  clearToasts();
  const { g, saved } = dumpDevice();
  await startCompleteDump(g, [step('Current program', 1), step('All data', 2), step('Card', 4)]);
  assert.equal(saved.length, 1);
  assert.deepEqual([...saved[0].bytes], [0xf0, 0x41, 0xf7], 'only the data');
  assert.match(saved[0].notes, /Current program 1 msg; All data refused \(message format error\); Card no reply$/);
  const said = toastTexts().at(-1);
  assert.match(said, /saved in the Branch Library as one entry; no reply for 1 request; the Test refused the request "All data" \(message format error\)\./);
  clearToasts();
  const d2 = dumpDevice();
  await startCompleteDump(d2.g, [step('All data', 2), step('All programs', 2)]);
  assert.equal(d2.saved.length, 0);
  assert.equal(toastTexts().at(-1), 'Test: nothing to save: the Test refused 2 requests (message format error). Check the mode of the unit and its MIDI settings.');
  clearToasts();
  // no reply at all: the message of before
  const d3 = dumpDevice();
  await startCompleteDump(d3.g, [step('Card', 4)]);
  assert.match(toastTexts().at(-1), /the complete dump got no reply/);
  clearToasts();
});

test('a recorded request: a refusal ends it with nothing saved and says that the unit refused', async () => {
  const { startCapture } = await import('../js/devices/generic/dumpjob.js');
  clearToasts();
  const { g, saved } = dumpDevice();
  const job = startCapture(g, { requestBytes: [0xf0, 2, 0xf7], name: null, quiet: 4000 });
  await job.finished;
  assert.equal(saved.length, 0);
  assert.equal(toastTexts().at(-1), 'Test: nothing to save: the Test refused the request (message format error).');
  clearToasts();
  // data is saved as before
  const d2 = dumpDevice();
  const job2 = startCapture(d2.g, { requestBytes: [0xf0, 1, 0xf7], quiet: 20 });
  await job2.finished;
  assert.equal(d2.saved.length, 1);
  assert.deepEqual([...d2.saved[0].bytes], [0xf0, 0x41, 0xf7]);
  clearToasts();
});

test('Korg M1: its error replies are refusals; the Head Library import leaves a refusal out of an older dump', async () => {
  const def = (await import('../js/devices/defs/korg-m1.js')).default;
  const m1 = (fn, ...data) => Uint8Array.of(0xf0, 0x42, 0x30, 0x19, fn, ...data, 0xf7);
  assert.equal(def.refusal(m1(0x26)), 'message format error');
  assert.equal(def.refusal(m1(0x24)), 'data load error (wrong mode)');
  assert.equal(def.refusal(m1(0x22)), 'write error (memory protected?)');
  assert.equal(def.refusal(m1(0x23)), null, 'data load completed is no refusal');
  assert.equal(def.refusal(m1(0x40, ...new Array(164).fill(0))), null, 'a program dump is data');
  assert.equal(def.refusal(Uint8Array.of(0xf0, 0x41, 0x10, 0x26, 0xf7)), null, 'another maker\'s message');
  // an entry saved before: the program and the refusal that was taken for "all data"
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const program = Uint8Array.from(def.objects.find((o) => o.key === 'program').toSyx(def.objects.find((o) => o.key === 'program').init(), { deviceId: 0, channel: 0 }));
  const r = await importSysex([program, m1(0x26)], { file: 'old dump', device: 'korg-m1' });
  assert.deepEqual(r.patches.map((p) => p.kind), ['program'], 'the program only: no "Data" patch');
  assert.ok(r.report.some((x) => /1 message\(s\) in which the unit refuses a request left out/.test(x.note || '')), JSON.stringify(r.report));
});

// ------------------------------------------------------------ finding 28: what the person types is kept
test('knob and fader: typed() closes the box with nothing set and gives what was typed; retype() opens the new box with it', async () => {
  const { knob, fader } = await import('../js/core/ui/controls.js');
  for (const make of [knob, fader]) {
    const got = [];
    const a = make({ label: 'Cutoff', value: 10, min: 0, max: 127, onChange: (v) => got.push(v) });
    assert.equal(a.typed(), null, 'no box open');
    const value = cls(a, make === knob ? 'k-value' : 'f-value')[0];
    value.click();
    const box = value.findAll((e) => e.tagName === 'INPUT')[0];
    assert.ok(box, 'the box is open');
    box.value = '12'; box.setSelectionRange(2, 2);
    const state = a.typed();
    assert.deepEqual(state, { text: '12', start: 2, end: 2 });
    assert.equal(value.findAll((e) => e.tagName === 'INPUT').length, 0, 'the box is closed');
    // the browser tells the removed box that it lost the focus: nothing is set
    fire(box, 'blur');
    assert.deepEqual(got, [], 'half a value is not set');
    assert.equal(a.typed(), null);
    // the new control of the page drawn again takes it
    const b = make({ label: 'Cutoff', value: 64, min: 0, max: 127, onChange: (v) => got.push(v) });
    b.retype(state);
    const box2 = cls(b, make === knob ? 'k-value' : 'f-value')[0].findAll((e) => e.tagName === 'INPUT')[0];
    assert.equal(box2.value, '12');
    assert.deepEqual([box2.selectionStart, box2.selectionEnd], [2, 2]);
    assert.equal(document.activeElement, box2);
    box2.value = '127';
    fire(box2, 'keydown', { key: 'Enter' });
    assert.deepEqual(got, [127], 'the whole value is set once');
  }
});

test('number and note boxes: a box that is drawn again sets nothing; a value that arrives leaves the text typed so far', async () => {
  const { numberField, noteField } = await import('../js/core/ui/controls.js');
  const got = [];
  const a = numberField({ label: 'Start', value: 100, min: 0, max: 9999, onChange: (v) => got.push(v) });
  const inp = a.findAll((e) => e.tagName === 'INPUT')[0];
  assert.equal(a.typed(), null, 'not in use');
  inp.focus();
  assert.equal(a.typed(), null, 'the focus alone is nothing typed');
  inp.value = '25';
  a.setValue(300); // a value from the unit while the person types
  assert.equal(inp.value, '25', 'the typed text stays');
  const state = a.typed();
  assert.equal(state.text, '25');
  fire(inp, 'change'); // the removed box is told so by the browser
  assert.deepEqual(got, [], 'half a number is not set');
  const b = numberField({ label: 'Start', value: 300, min: 0, max: 9999, onChange: (v) => got.push(v) });
  const inp2 = b.findAll((e) => e.tagName === 'INPUT')[0];
  b.retype(state);
  assert.equal(inp2.value, '25');
  assert.equal(document.activeElement, inp2);
  assert.equal(inp2.selectionEnd ?? null, null, 'the text is not selected: the next key adds to it');
  assert.deepEqual([state.start, state.end], [null, null], 'a number box has no caret to keep');
  inp2.value = '2500';
  fire(inp2, 'change');
  assert.deepEqual(got, [2500]);
  // not in use: a value from outside is shown as before
  b.setValue(7);
  document.activeElement = null;
  b.setValue(8);
  assert.equal(inp2.value, 8);

  const notes = [];
  const n = noteField({ label: 'Key', value: 60, onChange: (v) => notes.push(v) });
  const ni = n.findAll((e) => e.tagName === 'INPUT')[0];
  ni.focus();
  ni.value = 'C#';
  const ns = n.typed();
  assert.equal(ns.text, 'C#');
  fire(ni, 'change');
  assert.deepEqual(notes, []);
  const n2 = noteField({ label: 'Key', value: 60, onChange: (v) => notes.push(v) });
  n2.retype(ns);
  const ni2 = n2.findAll((e) => e.tagName === 'INPUT')[0];
  ni2.value = 'C#4';
  fire(ni2, 'change');
  assert.equal(notes.length, 1);
});

test('name box: typed() gives the text and the caret and the old box sets nothing; retype() goes on in the new box', async () => {
  const { nameInput } = await import('../js/devices/generic/namefield.js');
  const set = [];
  const field = { length: 10 };
  const a = nameInput(field, 'Init', (t) => set.push(t));
  // (in a browser `type` of an <input> is the kind of box: a method stored there is lost, as Chrome showed)
  assert.notEqual(typeof a.type, 'function');
  assert.equal(typeof a.retype, 'function');
  assert.equal(a.typed(), null, 'not in use');
  a.focus();
  a.value = 'War'; a.setSelectionRange(3, 3);
  const state = a.typed();
  assert.deepEqual(state, { text: 'War', start: 3, end: 3 });
  fire(a, 'change');
  assert.deepEqual(set, [], 'half a name is not set');
  const b = nameInput(field, 'Init', (t) => set.push(t));
  b.retype(state);
  assert.equal(b.value, 'War');
  assert.equal(document.activeElement, b);
  b.value = 'Warm Bass';
  fire(b, 'change');
  assert.deepEqual(set, ['Warm Bass']);
});

/** An editor page whose patch has a name box, a dial, a number box and a list that changes the dial's range. */
async function typingPage() {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const sent = [];
  const obj = {
    key: 'patch', label: 'Patch', size: 16, init: () => Uint8Array.of(10, 20, 0, 0, 73, 110, 105, 116, 32, 32, 32, 32, 0, 0, 0, 0),
    params: [
      { key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127, send: (v) => [[0xb0, 74, v]] },
      { key: 'start', label: 'Start', group: 'Main', offset: 1, min: 0, max: 127, input: 'number', send: (v) => [[0xb0, 75, v]] },
      { key: 'mode', label: 'Mode', group: 'Main', offset: 2, options: [[0, 'Narrow'], [1, 'Wide']], send: (v) => [[0xb0, 76, v]] },
      { key: 'depth', label: 'Depth', group: 'Main', offset: 3, min: 0, max: 127, dynamic: (d) => ({ max: d[2] ? 127 : 63 }), send: (v) => [[0xb0, 77, v]] },
    ],
    nameField: {
      length: 8, get: (d) => String.fromCharCode(...d.slice(4, 12)).trimEnd(),
      set: (d, text) => { const o = Uint8Array.from(d); for (let i = 0; i < 8; i++) o[4 + i] = (text[i] || ' ').charCodeAt(0); return o; },
      send: (d) => [[0xf0, 0x7d, ...d.slice(4, 12), 0xf7]],
    },
  };
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { patch: obj.init() }, slotNames: {}, loadedKeys: new Set(['patch']), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: 'patch', label: 'Patch' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: (err) => { throw err; } }, error: GenericContext.prototype.error,
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const control = (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0];
  return { g, obj, sent, root, view, control, nameBox: () => cls(root, 'name-input')[0] };
}

test('editor page: a value that is typed when the page is drawn again goes on in the new box; nothing half-typed is sent', async () => {
  const p = await typingPage();
  const knob = p.control('Cutoff');
  cls(knob, 'k-value')[0].click();
  const box = knob.findAll((e) => e.tagName === 'INPUT')[0];
  assert.equal(document.activeElement, box);
  box.value = '1'; box.setSelectionRange(1, 1); // "1" of "100"
  // the read made when the page opened arrives now: the page is drawn again
  const arrived = p.obj.init(); arrived[1] = 99;
  p.g.setObjectData('patch', arrived);
  await settle(2);
  fire(box, 'blur'); // what the browser tells a removed box
  assert.deepEqual(p.sent, [], 'nothing was sent');
  assert.equal(p.g.objectData.patch[0], 10, 'the value is as it was read');
  const knob2 = p.control('Cutoff');
  assert.notEqual(knob2, knob, 'the page was drawn again');
  const box2 = knob2.findAll((e) => e.tagName === 'INPUT')[0];
  assert.ok(box2, 'the box is open on the new control');
  assert.equal(box2.value, '1');
  assert.deepEqual([box2.selectionStart, box2.selectionEnd], [1, 1]);
  assert.equal(document.activeElement, box2);
  box2.value = '100';
  fire(box2, 'keydown', { key: 'Enter' });
  assert.deepEqual(p.sent, [[0xb0, 74, 100]], 'the whole value, once');
  assert.equal(p.g.objectData.patch[0], 100);
  p.view.destroy();
});

test('editor page: a number box and the name box keep what is typed over a redraw; a control that only had the focus gets it back', async () => {
  const p = await typingPage();
  // the number box
  const num = p.control('Start').findAll((e) => e.tagName === 'INPUT')[0];
  num.focus();
  num.value = '5';
  p.g.setObjectData('patch', p.obj.init());
  await settle(2);
  fire(num, 'change');
  assert.deepEqual(p.sent, []);
  const num2 = p.control('Start').findAll((e) => e.tagName === 'INPUT')[0];
  assert.notEqual(num2, num);
  assert.equal(num2.value, '5');
  assert.equal(document.activeElement, num2);
  num2.value = '55';
  fire(num2, 'change');
  assert.deepEqual(p.sent, [[0xb0, 75, 55]]);
  p.sent.length = 0;
  // the name box in the page head: a value changed elsewhere draws the head again
  const name = p.nameBox();
  name.focus();
  name.value = 'War'; name.setSelectionRange(3, 3);
  const d = Uint8Array.from(p.g.objectData.patch); d[0] = 42;
  p.g.setObjectData('patch', d);
  await settle(2);
  fire(name, 'change');
  assert.deepEqual(p.sent, [], 'half a name is not sent');
  const name2 = p.nameBox();
  assert.notEqual(name2, name);
  assert.equal(name2.value, 'War');
  assert.deepEqual([name2.selectionStart, name2.selectionEnd], [3, 3]);
  assert.equal(document.activeElement, name2);
  name2.value = 'Warm';
  fire(name2, 'change');
  assert.equal(p.sent.length, 1, 'the name is sent once, whole');
  assert.equal(String.fromCharCode(...p.g.objectData.patch.slice(4, 12)).trimEnd(), 'Warm');
  // a dial that only has the focus (the keyboard): the new dial has it after the redraw
  const knob = p.control('Cutoff');
  knob.focus();
  p.g.setObjectData('patch', p.obj.init());
  await settle(2);
  assert.equal(document.activeElement, p.control('Cutoff'));
  assert.notEqual(p.control('Cutoff'), knob);
  p.view.destroy();
});

test('editor page: a control that another value builds again in place keeps what is typed in it', async () => {
  const p = await typingPage();
  const depth = p.control('Depth');
  cls(depth, 'k-value')[0].click();
  const box = depth.findAll((e) => e.tagName === 'INPUT')[0];
  box.value = '9';
  // the list changes the range of Depth: that dial is built again in place
  const list = p.control('Mode').findAll((e) => e.tagName === 'SELECT')[0];
  list.value = '1';
  fire(list, 'change');
  await settle(2);
  fire(box, 'blur');
  assert.deepEqual(p.sent, [[0xb0, 76, 1]], 'only the list\'s own change was sent');
  const depth2 = p.control('Depth');
  assert.notEqual(depth2, depth);
  const box2 = depth2.findAll((e) => e.tagName === 'INPUT')[0];
  assert.ok(box2);
  assert.equal(box2.value, '9');
  box2.value = '90';
  fire(box2, 'keydown', { key: 'Enter' });
  assert.deepEqual(p.sent.at(-1), [0xb0, 77, 90]);
  p.view.destroy();
});

// ------------------------------------------------------------ two controls that read as one stay on one line
test('control grid: a control that says keepNext shares one cell of the grid with the next one; a rebuild in place keeps the pair', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const DEST = [[0, 'Off'], [1, 'Pitch'], [2, 'Cutoff frequency']];
  const obj = {
    key: 'tone', label: 'Tone', size: 8, init: () => new Uint8Array(8),
    params: [
      { key: 'sw', label: 'Hold', group: 'Controllers', offset: 0, options: [[0, 'Off'], [1, 'On']] },
      { key: 'd1', label: 'Ctrl 1 dest 1', group: 'Controllers', offset: 1, options: DEST, keepNext: true },
      { key: 'a1', label: 'Ctrl 1 depth 1', group: 'Controllers', offset: 2, min: 0, max: 127 },
      { key: 'd2', label: 'Ctrl 1 dest 2', group: 'Controllers', offset: 3, options: DEST, keepNext: true, dynamic: (d) => ({ options: d[0] ? DEST : DEST.slice(0, 2) }) },
      { key: 'a2', label: 'Ctrl 1 depth 2', group: 'Controllers', offset: 4, min: 0, max: 127 },
      { key: 'd3', label: 'Ctrl 1 dest 3', group: 'Controllers', offset: 6, options: DEST, keepNext: true }, // (its depth is not shown: no pair, and not with the control after that)
      { key: 'a3', label: 'Ctrl 1 depth 3', group: 'Controllers', offset: 7, min: 0, max: 127, hidden: true },
      { key: 'last', label: 'Last', group: 'Controllers', offset: 5, options: DEST, keepNext: true }, // (nothing after it: no pair)
    ],
  };
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { tone: obj.init() }, slotNames: {}, loadedKeys: new Set(['tone']), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: 'tone', label: 'Tone' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: (err) => { throw err; } }, error: GenericContext.prototype.error,
    client: { on() {}, off() {}, sendNow() {}, send: async () => ({ sent: true }) },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const grid = cls(root, 'pgrid')[0];
  const span = (el) => Number(el.className.split(/\s+/).find((c) => /^w\d+$/.test(c)).slice(1));
  const pairs = cls(grid, 'pair');
  assert.equal(pairs.length, 2);
  assert.deepEqual(grid.childNodes.map((x) => (x.classList.contains('pair') ? 'pair' : 'one')), ['one', 'pair', 'pair', 'one', 'one'], 'the switch, two pairs, a destination without its depth, the last control alone');
  for (const p of pairs) {
    assert.equal(p.childNodes.length, 2);
    assert.match(p.childNodes[0].textContent, /dest/);
    assert.match(p.childNodes[1].textContent, /depth/);
    assert.equal(span(p), span(p.childNodes[0]) + span(p.childNodes[1]), 'as wide as its two controls');
  }
  // the switch changes the second list's choices: that control is built again in its pair
  const before = pairs[1].childNodes[0];
  const sw = grid.childNodes[0].findAll((e) => e.tagName === 'BUTTON')[0];
  sw.click();
  await settle(2);
  const pair = cls(grid, 'pair')[1];
  assert.notEqual(pair.childNodes[0], before, 'built again');
  assert.equal(pair.childNodes.length, 2);
  assert.equal(span(pair), span(pair.childNodes[0]) + span(pair.childNodes[1]));
  view.destroy();
});

test('control grid: a control that says lineStart starts a line of its card; the JV controllers start one each', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const DEST = [[0, 'Off'], [1, 'Pitch']];
  const set = (c, at) => [1, 2].flatMap((n) => [
    { key: `d${c}${n}`, label: `Ctrl ${c} dest ${n}`, group: 'Controllers', offset: at + 2 * (n - 1), options: DEST, keepNext: true, lineStart: n === 1 },
    { key: `a${c}${n}`, label: `Ctrl ${c} depth ${n}`, group: 'Controllers', offset: at + 2 * (n - 1) + 1, min: 0, max: 127 },
  ]);
  const obj = { key: 'tone', label: 'Tone', size: 12, init: () => new Uint8Array(12), params: [...set(1, 0), ...set(2, 4), { key: 'solo', label: 'Solo', group: 'Controllers', offset: 8, min: 0, max: 127, lineStart: true }] };
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { tone: obj.init() }, slotNames: {}, loadedKeys: new Set(['tone']), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: 'tone', label: 'Tone' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: (err) => { throw err; } }, error: GenericContext.prototype.error,
    client: { on() {}, off() {}, sendNow() {}, send: async () => ({ sent: true }) },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const grid = cls(root, 'pgrid')[0];
  const kind = (x) => (x.classList.contains('pair') ? 'pair' : x.classList.contains('pbreak') ? 'break' : 'one');
  assert.deepEqual(grid.childNodes.map(kind), ['pair', 'pair', 'break', 'pair', 'pair', 'break', 'one'], 'no empty line before the first control of the card');
  assert.match(grid.childNodes[3].textContent, /Ctrl 2 dest 1/);
  view.destroy();
  // the JV-2080's tone: each of its three controllers starts a line (four destinations with their depths)
  const { loadDef } = await import('../js/devices/registry.js');
  const jv = await loadDef('roland-jv2080');
  const starts = jv.objects.flatMap((o) => o.params || []).filter((p) => p.lineStart).map((p) => p.label);
  assert.ok(starts.length >= 3 && starts.every((l) => /Ctrl [123] dest 1$/.test(l)), starts.slice(0, 6).join(', '));
  assert.ok(jv.objects.flatMap((o) => o.params || []).filter((p) => /Ctrl [123] dest [234]$/.test(p.label)).every((p) => p.keepNext && !p.lineStart));
});

test('busy line: progress that an object reports itself while the device connects goes away when the read ends', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const shown = [];
  const obj = { key: 'perf', label: 'performance', autoLoad: true, init: () => new Uint8Array(1), fetch: async (api) => { for (let i = 1; i <= 3; i++) api.g.setBusy(1, `Reading the performance ${i}/3`); return new Uint8Array(1); } };
  const g = Object.assign(Object.create(GenericContext.prototype), {
    def: { objects: [obj] }, host: { setBusy: (n, text) => shown.push(n ? text ?? true : null), error: (e) => { throw e; } }, job: null, askedReads: 0,
    loadedKeys: new Set(), loading: new Set(), can: () => true, cannot: null, stoppedSince: () => false, setObjectData() {}, reportNameChanges() {}, emit() {},
  });
  Object.defineProperty(g, 'connected', { value: true });
  Object.defineProperty(g, 'ctx', { value: {} });
  await g.loadStandard();
  assert.ok(shown.includes('Reading the performance 3/3'), 'the progress shows');
  assert.equal(shown.at(-1), null, 'and goes away');
  assert.equal(g.opBusy, null);
});

test('the line of a page\'s own read goes when the read ends during the reads made at connect', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  let shown = null;
  const g = Object.assign(Object.create(GenericContext.prototype), { host: { setBusy: (n, text) => { shown = n ? text : null; } } });
  g.setBusy(1, 'Reading Program memory'); // the page opened by its address reads first
  g.setBusy(1, 'Reading Global', true); g.standardRead = true; // loadStandard starts
  g.setBusy(0); // the page's read ends
  g.standardRead = false; g.setBusy(0, undefined, true);
  assert.equal(shown, null);
  // while the person's read is open, the end of a background read keeps its line
  g.askedReads = 1; g.setBusy(1, 'Reading Program'); g.standardRead = true;
  g.setBusy(0, undefined, true);
  assert.equal(shown, 'Reading Program');
});
