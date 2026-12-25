// Polish, stage 2 (intdocs/polish/PROGRESS.md): the slot list with one action row (U4), Audition in the Head Library
// (U5), the front page without the "Full editor" pill (D4), knob labels above the dial (D1), off / on pairs as lamp
// switches (D2), and the importer's definitions loaded together.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installFakeDom, settle, answer, openDialog, change } from './helpers/fakedom.js';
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
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const key = (el, k, more = {}) => { const ev = new Event('keydown', { bubbles: true }); Object.assign(ev, { key: k }, more); el.dispatchEvent(ev); return ev; };
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------ U4: the slot list (views/editor.js)
const NAMES = ['Piano 1', 'Piano 2', 'E.Piano', 'Strings', 'Brass', 'Organ'];
/** An object with a slot list: 30 slots in banks A (read / write) and B; what its hooks are asked is kept in `log`. */
function slotObject(extra = {}) {
  const log = [];
  const obj = {
    key: 'patch', label: 'Patch', size: 8, init: () => new Uint8Array(8),
    params: [{ key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127 }],
    name: (d) => `P${d[1]}`,
    slots: {
      label: 'Patches', banks: [[0, 'A'], [1, 'B']], count: 30,
      slotLabel: (bank, i) => `${'AB'[bank]}${String(i + 1).padStart(2, '0')}`,
      recall: (bank, i) => { log.push(['recall', bank, i]); return [[0xc0, i]]; },
      fetch: async (api, bank, i) => { log.push(['fetch', bank, i]); return Uint8Array.of(0, i, 0, 0, 0, 0, 0, 0); },
      store: (bank, i) => { log.push(['store', bank, i]); return [[0xf0, 0x7d, bank, i, 0xf7]]; },
      ...extra,
    },
  };
  return { obj, log };
}
function makeG(obj, more = {}) {
  const g = new Emitter();
  const sent = [];
  Object.assign(g, {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { [obj.key]: obj.init() },
    slotNames: { [obj.key]: new Map(NAMES.map((n, i) => [`0:${i}`, n])) }, sent,
    loadedKeys: new Set([obj.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
    setSlotName(k, bank, slot, name) { (this.slotNames[k] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', k); },
    ...more,
  });
  return g;
}
async function slotPage(extra, more) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { obj, log } = slotObject(extra);
  const g = makeG(obj, more);
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const card = cls(root, 'slots')[0];
  const list = card.findAll((e) => e.tagName === 'TABLE')[0];
  const rows = () => card.findAll((e) => e.tagName === 'TR');
  const acts = () => cls(card, 'slot-acts')[0].findAll((e) => e.tagName === 'BUTTON' && !e.hidden);
  const act = (word) => acts().find((b) => b.textContent.startsWith(word));
  return { obj, log, g, root, view, card, list, rows, acts, act, filter: cls(card, 'slot-filter')[0], auto: cls(card, 'slot-auto')[0] };
}

test('slot list: one action row, no buttons in the rows, nothing selected at first', async () => {
  const p = await slotPage();
  assert.equal(p.rows().length, 30);
  assert.equal(p.card.findAll((e) => e.tagName === 'BUTTON' && !e.hidden).length, 5, 'Read names, Play on select, Play, Edit, Store');
  assert.deepEqual(p.acts().map((b) => [b.textContent, b.disabled, b.getAttribute('title')]), [
    ['Play', true, 'First select a slot in the list'], ['Edit', true, 'First select a slot in the list'], ['Store', true, 'First select a slot in the list']]);
  assert.equal(p.rows().flatMap((r) => r.findAll((e) => e.tagName === 'BUTTON')).length, 0, 'rows have no buttons until one is selected or pointed at');
  // the list is one tab stop; a row is a grid row that says whether it is selected
  assert.equal(p.list.getAttribute('role'), 'grid');
  assert.equal(p.list.getAttribute('tabindex'), '0');
  assert.equal(p.list.getAttribute('aria-label'), 'Patches');
  assert.equal(p.list.getAttribute('aria-activedescendant'), null);
  assert.ok(p.rows().every((r) => r.getAttribute('role') === 'row' && r.getAttribute('aria-selected') === 'false'));
  // Play on select is off at first
  assert.equal(p.auto.getAttribute('aria-pressed'), 'false');
  assert.ok(!p.auto.classList.contains('on'));
  assert.match(cls(p.card, 'slot-keys')[0].textContent, /Move.*Enter Edit.*Space Play/);
  p.view.destroy();
});

test('slot list: a click selects; the action row and the row icons name the slot and act on it', async () => {
  const p = await slotPage();
  p.rows()[2].click();
  const row = p.rows()[2];
  assert.ok(row.classList.contains('sel'));
  assert.equal(row.getAttribute('aria-selected'), 'true');
  assert.equal(p.list.getAttribute('aria-activedescendant'), row.getAttribute('id'));
  assert.deepEqual(p.acts().map((b) => [b.textContent, b.disabled]), [['Play A03', false], ['Edit A03', false], ['Store in A03...', false]]);
  assert.equal(p.act('Edit').getAttribute('title'), 'Read this slot into the editor');
  // the row's icons: a tooltip and a name each, not tab stops (the action row is the keyboard's way)
  const icons = row.findAll((e) => e.tagName === 'BUTTON');
  assert.deepEqual(icons.map((b) => [b.getAttribute('title'), b.getAttribute('aria-label'), b.getAttribute('tabindex')]), [
    ['Play A03 E.Piano', 'Play A03 E.Piano', '-1'], ['Edit A03 E.Piano', 'Edit A03 E.Piano', '-1'], ['Store in A03', 'Store in A03', '-1']]);
  assert.equal(p.log.length, 0, 'selecting sends and reads nothing');
  assert.equal(p.g.sent.length, 0);
  // Play
  p.act('Play').click();
  assert.deepEqual(p.log, [['recall', 0, 2]]);
  assert.deepEqual(p.g.sent, [[0xc0, 2]]);
  // Edit: the slot into the editor, and the row says so
  p.act('Edit').click();
  await settle(3);
  assert.deepEqual(p.log.at(-1), ['fetch', 0, 2]);
  assert.equal(p.g.objectData.patch[1], 2);
  assert.match(p.rows()[2].textContent, /^A03P2In the editor$/, 'the name the data holds, and the mark');
  assert.equal(cls(p.card, 'slot-mark').length, 1);
  assert.ok(p.rows()[2].classList.contains('sel'), 'still selected');
  // another row under the pointer gets its icons; its Edit icon selects and loads it
  const other = p.rows()[4];
  other.dispatchEvent(new Event('mouseenter'));
  const ic = other.findAll((e) => e.tagName === 'BUTTON');
  assert.equal(ic.length, 3);
  ic[1].click();
  await settle(3);
  assert.deepEqual(p.log.at(-1), ['fetch', 0, 4]);
  assert.ok(p.rows()[4].classList.contains('sel') && !p.rows()[2].classList.contains('sel'));
  assert.match(p.rows()[4].textContent, /In the editor$/);
  assert.equal(cls(p.card, 'slot-mark').length, 1, 'one slot is in the editor');
  // new editor contents from elsewhere (a file, the unit's edit buffer): no slot is marked
  p.g.setObjectData('patch', new Uint8Array(8));
  await settle(1);
  assert.equal(cls(p.card, 'slot-mark').length, 0);
  p.view.destroy();
});

test('slot list: Store asks as before; without a selection it offers the slot the editor was read from', async () => {
  const p = await slotPage();
  p.rows()[1].click();
  p.act('Store').click();
  await settle(2);
  assert.match(openDialog().textContent, /Store the editor contents into A02\? This replaces what is there\./);
  await answer('Cancel');
  assert.ok(!p.log.some((x) => x[0] === 'store'), 'Cancel: nothing stored');
  p.act('Store').click();
  await answer('Store');
  assert.deepEqual(p.log.at(-1), ['store', 0, 1]);
  assert.deepEqual(p.g.sent.at(-1), [0xf0, 0x7d, 0, 1, 0xf7]);
  assert.match(p.rows()[1].textContent, /In the editor$/, 'the editor contents are that slot now');
  // another bank and back: nothing is selected, and Store names the slot in the editor
  const bank = p.card.findAll((e) => e.tagName === 'SELECT')[0];
  change(bank, '1');
  await settle(1);
  assert.equal(p.rows()[0].textContent, 'B01');
  assert.deepEqual(p.acts().map((b) => [b.textContent, b.disabled]), [['Play', true], ['Edit', true], ['Store', true]]);
  change(bank, '0');
  await settle(1);
  assert.deepEqual(p.acts().map((b) => [b.textContent, b.disabled]), [['Play', true], ['Edit', true], ['Store in A02...', false]]);
  assert.equal(p.act('Store').getAttribute('title'), 'Store the editor contents into the slot they came from (Ctrl+S)');
  p.act('Store').click();
  await settle(2);
  assert.match(openDialog().textContent, /into A02\?/);
  await answer('Cancel');
  p.view.destroy();
});

test('slot list: arrow keys move, Enter edits, Space plays; double click edits', async () => {
  const p = await slotPage();
  assert.ok(!key(p.list, ' ').defaultPrevented, 'nothing selected: Space is not taken');
  assert.ok(key(p.list, 'ArrowDown').defaultPrevented);
  assert.ok(p.rows()[0].classList.contains('sel'));
  key(p.list, 'ArrowDown');
  key(p.list, 'ArrowDown');
  assert.ok(p.rows()[2].classList.contains('sel'));
  key(p.list, 'ArrowUp');
  assert.ok(p.rows()[1].classList.contains('sel'));
  key(p.list, 'End');
  assert.ok(p.rows()[29].classList.contains('sel'));
  key(p.list, 'PageUp');
  assert.ok(p.rows()[19].classList.contains('sel'));
  key(p.list, 'Home');
  assert.ok(p.rows()[0].classList.contains('sel'));
  assert.equal(p.log.length, 0, 'moving reads and sends nothing');
  key(p.list, ' ');
  assert.deepEqual(p.log, [['recall', 0, 0]]);
  key(p.list, 'ArrowDown');
  key(p.list, 'Enter');
  await settle(3);
  assert.deepEqual(p.log.at(-1), ['fetch', 0, 1]);
  // keys with Ctrl / Alt are the browser's; keys from a button inside the list are the button's
  assert.ok(!key(p.list, 'ArrowDown', { ctrlKey: true }).defaultPrevented);
  assert.ok(p.rows()[1].classList.contains('sel'));
  p.rows()[7].dispatchEvent(new Event('dblclick'));
  await settle(3);
  assert.deepEqual(p.log.at(-1), ['fetch', 0, 7]);
  assert.ok(p.rows()[7].classList.contains('sel'));
  p.view.destroy();
});

test('slot list: the filter takes words of the number or the name; the list element, the filter and the selection stay over a names update', async () => {
  const p = await slotPage();
  assert.ok(!p.filter.hidden);
  const type = (text) => { p.filter.value = text; p.filter.dispatchEvent(new Event('input')); };
  type('pia');
  assert.deepEqual(p.rows().map((r) => r.textContent), ['A01Piano 1', 'A02Piano 2', 'A03E.Piano']);
  assert.equal(cls(p.card, 'slot-say')[0].textContent, '3 of 30 shown');
  type('piano 2');
  assert.deepEqual(p.rows().map((r) => r.textContent), ['A02Piano 2']);
  type('a1');
  assert.equal(p.rows().length, 10, 'A10 - A19');
  type('zzz');
  assert.equal(p.rows().length, 0);
  assert.equal(cls(p.card, 'slot-say')[0].textContent, 'No slot has these words.');
  type('pia');
  // Down (or Enter) in the box: into the list, on the first slot shown
  assert.ok(key(p.filter, 'ArrowDown').defaultPrevented);
  assert.ok(p.rows()[0].classList.contains('sel'));
  key(p.list, 'ArrowDown');
  key(p.list, 'ArrowDown');
  key(p.list, 'ArrowDown');
  assert.equal(p.act('Edit').textContent, 'Edit A03', 'the last slot shown');
  // names arrive: the same list element (scroll position and focus stay), the filter and the selection
  p.g.setSlotName('patch', 0, 9, 'Pianet');
  await settle(1);
  assert.equal(p.card.findAll((e) => e.tagName === 'TABLE')[0], p.list);
  assert.equal(cls(p.card, 'slot-filter')[0], p.filter);
  assert.deepEqual(p.rows().map((r) => r.textContent), ['A01Piano 1', 'A02Piano 2', 'A03E.Piano', 'A10Pianet']);
  assert.ok(p.rows()[2].classList.contains('sel'));
  // Escape empties the box
  key(p.filter, 'Escape');
  assert.equal(p.filter.value, '');
  assert.equal(p.rows().length, 30);
  assert.ok(cls(p.card, 'slot-say')[0].hidden);
  p.view.destroy();
  // a short list has no filter box
  const q = await slotPage({ count: 8 });
  assert.ok(q.filter.hidden);
  q.view.destroy();
});

test('slot list: Play on select plays only the slot the person stops on, and only when switched on', async () => {
  const p = await slotPage();
  p.rows()[3].click();
  await wait(260);
  assert.equal(p.log.length, 0, 'off: selecting plays nothing');
  p.auto.click();
  assert.equal(p.auto.getAttribute('aria-pressed'), 'true');
  assert.ok(p.auto.classList.contains('on'));
  assert.equal(p.log.length, 0, 'switching on plays nothing');
  key(p.list, 'ArrowDown');
  key(p.list, 'ArrowDown');
  p.rows()[9].click();
  await wait(260);
  assert.deepEqual(p.log, [['recall', 0, 9]], 'one play: the last slot');
  // Enter (Edit) while a play waits: the slot is read, not also played
  key(p.list, 'ArrowDown');
  key(p.list, 'Enter');
  await wait(260);
  assert.deepEqual(p.log.slice(1), [['fetch', 0, 10]]);
  // the switch is kept for this visit of the device only (not stored)
  assert.equal(p.g.viewState.patch.playOnSelect, true);
  p.view.destroy();
  assert.ok(![...kept.values()].some((v) => v.includes('playOnSelect')), 'not in the stored settings');
});

test('slot list: what the bank or the connection cannot do is hidden or disabled with the reason', async () => {
  // bank B is read only, bank A cannot be read
  const p = await slotPage({ readable: (bank) => bank === 1, writable: (bank) => bank === 0 });
  p.rows()[0].click();
  assert.deepEqual(p.acts().map((b) => b.textContent), ['Play A01', 'Store in A01...']);
  assert.deepEqual(p.rows()[0].findAll((e) => e.tagName === 'BUTTON').map((b) => b.getAttribute('aria-label')), ['Play A01 Piano 1', 'Store in A01']);
  assert.match(cls(p.card, 'slot-keys')[0].textContent, /Enter Play/);
  key(p.list, 'Enter'); // no Edit in this bank: Enter plays
  assert.deepEqual(p.log, [['recall', 0, 0]]);
  change(p.card.findAll((e) => e.tagName === 'SELECT')[0], '1');
  await settle(1);
  p.rows()[0].click();
  assert.deepEqual(p.acts().map((b) => b.textContent), ['Play B01', 'Edit B01']);
  p.view.destroy();
  // a connection that cannot carry SysEx: Edit and Store are disabled and say why; Play (a program change) works
  const why = 'Not available over DIN: this needs USB.';
  const q = await slotPage({ recallNeeds: null, needs: 'sysex' }, { can: (n) => !n, cannot: (n) => (n ? why : null) });
  q.rows()[5].click();
  assert.deepEqual(q.acts().map((b) => [b.textContent, b.disabled, b.getAttribute('title')]), [
    ['Play A06', false, 'Select this slot on the unit'], ['Edit A06', true, why], ['Store in A06...', true, why]]);
  assert.deepEqual(q.rows()[5].findAll((e) => e.tagName === 'BUTTON').map((b) => [b.disabled, b.getAttribute('title')]), [[false, 'Play A06 Organ'], [true, why], [true, why]]);
  key(q.list, 'Enter');
  q.rows()[5].dispatchEvent(new Event('dblclick'));
  await settle(2);
  assert.ok(!q.log.some((x) => x[0] === 'fetch'), 'Enter and double click do not read what the connection cannot carry');
  q.view.destroy();
  // no Play at all: no Play on select switch
  const r = await slotPage({ recall: undefined });
  assert.ok(r.auto.hidden);
  assert.deepEqual(r.acts().map((b) => b.textContent), ['Edit', 'Store']);
  r.view.destroy();
});

test('slot list: the styles keep it in view and show the row icons on the selected and the pointed row', () => {
  const css = read('css/app.css');
  assert.match(css, /\.slots-col \{[^}]*align-self: stretch/);
  assert.match(css, /\.slots \{[^}]*position: sticky[^}]*max-height:[^}]*--view-h[^}]*--obj-top-h/s);
  assert.match(css, /\.slots > \.slot-table \{[^}]*flex: 1 1 auto[^}]*min-height: 120px/);
  assert.match(css, /\.slot-ic \.icon-btn \{[^}]*visibility: hidden/);
  assert.match(css, /\.slots tr:hover \.slot-ic \.icon-btn, \.slots tr\.sel \.slot-ic \.icon-btn \{ visibility: visible; \}/);
  assert.match(css, /@media \(max-width: 1100px\)[^\n]*\.slots \{[^}]*position: static[^}]*max-height: none/);
});

// ------------------------------------------------------------ U5: Audition in the Head Library (shell/mainlibrary.js, generic/sendto.js)
/** A Head Library with a JP-8000 patch, a JP-8080 patch (translated for the JP-8000) and saved JP-8080 SysEx; the JP-8000 open. */
async function auditionSetup({ connected = true, device = true } = {}) {
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const { patchFromObject, dataPatch } = await import('../js/devices/patches.js');
  const { getDevice } = await import('../js/devices/registry.js');
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const e80 = getDevice('roland-jp8080'), e00 = getDevice('roland-jp8000');
  const named = (obj, name) => { const d = obj.init(); for (let i = 0; i < 16; i++) d[i] = name.padEnd(16).charCodeAt(i); return d; };
  const o80 = jp80.objects.find((o) => o.key === 'patch'), o00 = jp00.objects.find((o) => o.key === 'patch');
  const sub = await lib.createSub('Test sounds');
  await lib.addPatches(sub, [
    patchFromObject(e00, jp00, o00, named(o00, 'PD Thousand')), patchFromObject(e00, jp00, o00, named(o00, 'LD Second')),
    patchFromObject(e80, jp80, o80, named(o80, 'BA Eighty')),
    dataPatch(e80, 'Motion A', [Uint8Array.from([0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, 0x09, 0, 0, 0, 0x77, 0xf7])]),
  ]);
  const sent = [];
  const g = new Emitter();
  Object.assign(g, {
    def: jp00, entry: e00, ctx: { deviceId: 0x10, channel: 0 }, objectData: {}, loadedKeys: new Set(), slotNames: {}, connected, sent, fail: null,
    host: { settings: { value: { midi: { bytesPerSecond: 3125 } } } },
    client: { send: async (b) => { if (g.fail) throw new Error(g.fail); sent.push([...b]); } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
    setBusy() {}, setSlotName() {}, error: (e) => { throw e; },
  });
  const writes = [];
  const update = lib.updatePatch.bind(lib);
  lib.updatePatch = (...a) => { writes.push(a); return update(...a); };
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {}, device: device ? { instance: { context: g } } : null });
  await settle();
  const browse = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Patches'))[0];
  const row = (name) => browse().findAll((e) => e.tagName === 'TR' && e.textContent.includes(name))[0];
  const sw = () => cls(root, 'ml-audition-btn')[0];
  const line = () => cls(root, 'ml-audition')[0];
  const list = () => cls(root, 'ml-rows')[0];
  const name = () => String.fromCharCode(...(g.objectData.patch || []).subarray(0, 16)).trim();
  return { lib, sub, g, sent, root, view, errors, writes, browse, row, sw, line, list, name, o00, jp00 };
}

test('Audition: the switch is in the list head when a device is open; off at first, and off means a click sends nothing', async () => {
  const none = await auditionSetup({ device: false });
  assert.equal(none.sw(), undefined, 'no device open: no switch');
  none.view.destroy();
  const off = await auditionSetup({ connected: false });
  assert.ok(off.sw().disabled);
  assert.equal(off.sw().getAttribute('title'), 'First select the MIDI output on the Connect page');
  off.view.destroy();
  const p = await auditionSetup();
  assert.equal(p.sw().textContent, 'Audition');
  assert.equal(p.sw().getAttribute('aria-pressed'), 'false');
  assert.ok(!p.sw().disabled && !p.sw().classList.contains('on'));
  assert.match(p.sw().getAttribute('title'), /edit buffer at once.*converted first.*Nothing is stored/);
  p.row('PD Thousand').click();
  await wait(330);
  assert.equal(p.sent.length, 0, 'off: nothing sent');
  assert.ok(!cls(p.root, 'ml-detail')[0].hidden, 'the patch opens as before');
  assert.ok(p.line().hidden);
  p.view.destroy();
});

test('Audition: a selected patch goes to the edit buffer at once, a patch of another model converted; no dialog, nothing stored', async () => {
  const p = await auditionSetup();
  const toastsBefore = toasts.childNodes.length;
  p.sw().click();
  assert.equal(p.sw().getAttribute('aria-pressed'), 'true');
  assert.equal(p.sent.length, 0, 'switching on sends nothing');
  // the device's own patch
  p.row('PD Thousand').click();
  await wait(330);
  const whole = p.o00.sendAll.build(p.g.objectData.patch, p.g.ctx).length;
  assert.equal(p.sent.length, whole, 'the edit buffer send, and nothing else (no store)');
  assert.equal(p.name(), 'PD Thousand', 'the editor holds what the unit plays');
  assert.equal(openDialog(), null, 'no dialog');
  assert.equal(p.line().textContent, 'Sent to the JP-8000: "PD Thousand".');
  assert.equal(p.line().findAll((e) => e.tagName === 'DETAILS').length, 0);
  // a patch of another model: converted with the translator's own choices, with a short line and the details behind "More"
  p.sent.length = 0;
  p.row('BA Eighty').click();
  await wait(330);
  assert.equal(p.sent.length, whole);
  assert.equal(p.name(), 'BA Eighty');
  assert.equal(openDialog(), null, 'no dialog');
  const more = p.line().findAll((e) => e.tagName === 'DETAILS')[0];
  assert.match(more.findAll((e) => e.tagName === 'SUMMARY')[0].textContent, /^Sent to the JP-8000: "BA Eighty", converted from the JP-8080\./);
  assert.match(more.textContent, /Left out|Approximated|Every setting has a place on this model/);
  assert.equal(p.writes.length, 0, 'the library is not written');
  assert.equal(toasts.childNodes.length, toastsBefore, 'no toast per audition');
  assert.deepEqual(p.errors, []);
  p.view.destroy();
});

test('Audition: only the last selection is sent when the person moves fast; the keys move, open and send', async () => {
  const p = await auditionSetup();
  p.sw().click();
  p.row('PD Thousand').click();
  p.row('BA Eighty').click();
  p.row('LD Second').click();
  await wait(360);
  const whole = p.o00.sendAll.build(p.g.objectData.patch, p.g.ctx).length;
  assert.equal(p.sent.length, whole, 'one send');
  assert.equal(p.name(), 'LD Second');
  // the list is one tab stop; Down moves the selection and auditions it
  assert.equal(p.list().getAttribute('tabindex'), '0');
  assert.equal(p.list().getAttribute('role'), 'grid');
  const names = p.browse().findAll((e) => e.tagName === 'TR' && e.getAttribute('aria-selected') !== null).map((r) => r.findAll((e) => e.tagName === 'TD')[1].textContent.trim());
  const at = names.indexOf('LD Second');
  p.sent.length = 0;
  key(p.list(), at + 1 < names.length ? 'ArrowDown' : 'ArrowUp');
  const next = names[at + 1 < names.length ? at + 1 : at - 1];
  assert.equal(p.browse().findAll((e) => e.tagName === 'TR' && e.classList.contains('sel')).length, 1);
  assert.ok(p.row(next).classList.contains('sel'));
  assert.equal(p.sent.length, 0, 'not before the pause');
  await wait(360);
  assert.ok(next === 'Motion A' ? p.sent.length === 0 : p.sent.length === whole);
  p.view.destroy();
  // switch off: Space sends the selected patch once, Enter opens it; a move sends nothing
  const q = await auditionSetup();
  key(q.list(), 'Home');
  await wait(330);
  assert.equal(q.sent.length, 0, 'off: moving sends nothing');
  const first = q.browse().findAll((e) => e.tagName === 'TR' && e.classList.contains('sel'))[0].findAll((e) => e.tagName === 'TD')[1].textContent.trim();
  assert.ok(!cls(q.root, 'ml-detail')[0].hidden, 'the selected patch opens after the pause');
  assert.ok(key(q.list(), ' ').defaultPrevented);
  await wait(120);
  assert.ok(first === 'Motion A' ? q.sent.length === 0 : q.sent.length > 0, 'Space sends once');
  assert.match(cls(q.browse(), 'key-hints')[0].textContent, /Move.*Enter Open.*Space Send to the JP-8000/);
  q.view.destroy();
});

test('Audition: what cannot be sent is said in the line, not per click; a failed send switches Audition off and is said once', async () => {
  const p = await auditionSetup();
  const toastsBefore = toasts.childNodes.length;
  p.sw().click();
  // saved SysEx of another device: this unit cannot take it
  p.row('Motion A').click();
  await wait(330);
  assert.equal(p.sent.length, 0);
  assert.match(p.line().textContent, /^Not sent\. The JP-8000 cannot load this kind/);
  const said = p.line().textContent;
  p.row('Motion A').click();
  await wait(330);
  assert.equal(p.line().textContent, said, 'the same line, once');
  assert.equal(toasts.childNodes.length, toastsBefore, 'no toast');
  assert.equal(openDialog(), null);
  assert.equal(p.sw().getAttribute('aria-pressed'), 'true', 'still on: the next patch is tried');
  // the send fails: off, one message
  p.g.fail = 'The port is closed';
  p.row('PD Thousand').click();
  await wait(330);
  assert.equal(p.sw().getAttribute('aria-pressed'), 'false');
  assert.match(p.line().textContent, /^Audition is off\. The send failed: The port is closed/);
  assert.equal(toasts.childNodes.length, toastsBefore + 1, 'said once');
  p.row('LD Second').click();
  p.row('PD Thousand').click();
  await wait(330);
  assert.equal(p.sent.length, 0, 'off: nothing more is tried');
  assert.equal(toasts.childNodes.length, toastsBefore + 1, 'not per click');
  p.view.destroy();
});

test('Audition: what the editor page held is said under the line and put back with one click (never lost without a word)', async () => {
  const p = await auditionSetup();
  const keptLine = () => cls(p.root, 'ml-kept')[0];
  assert.equal(keptLine().hidden, true, 'nothing to offer at first');
  // the person's work in the Patch page
  const mine = p.o00.init();
  for (let i = 0; i < 16; i++) mine[i] = 'My Own Edit'.padEnd(16).charCodeAt(i);
  p.g.setObjectData('patch', mine);
  p.sw().click();
  p.row('PD Thousand').click();
  await wait(330);
  assert.equal(p.name(), 'PD Thousand');
  assert.equal(keptLine().hidden, false);
  assert.match(keptLine().textContent, /^Before Audition, the Patch page held "My Own Edit"\.Put back$/);
  assert.equal(keptLine().findAll((e) => e.tagName === 'DETAILS').length, 0, 'one copy: no list of earlier ones');
  // more selections add nothing (they replace Audition's own load)
  p.row('LD Second').click();
  await wait(330);
  assert.equal(keptLine().findAll((e) => e.tagName === 'BUTTON').length, 1);
  // the offer stays when Audition is off and when the page is drawn again
  p.sw().click();
  assert.equal(p.sw().getAttribute('aria-pressed'), 'false');
  assert.equal(keptLine().hidden, false);
  // Put back: the page and the edit buffer hold the person's sound again, and the line says so
  const n = p.sent.length;
  const btn = keptLine().findAll((e) => e.tagName === 'BUTTON')[0];
  assert.equal(btn.getAttribute('title'), 'Put it into the Patch page again, and into the JP-8000\'s edit buffer.');
  btn.click();
  await wait(60);
  assert.equal(p.name(), 'My Own Edit');
  assert.equal(p.sent.length - n, p.o00.sendAll.build(mine, p.g.ctx).length, 'one edit buffer send');
  assert.equal(p.line().textContent, '"My Own Edit" is in the Patch page again and in the JP-8000\'s edit buffer.');
  assert.equal(keptLine().hidden, true, 'nothing more to offer');
  assert.equal(openDialog(), null);
  assert.deepEqual(p.errors, []);
  p.view.destroy();
});

test('auditionPatch: never when the app cannot decide alone (memory write, no edit buffer, connection)', async () => {
  const { auditionPatch } = await import('../js/devices/generic/sendto.js');
  const p = await auditionSetup();
  const rows = (await p.lib.getSub(p.sub)).patches.map((r) => ({ sub: p.sub, ...r }));
  const own = rows.find((r) => r.name === 'PD Thousand');
  const withObj = (change) => ({ ...p.g, on: () => {}, emit: () => {}, setObjectData() { throw new Error('the editor must not change'); }, def: { ...p.jp00, objects: p.jp00.objects.map((o) => (o.key === 'patch' ? change(o) : o)) } });
  // a send that writes into the unit's memory asks first: never by audition
  let r = await auditionPatch(withObj((o) => ({ ...o, sendAll: { ...o.sendAll, question: () => 'This writes user patch A11.' } })), p.lib, own);
  assert.deepEqual([r.ok, r.code], [false, 'memory']);
  assert.match(r.why, /writes into the JP-8000's memory/);
  // no edit buffer
  // settings and maps have no translator: never sent by a click
  r = await auditionPatch(withObj((o) => ({ ...o, toCommon: undefined })), p.lib, own);
  assert.deepEqual([r.ok, r.code], [false, 'memory']);
  // the definition's own question about the messages (def.sendQuestion) stops it too, also when it fails
  for (const sendQuestion of [() => 'This replaces patch 1.', () => { throw new Error('no state'); }]) {
    const g = withObj((o) => o);
    r = await auditionPatch({ ...g, def: { ...g.def, sendQuestion } }, p.lib, own);
    assert.deepEqual([r.ok, r.code], [false, 'memory']);
  }
  r = await auditionPatch(withObj((o) => ({ ...o, sendAll: undefined })), p.lib, own);
  assert.deepEqual([r.ok, r.code], [false, 'buffer']);
  // not connected; a connection that cannot carry it
  r = await auditionPatch({ ...withObj((o) => o), connected: false }, p.lib, own);
  assert.deepEqual([r.ok, r.code], [false, 'port']);
  r = await auditionPatch({ ...withObj((o) => ({ ...o, needs: 'sysex' })), cannot: (n) => (n ? 'Not available over DIN.' : null) }, p.lib, own);
  assert.deepEqual([r.ok, r.code, r.why], [false, 'link', 'Not available over DIN.']);
  // a patch file that is gone
  r = await auditionPatch(withObj((o) => o), p.lib, { ...own, id: 'no-such-patch' });
  assert.deepEqual([r.ok, r.code], [false, 'gone']);
  assert.equal(p.sent.length, 0, 'nothing was sent in any of these');
  assert.equal(openDialog(), null, 'and no dialog');
  p.view.destroy();
});

test('Head Library page: the patches come first; Import and Library folder open from the page head; "#tag" in the search', async () => {
  const p = await auditionSetup({ device: false });
  const cards = p.root.findAll((e) => e.classList.contains('card')).filter((c) => !c.hidden).map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent.replace(/ \d.*$/, ''));
  assert.deepEqual(cards.filter((c) => c === 'Patches' || c === 'Sub-libraries'), ['Patches', 'Sub-libraries']);
  const card = (title) => p.root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith(title))[0];
  const head = (label) => cls(p.root, 'ml-head')[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
  assert.ok(card('Import').hidden, 'a library with patches: Import waits behind its button');
  assert.equal(head('Import').getAttribute('aria-expanded'), 'false');
  head('Import').click();
  assert.ok(!card('Import').hidden);
  assert.equal(head('Import').getAttribute('aria-expanded'), 'true');
  head('Import').click();
  assert.ok(card('Import').hidden);
  // the library is kept in this browser only (no folder picked): the folder card stays closed once there are patches
  assert.ok(card('Library folder').hidden);
  assert.equal(head('Library folder').getAttribute('aria-expanded'), 'false');
  head('Library folder').click();
  assert.ok(!card('Library folder').hidden);
  p.view.destroy();
  // an empty library: the Import card is open
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error() {}, go() {} });
  await settle();
  assert.ok(!root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Import'))[0].hidden);
  assert.ok(!root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Library folder'))[0].hidden, 'and the folder card: the first use');
  view.destroy();
  // "#word": a tag that starts with it; other words as before (all must be there)
  const { filterRows } = await import('../js/core/ui/mainlib.js');
  const rows = [{ name: 'Warm pad', model: 'M1', tags: ['Live', 'soft'] }, { name: 'Live bass', model: 'M1', tags: [] }, { name: 'Pad two', model: 'JV', tags: ['liveset'] }];
  assert.deepEqual(filterRows(rows, { q: '#live' }).map((r) => r.name), ['Warm pad', 'Pad two']);
  assert.deepEqual(filterRows(rows, { q: 'pad #live m1' }).map((r) => r.name), ['Warm pad']);
  assert.deepEqual(filterRows(rows, { q: 'live' }).map((r) => r.name), ['Warm pad', 'Live bass', 'Pad two']);
});

// ------------------------------------------------------------ D4: the front page (shell/home.js)
test('device list: a full editor has no pill on a card or a row; the marks are for what differs', async () => {
  const { homeView } = await import('../js/shell/home.js');
  const { isFullEditor } = await import('../js/devices/levels.js');
  const { DEVICES } = await import('../js/devices/registry.js');
  kept.clear();
  const root = document.createElement('div');
  homeView(root, { on: () => () => {}, go() {}, renderNav() {}, ux: {} });
  const badgeTexts = (el) => el.findAll((e) => e.classList.contains('badge') || e.tagName === 'WA-BADGE').map((b) => b.textContent);
  const cards = root.findAll((e) => e.tagName === 'BUTTON' && (e.classList.contains('dev-card') || e.classList.contains('dev-row')));
  assert.ok(cards.length > 100, `${cards.length} devices drawn`);
  assert.ok(!cards.some((c) => badgeTexts(c).includes('Full editor')), 'no "Full editor" pill');
  // a full editor: no level mark at all; a device that is only mapped keeps "Mapped"
  const model = (c) => c.findAll((e) => e.classList.contains('dev-model'))[0]?.textContent;
  const full = DEVICES.find((d) => isFullEditor(d) && d.id === 'korg-m1');
  assert.ok(full, 'the M1 is a full editor');
  const m1 = cards.find((c) => model(c) === 'M1');
  assert.ok(m1 && !badgeTexts(m1).some((t) => t === 'Mapped' || t === 'Generic MIDI'), badgeTexts(m1).join(','));
  assert.ok(cards.some((c) => badgeTexts(c).includes('Mapped')), 'mapped-only devices are still marked');
  // the Status filter still finds the devices with an editor, and the Connect page still names the level
  assert.ok(root.findAll((e) => e.tagName === 'OPTION').some((o) => o.textContent === 'Devices with an editor'));
  assert.match(read('js/devices/generic/views/intro.js'), /'Full editor'/);
});

// ------------------------------------------------------------ D1, D2: knobs and lamp switches (core/ui/controls.js, views/editor.js)
test('knob: the name is above the dial and the value under it; a fader keeps the panel order', async () => {
  const { knob, fader } = await import('../js/core/ui/controls.js');
  const k = knob({ label: 'Cutoff', value: 5, min: 0, max: 127 });
  assert.deepEqual(k.childNodes.map((c) => [...c.classList.set][0] || c.tagName), ['k-label', 'SVG', 'k-value']);
  const guess = knob({ label: 'Cutoff', value: 5, min: 0, max: 127, conf: 'guess' });
  assert.deepEqual(guess.childNodes.map((c) => [...c.classList.set][0] || c.tagName), ['k-conf', 'k-label', 'SVG', 'k-value']);
  const f = fader({ label: 'Level', value: 0, min: 0, max: 127 });
  assert.deepEqual(f.childNodes.map((c) => [...c.classList.set][0]), ['f-value', 'f-track', 'f-label']);
  const css = read('css/app.css');
  assert.match(css, /\.params:has\(> \.knob\) \{ align-items: flex-end; \}/, 'dials and values in one row, names grow upward');
  assert.ok(!/\.params:has\(> \.knob\) > \.pfield/.test(css), 'lists in a card with knobs keep their height (no extra room per line)');
  // the fader's cap at 0 and at the top reaches 6 px past the track: the track keeps that room free
  assert.match(css, /\.fader \.f-track \{[^}]*margin: 6px 0/);
  assert.match(css, /\.pg-group \.knob \.k-label, \.tr-group \.knob \.k-label \{[^}]*order: 1/, 'a header knob in one line keeps dial, name, value');
});

test('offOnPair: only true off / on pairs, in either order', async () => {
  const { offOnPair } = await import('../js/core/ui/controls.js');
  const o = (a, b) => [[0, a], [1, b]];
  for (const [a, b] of [['Off', 'On'], ['OFF', 'ON'], ['off', 'on'], ['No', 'Yes'], ['Disable', 'Enable'], ['Disabled', 'Enabled'], ['DIS', 'ENA'], ['-OFF-', '-ON-'], ['Off', '--On--'], ['Off', 'Active'], ['Off', 'Enabled']]) {
    assert.deepEqual(offOnPair(o(a, b)), [[0, a], [1, b]], `${a} / ${b}`);
    assert.deepEqual(offOnPair(o(b, a)), [[1, a], [0, b]], `${b} / ${a}: the lamp is lit for the on word`);
  }
  for (const [a, b] of [['Saw', 'Pulse'], ['Poly', 'Mono'], ['0', '1'], ['-', 'On'], ['Off', 'Mute'], ['Off', 'Tie'], ['Off', 'Rnd'], ['No', 'On'], ['Off', 'Yes'], ['On', 'On'], ['Off', 'Off'], ['Single', 'Multi'], ['Online', 'Offline'], ['', 'On']]) {
    assert.equal(offOnPair(o(a, b)), null, `${a} / ${b}`);
    assert.equal(offOnPair(o(b, a)), null, `${b} / ${a}`);
  }
  assert.equal(offOnPair([[0, 'Off'], [1, 'On'], [2, 'Auto']]), null, 'three choices are a list');
  for (const bad of [null, undefined, [], [[0, 'Off']], ['Off', 'On'], 'OffOn']) assert.equal(offOnPair(bad), null);
});

test('editor: an off / on list is a lamp switch; other two-way choices, read-only values and a definition\'s own choice stay as they are', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const two = (a, b) => [[0, a], [1, b]];
  const sent = [];
  const obj = {
    key: 'patch', label: 'Patch', size: 16, init: () => Uint8Array.of(0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    sendParam: (p, v) => { sent.push([p.key, v]); return null; },
    params: [
      { key: 'hold', label: 'Hold', group: 'Main', offset: 0, options: two('OFF', 'ON') },
      { key: 'sync', label: 'Key sync', group: 'Main', offset: 1, options: [[1, 'On'], [0, 'Off']] }, // stored on first
      { key: 'wave', label: 'Wave', group: 'Main', offset: 2, options: two('Saw', 'Pulse') },
      { key: 'mode', label: 'Voice mode', group: 'Main', offset: 3, options: two('Poly', 'Mono') },
      { key: 'prot', label: 'Protect', group: 'Main', offset: 4, options: two('Off', 'On'), readOnly: true },
      { key: 'list', label: 'Local', group: 'Main', offset: 5, options: two('Off', 'On'), control: 'list' },
      { key: 'fmt', label: 'File format', group: 'Main', offset: 6, options: two('0', '1') },
      { key: 'tri', label: 'Triangle', group: 'Main', offset: 7, options: two('Saw', 'Triangle'), control: 'switch' }, // asked for by the definition
    ],
  };
  const g = makeG(obj);
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const field = (label) => root.findAll((e) => e.classList.contains('pfield') && e.findAll((x) => x.classList.contains('p-label'))[0]?.textContent === label)[0];
  const kindOf = (label) => { const f = field(label); return f.findAll((e) => e.tagName === 'SELECT').length ? 'list' : f.findAll((e) => e.classList.contains('switch')).length ? 'switch' : '?'; };
  assert.deepEqual(obj.params.map((p) => [p.label, kindOf(p.label)]), [
    ['Hold', 'switch'], ['Key sync', 'switch'], ['Wave', 'list'], ['Voice mode', 'list'], ['Protect', 'list'], ['Local', 'list'], ['File format', 'list'], ['Triangle', 'switch']]);
  // the button shows the firmware's own word, is lit for the on value, and says so to a screen reader
  const hold = field('Hold').findAll((e) => e.tagName === 'BUTTON')[0];
  assert.deepEqual([hold.textContent, hold.classList.contains('on'), hold.getAttribute('aria-pressed'), hold.getAttribute('aria-label')], ['OFF', false, 'false', 'Hold: OFF']);
  hold.click();
  assert.deepEqual([hold.textContent, hold.classList.contains('on'), hold.getAttribute('aria-pressed'), hold.getAttribute('aria-label')], ['ON', true, 'true', 'Hold: ON']);
  assert.equal(g.objectData.patch[0], 1);
  assert.deepEqual(sent.at(-1), ['hold', 1]);
  // a list stored "On" first: lit for On (value 1), one click gives Off (value 0)
  const sync = field('Key sync').findAll((e) => e.tagName === 'BUTTON')[0];
  assert.deepEqual([sync.textContent, sync.classList.contains('on')], ['On', true]);
  sync.click();
  assert.deepEqual([sync.textContent, sync.classList.contains('on'), g.objectData.patch[1]], ['Off', false, 0]);
  view.destroy();
  assert.match(read('css/app.css'), /\.btn\.toggle\.switch\.on \.lamp \{ background: var\(--accent\)/, 'the lit lamp is the accent colour');
});

test('every definition: only off / on word pairs become lamp switches (the list of what changes)', { timeout: 240000 }, async (t) => {
  const { DEF_IDS, loadDef } = await import('../js/devices/registry.js');
  const { controlKind, listOptions } = await import('../js/core/model/memmap.js');
  const { offOnPair } = await import('../js/core/ui/controls.js');
  const WORDS = /^(off|on|no|yes|dis|ena|disable|enable|disabled|enabled|active)$/;
  const word = (x) => String(x[1]).toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  const changed = new Map(); // "off / on" -> how many parameters
  const kept = new Map();
  const seen = new Set();
  let lists = 0;
  for (const id of DEF_IDS) {
    let def = null;
    try { def = await loadDef(id); } catch { continue; }
    if (!def || seen.has(def)) continue;
    seen.add(def);
    for (const o of def.objects || []) {
      for (const p of o.params || []) {
        let opts = null;
        try { if (p.control || p.readOnly || controlKind(p) !== 'select') continue; opts = listOptions(p); } catch { continue; }
        if (!Array.isArray(opts) || opts.length !== 2) continue;
        lists++;
        const pair = offOnPair(opts);
        const name = opts.map(word).join(' / ');
        if (!pair) { kept.set(name, (kept.get(name) || 0) + 1); continue; }
        changed.set(name, (changed.get(name) || 0) + 1);
        assert.ok(pair.every((x) => WORDS.test(word(x))), `${id} ${o.key} "${p.label}": ${name}`);
        assert.ok(/^(off|no|dis|disable|disabled)$/.test(word(pair[0])), `${id} ${o.key} "${p.label}": the first of the pair is the off word`);
      }
    }
  }
  assert.ok(seen.size > 300 && lists > 1000, `${seen.size} definitions, ${lists} lists of two choices`);
  // the choices named in the decision stay lists, whatever definitions hold them
  for (const name of ['saw / pulse', 'poly / mono', 'mono / poly', '0 / 1', 'single / multi', 'off / mute', 'off / tie']) assert.ok(!changed.has(name), name);
  const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  t.diagnostic(`${seen.size} definitions, ${lists} lists of two choices: ${total(changed)} become lamp switches, ${total(kept)} stay lists (${kept.size} different pairs)`);
  t.diagnostic(`switches: ${[...changed.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  t.diagnostic(`lists (the most frequent): ${[...kept.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join(', ')}`);
});

// ------------------------------------------------------------ the importer's definitions (core/mainlib/importers.js, core/ui/mainlib.js)
test('mappedDefs: loaded together in batches, the result is the one of loading one by one (order, shared definitions once)', { timeout: 240000 }, async () => {
  const { DEF_IDS, loadDef, getDevice } = await import('../js/devices/registry.js');
  // the reference: the loaders as they were before (one definition after the other)
  const seen = new Map();
  const all = [];
  for (const id of DEF_IDS) {
    let def = null;
    try { def = await loadDef(id); } catch { def = null; }
    if (def) all.push({ id, entry: getDevice(id), def });
    if (!def?.recognise) continue;
    if ([...seen.values()].some((x) => x.def === def)) continue;
    seen.set(id, { id, def });
  }
  const want = [...seen.values()];
  const imp = await import('../js/core/mainlib/importers.js');
  const [a, b] = await Promise.all([imp.mappedDefs(), imp.mappedDefs()]); // two imports started together: one load
  assert.equal(a, b);
  assert.equal(a.length, want.length);
  assert.deepEqual(a.map((x) => x.id), want.map((x) => x.id), 'the same ids in the same order');
  assert.ok(a.every((x, i) => x.def === want[i].def), 'the same definition objects');
  assert.equal(new Set(a.map((x) => x.def)).size, a.length, 'a definition shared by several ids is there once');
  // such a definition is listed under the first of its ids
  const firstOf = new Map();
  for (const x of all) if (!firstOf.has(x.def)) firstOf.set(x.def, x.id);
  assert.ok(all.some((x) => firstOf.get(x.def) !== x.id), 'the registry has definitions shared by several ids (M1 and M1R)');
  assert.ok(a.every((x) => firstOf.get(x.def) === x.id), 'under its first id');
  assert.equal(await imp.mappedDefs(), a, 'kept for the session');
  // the list of the "Loads into" check (core/ui/mainlib.js): every definition per id, in the order of DEF_IDS
  const ui = await import('../js/core/ui/mainlib.js');
  const u = await ui.mappedDefs();
  assert.deepEqual(u.map((x) => x.id), all.map((x) => x.id));
  assert.ok(u.every((x, i) => x.def === all[i].def && x.entry === all[i].entry));
  const src = read('js/core/mainlib/importers.js');
  assert.match(src, /Promise\.all\(DEF_IDS\.slice\(i, i \+ DEF_BATCH\)\.map\(\(id\) => loadDef\(id\)\)\)/, 'batches, not one by one');
});
