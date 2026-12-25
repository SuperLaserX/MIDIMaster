// Polish, UI stage 4 (intdocs/polish/PROGRESS.md), step a: the page head of an editor page (UI report entry 5, UX
// report U6). The head is one line of buttons, in the same order on every device:
//   [the list of what the page edits] Get from device, the send, Store..., the definition's own actions,
//   the menu "Library", the menu "More", a rule, the actions that remove data.
//  - Every button keeps the text the definition gave it, and stays in the document when it stands in a menu:
//    the keys of the page and other code find it there.
//  - Where the line is too short, buttons go into "More": the ones that remove data first, then the definition's
//    own from the last, a pinned one (action.pin) after those, then Store, and the send last.
//  - "Library": the page's sound into the Head Library with one click, copy and paste between pages and devices,
//    and the files. Paste goes through the send dialog and never stores in a memory slot.
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, openDialog, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
const kept = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const hadRO = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
let toasts;
const docKeys = [];
const watchers = []; // the page's resize watchers (the small test DOM has no layout)
const size = { stick: 0, room: 0, asked: 0 }; // the width of the head, the room of the button line, widths asked for
before(() => {
  restore = installFakeDom();
  toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  document.addEventListener = (type, fn) => { if (type === 'keydown') docKeys.push(fn); };
  document.removeEventListener = (type, fn) => { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); };
  document.querySelector = (sel) => (/dialog/.test(sel) ? openDialog() : null);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: class {
    constructor(fn) { this.fn = fn; watchers.push(this); }
    observe() {}
    disconnect() { const i = watchers.indexOf(this); if (i >= 0) watchers.splice(i, 1); }
  } });
  const P = Element.prototype;
  P.focus = function focus() { document.activeElement = this; this.dispatchEvent(new Event('focus')); };
  P.contains = function contains(c) { for (let x = c; x; x = x.parentNode) if (x === this) return true; return false; };
  P.querySelectorAll = function all(sel) { const c = sel.replace(/^\./, ''); return this.findAll((e) => e.classList.contains(c)); };
  P.querySelector = function first(sel) { return this.querySelectorAll(sel)[0] || null; };
  P.setSelectionRange = function range(a, b) { this.selectionStart = a; this.selectionEnd = b; };
  P.matches = function matches() { return false; };
  // a layout by rule: a button is 20 px and 7 px for each letter; a menu button has 12 px more, and is 30 px wide
  // in the short form; "Get from device" is "Get" there
  P.getBoundingClientRect = function rect() {
    size.asked++;
    const tight = !!this.parentNode?.classList.contains('tight');
    let width = 20 + 7 * this.textContent.length;
    if (this.classList.contains('menu-wrap')) width = tight ? 30 : 32 + 7 * this.findAll((e) => e.classList.contains('menu-word'))[0].textContent.length;
    else if (tight) width -= 7 * this.findAll((e) => e.classList.contains('wide-only')).reduce((n, e) => n + e.textContent.length, 0);
    return { width, height: 28, left: 0, top: 0, right: width, bottom: 28 };
  };
  Object.defineProperty(P, 'clientWidth', { configurable: true, get() { return this.classList.contains('obj-actions') ? size.room : this.classList.contains('obj-stick') ? size.stick : 0; } });
});
after(() => {
  restore();
  if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  if (hadRO) Object.defineProperty(globalThis, 'ResizeObserver', hadRO); else delete globalThis.ResizeObserver;
});

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const SIZE = 16;
const init = () => { const d = new Uint8Array(SIZE); d.set([10, 20, 30, 40]); return d; };
const dial = (key, label, group, offset, more = {}) => ({ key, label, group, offset, min: 0, max: 127, send: (v) => [[0xb0, 70 + offset, v]], ...more });
/** A live patch with two cards and a whole send. more: changes to it. */
function patch(more = {}) {
  return {
    key: 'patch', label: 'Patch', size: SIZE, init, name: () => 'Warm Pad', fetch: async () => init(),
    params: [dial('cut', 'Cutoff', 'Filter', 0), dial('res', 'Resonance', 'Filter', 1), dial('lvl', 'Level', 'Amp', 2)],
    sendAll: { label: 'Send to device', build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] },
    ...more,
  };
}
const NAMES = ['Piano 1', 'Piano 2', 'E.Piano', 'Strings', 'Brass', 'Organ'];
const slots = (log) => ({
  label: 'Patches', banks: [[0, 'A']], count: 6, slotLabel: (bank, i) => `A${i + 1}`,
  recall: (bank, i) => [[0xc0, i]],
  fetch: async () => init(),
  store: (bank, i) => { log.push(['store', i]); return [[0xf0, 0x7d, 0x55, i, 0xf7]]; },
});
/** A Head Library that keeps what it is given. */
function library() {
  const lib = { subsList: [], patches: new Map(), calls: [] };
  return Object.assign(lib, {
    subs: () => lib.subsList.slice(),
    createSub: async (name, { device = null } = {}) => { const id = `sub${lib.subsList.length + 1}`; lib.subsList.push({ id, name, device }); lib.calls.push(['createSub', name, device?.id]); return id; },
    addPatches: async (sub, list) => { for (const p of list) lib.patches.set(`${sub}/${p.id}`, p); lib.calls.push(['addPatches', sub, list.map((p) => p.name)]); },
    getPatch: async (sub, id) => lib.patches.get(`${sub}/${id}`) || null,
    updatePatch: async (sub, p) => { lib.patches.set(`${sub}/${p.id}`, p); lib.calls.push(['updatePatch', sub]); },
    deletePatch: async (sub, id) => { lib.patches.delete(`${sub}/${id}`); lib.calls.push(['deletePatch', sub]); },
    allRows: async () => [],
    setMapping: async () => {}, addEquivalents: async () => {},
  });
}

/** The editor page of `obj`. on: more for the device context. */
async function mount(obj, on = {}, { loaded = true, lib = library(), id = 'head-synth', model = 'Test' } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const g = new Emitter();
  const sent = [];
  const went = [];
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id, maker: 'Maker', model, sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { [obj.key]: obj.init() }, slotNames: { [obj.key]: new Map(NAMES.map((n, i) => [`0:${i}`, n])) },
    loadedKeys: new Set(loaded ? [obj.key] : []), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: obj.key, label: obj.label }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: () => {}, shell: lib ? { mainLibrary: async () => lib, go: (hash) => went.push(hash) } : {}, settings: { value: { midi: { bytesPerSecond: 31250 } } } },
    error: GenericContext.prototype.error, sent,
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData: GenericContext.prototype.setObjectData, setParam: GenericContext.prototype.setParam,
    setSlotName(k, bank, slot, name) { (this.slotNames[k] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', k); },
  }, on);
  if (loaded) (g.unitHolds = new Set()).add(obj.key);
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const acts = () => cls(root, 'obj-actions')[0];
  const word = (e) => (e.classList.contains('menu-wrap') ? `[${cls(e, 'menu-word')[0].textContent}]` : e.classList.contains('act-rule') ? '|' : e.classList.contains('target') ? '(target)' : e.textContent);
  const menu = (name) => cls(acts(), 'menu-wrap').find((e) => cls(e, 'menu-word')[0].textContent === name) || null;
  return { g, obj, lib, sent, went, root, view, acts,
    /** The button line, left to right: texts, a menu as [Name], the rule as |. Hidden ones are left out. */
    line: () => acts().childNodes.filter((e) => !e.hidden).map(word),
    menu,
    /** The items of a menu: texts, a rule as -. */
    items: (name) => (menu(name) ? cls(menu(name), 'menu-panel')[0].childNodes.map((e) => (e.classList.contains('menu-rule') ? '-' : e.textContent)) : null),
    item: (name, label) => cls(menu(name), 'menu-panel')[0].childNodes.find((e) => e.textContent === label) || null,
    open: (name) => { cls(menu(name), 'menu-btn')[0].click(); },
    isOpen: (name) => !cls(menu(name), 'menu-panel')[0].hidden,
    head: (label) => byText(acts(), 'button', label),
    control: (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0],
    rows: () => (cls(root, 'slots')[0]?.findAll((e) => e.tagName === 'TR') || []),
    slotAct: (w) => cls(cls(root, 'slots')[0], 'slot-acts')[0].findAll((e) => e.tagName === 'BUTTON' && !e.hidden).find((b) => b.textContent.startsWith(w)),
    key: (ev) => { for (const f of [...docKeys]) f(ev); return ev; },
    /** The window gets this wide: the head is `stick` wide and its button line has `room`. */
    resize: (stick, room) => { size.stick = stick; size.room = room; for (const w of [...watchers]) w.fn([]); } };
}
function press(p, label, key) {
  const k = p.control(label);
  const ev = new Event('keydown', { bubbles: true });
  Object.assign(ev, { key, target: k });
  k.dispatchEvent(ev);
}
const lastToast = () => toasts.childNodes[toasts.childNodes.length - 1] || null;
const keyOn = (el, key) => { const ev = new Event('keydown', { bubbles: true }); ev.key = key; el.dispatchEvent(ev); return ev; };

// ------------------------------------------------------------ the menu button (js/core/ui/dom.js)
test('menu button: shown while it has items; rules only between groups; the items keep their place in the document', async () => {
  const { menuButton, menuRule, h } = await import('../js/core/ui/dom.js');
  const m = menuButton('More', { title: 'More actions' });
  assert.equal(m.el.hidden, true, 'no items: no button');
  assert.equal(m.button.getAttribute('aria-haspopup'), 'menu');
  assert.equal(m.button.getAttribute('aria-expanded'), 'false');
  assert.equal(m.panel.getAttribute('role'), 'menu');
  const a = h('button.btn', 'Init'), b = h('button.btn', 'Randomize'), c = h('button.btn.danger', 'Delete');
  m.set([menuRule(), a, b, menuRule(), menuRule(), c, menuRule()]);
  assert.equal(m.el.hidden, false);
  assert.deepEqual(m.panel.childNodes.map((e) => (e.classList.contains('menu-rule') ? '-' : e.textContent)), ['Init', 'Randomize', '-', 'Delete']);
  assert.deepEqual([a, b, c].map((e) => e.getAttribute('role')), ['menuitem', 'menuitem', 'menuitem']);
  assert.equal(m.panel.hidden, true, 'closed');
  assert.equal(byText(m.el, 'button', 'Randomize'), b, 'found while the menu is closed');
  m.set([]);
  assert.equal(m.el.hidden, true);
});

test('menu button: a click opens and closes; one menu is open at a time; a choice closes it; the keys', async () => {
  const { menuButton, h } = await import('../js/core/ui/dom.js');
  let ran = 0, asked = 0;
  const one = menuButton('Library', { onOpen: () => { asked++; } });
  const item = h('button.btn', { onclick: () => { ran++; } }, 'Export .syx');
  const item2 = h('button.btn', 'Import .syx');
  const off = h('button.btn', { disabled: true }, 'Paste');
  one.set([item, off, item2]);
  const two = menuButton('More').set([h('button.btn', 'Init')]);
  one.button.click();
  assert.equal(one.panel.hidden, false);
  assert.equal(one.button.getAttribute('aria-expanded'), 'true');
  assert.equal(asked, 1, 'onOpen runs before the menu shows');
  two.button.click();
  assert.equal(one.panel.hidden, true, 'the other menu closed');
  assert.equal(two.panel.hidden, false);
  two.button.click();
  assert.equal(two.panel.hidden, true, 'a second click closes');
  one.open();
  item.click();
  assert.equal(ran, 1);
  assert.equal(one.panel.hidden, true, 'a choice closes the menu');
  // Arrow Down on the button opens the menu at its first item; the arrows pass a disabled item; Escape closes
  const down = keyOn(one.button, 'ArrowDown');
  assert.equal(down.defaultPrevented, true);
  assert.equal(one.panel.hidden, false);
  assert.equal(document.activeElement, item);
  keyOn(item, 'ArrowDown');
  assert.equal(document.activeElement, item2, 'the disabled item is passed');
  keyOn(item2, 'ArrowDown');
  assert.equal(document.activeElement, item, 'round to the first');
  keyOn(item, 'End');
  assert.equal(document.activeElement, item2);
  keyOn(item2, 'Escape');
  assert.equal(one.panel.hidden, true);
  assert.equal(document.activeElement, one.button, 'the focus is back on the button');
});

// ------------------------------------------------------------ the order of the head
const OWN = () => [
  { label: 'Init', run() {} },
  { label: 'Randomize', pin: true, icon: 'shuffle', run() {} },
  { label: 'Compare with unit', run() {} },
  { label: 'Erase all', run() {} }, // (red by its first word)
  { label: 'Delete patch', danger: true, run() {} },
];
const full = (log = []) => patch({ slots: slots(log), actions: OWN(), toSyx: (d) => [[0xf0, 0x7d, ...d, 0xf7]], fromSyx: () => null });

test('head: one order on every page, and each button keeps its text', async () => {
  const p = await mount(full());
  assert.deepEqual(p.line(), ['Get from device', 'Send to device', 'Store...', 'Init', 'Randomize', 'Compare with unit', '[Library]', '|', 'Erase all', 'Delete patch']);
  assert.equal(p.menu('More').hidden, true, 'nothing in More: no button');
  assert.ok(p.head('Get from device').classList.contains('primary'), 'one filled button');
  assert.equal(cls(p.acts(), 'primary').length, 1);
  assert.deepEqual(cls(p.acts(), 'danger').map((e) => e.textContent), ['Erase all', 'Delete patch']);
  // an icon beside the word, the same on every device
  const iconOf = (b) => b.findAll((e) => e.tagName === 'WA-ICON')[0]?.getAttribute('name') || '';
  assert.equal(iconOf(p.head('Get from device')), 'download');
  assert.equal(iconOf(p.head('Send to device')), 'paper-plane');
  assert.equal(iconOf(p.head('Store...')), 'floppy-disk');
  assert.equal(iconOf(p.head('Randomize')), 'shuffle', 'action.icon');
  assert.equal(iconOf(p.head('Init')), '');
  // the keys of the page name the same buttons
  assert.match(p.head('Get from device').getAttribute('title'), /\+G\)$/);
  assert.match(p.head('Send to device').getAttribute('title'), /\+Enter/);
  p.view.destroy();
});

test('head: a page with one file action keeps it as a button; a page with nothing more has no menu', async () => {
  const one = await mount(patch({ toSyx: (d) => [[0xf0, ...d, 0xf7]] }), {}, { lib: null });
  assert.deepEqual(one.line(), ['Get from device', 'Send to device', 'Export .syx']);
  one.view.destroy();
  const two = await mount(patch({ toSyx: (d) => [[0xf0, ...d, 0xf7]], fromSyx: () => null }), {}, { lib: null });
  assert.deepEqual(two.line(), ['Get from device', 'Send to device', '[File]']);
  assert.deepEqual(two.items('File'), ['Export .syx', 'Import .syx']);
  two.view.destroy();
  const none = await mount(patch({ mainlib: false }));
  assert.deepEqual(none.line(), ['Get from device', 'Send to device']);
  none.view.destroy();
});

// ------------------------------------------------------------ Store in the head
test('head Store: follows the Store of the slot list and asks the same question', async () => {
  const log = [];
  const p = await mount(full(log));
  const store = () => p.head('Store...');
  assert.equal(store().disabled, true, 'no slot yet');
  p.rows()[2].click();
  await settle(2);
  assert.equal(store().disabled, false);
  assert.equal(store().getAttribute('title'), p.slotAct('Store').getAttribute('title'));
  store().click();
  await settle(2);
  assert.match(openDialog().textContent, /Store the editor contents into A3\?/);
  await answer('Cancel');
  assert.deepEqual(log, []);
  store().click();
  await answer('Store');
  assert.deepEqual(log, [['store', 2]]);
  p.view.destroy();
});

test('head Store: not where the definition has a store or write button of its own, and not without slots', async () => {
  const own = await mount(patch({ slots: slots([]), actions: [{ label: 'Store in the unit', run() {} }] }));
  assert.equal(own.head('Store...'), null);
  assert.deepEqual(own.line().slice(0, 3), ['Get from device', 'Send to device', 'Store in the unit']);
  own.view.destroy();
  const write = await mount(patch({ slots: slots([]), sendAll: { label: 'Write and load', build: (d) => [[0xf0, ...d, 0xf7]] } }));
  assert.equal(write.head('Store...'), null);
  write.view.destroy();
  const flat = await mount(patch());
  assert.equal(flat.head('Store...'), null);
  flat.view.destroy();
});

// ------------------------------------------------------------ a line that is too short
test('head fit: what has no room goes into More, the removing actions first and the send last', async () => {
  const p = await mount(full());
  // widths by the rule above: Get 125, Send 118, Store 76, Init 48, Randomize 83, Compare 139, Erase 83, Delete 104,
  // Library 81, More 60; 6 px between two; 13 px for the rule
  p.resize(1400, 1000);
  assert.deepEqual(p.line(), ['Get from device', 'Send to device', 'Store...', 'Init', 'Randomize', 'Compare with unit', '[Library]', '|', 'Erase all', 'Delete patch']);
  p.resize(1100, 700);
  assert.deepEqual(p.line(), ['Get from device', 'Send to device', 'Store...', 'Init', 'Randomize', '[Library]', '[More]']);
  assert.deepEqual(p.items('More'), ['Compare with unit', '-', 'Erase all', 'Delete patch']);
  assert.equal(p.acts().classList.contains('tight'), false);
  assert.equal(p.item('More', 'Erase all').getAttribute('role'), 'menuitem');
  assert.equal(p.head('Randomize').getAttribute('role'), null, 'a button of the line is no menu item');
  // the text of a button in the menu is found as before
  assert.equal(byText(p.root, 'button', 'Delete patch').textContent, 'Delete patch');
  // very short: the short forms (Get, the menus as icons), and the send stays in the line
  p.resize(400, 300);
  assert.equal(p.acts().classList.contains('tight'), true);
  assert.deepEqual(p.line(), ['Get from device', 'Send to device', '[Library]', '[More]']);
  assert.deepEqual(p.items('More'), ['Store...', 'Init', 'Randomize', 'Compare with unit', '-', 'Erase all', 'Delete patch']);
  // wide again: all in the line
  p.resize(1400, 1000);
  assert.equal(p.menu('More').hidden, true);
  assert.equal(p.acts().classList.contains('tight'), false);
  assert.equal(p.line().length, 10);
  p.view.destroy();
});

test('head fit: measured once for a width; a change of a setting leaves the buttons in the page', async () => {
  const p = await mount(full());
  p.resize(1100, 700);
  const line = p.line();
  const asked = size.asked;
  p.resize(1100, 700);
  assert.equal(size.asked, asked, 'the same width: nothing measured');
  const before = p.acts(), send = p.head('Send to device'), title = p.root.findAll((e) => e.tagName === 'H1')[0];
  press(p, 'Cutoff', 'End');
  await settle(2);
  assert.notEqual(p.root.findAll((e) => e.tagName === 'H1')[0], title, 'the head was drawn again');
  assert.equal(p.acts(), before, 'the buttons did not change: the same elements stay');
  assert.equal(p.head('Send to device'), send);
  assert.equal(size.asked, asked, 'and nothing was measured');
  assert.deepEqual(p.line(), line);
  assert.deepEqual(p.items('More'), ['Compare with unit', '-', 'Erase all', 'Delete patch']);
  p.view.destroy();
});

test('head: the buttons are made again when what one of them shows changes, with the fit kept', async () => {
  const actions = [...OWN(), { label: 'Tune', disabled: (g) => (g.cold ? 'The unit warms up.' : null), run() {} }];
  const p = await mount(patch({ slots: slots([]), actions }));
  p.resize(1400, 1200);
  const before = p.acts();
  assert.equal(p.head('Tune').disabled, false);
  p.g.cold = true;
  p.g.emit('object', p.obj.key);
  await settle(2);
  assert.notEqual(p.acts(), before, 'new buttons');
  assert.equal(p.head('Tune').disabled, true);
  assert.equal(p.head('Tune').getAttribute('title'), 'The unit warms up.');
  assert.deepEqual(p.line(), ['Get from device', 'Send to device', 'Store...', 'Init', 'Randomize', 'Compare with unit', 'Tune', '[Library]', '|', 'Erase all', 'Delete patch']);
  // the same title and state line elements are not needed for this: the row is one element in the head
  assert.equal(cls(p.root, 'obj-head').length, 1);
  assert.equal(cls(p.root, 'obj-actions').length, 1);
  p.view.destroy();
});

test('head: a menu that is open stays open when the head is drawn again', async () => {
  const p = await mount(full());
  p.open('Library');
  assert.equal(p.isOpen('Library'), true);
  p.g.objectData.patch[2] = 99; // (a value that came from the unit)
  p.g.emit('object', p.obj.key);
  await settle(2);
  assert.equal(p.isOpen('Library'), true);
  p.view.destroy();
});

// ------------------------------------------------------------ the Library menu
test('Library menu: the Head Library, copy and paste, the files', async () => {
  const p = await mount(full());
  assert.deepEqual(p.items('Library'), ['Save to Head Library', 'Save to Head Library as...', 'Load from Head Library...', '-', 'Copy patch', 'Paste patch', '-', 'Export .syx', 'Import .syx']);
  p.view.destroy();
  // a page that takes no sound: nothing to load or paste
  const ro = await mount(patch({ readOnly: true }));
  assert.deepEqual(ro.items('Library'), ['Save to Head Library', 'Save to Head Library as...', '-', 'Copy patch']);
  ro.view.destroy();
});

test('Save to Head Library: one click, into "[model] sounds", with Open and Undo', async () => {
  const p = await mount(full());
  p.open('Library');
  p.item('Library', 'Save to Head Library').click();
  await settle(3);
  assert.deepEqual(p.lib.calls, [['createSub', 'Test sounds', 'head-synth'], ['addPatches', 'sub1', ['Warm Pad']]]);
  const saved = [...p.lib.patches.values()][0];
  assert.equal(saved.kind, 'patch');
  assert.equal(saved.device.id, 'head-synth');
  assert.equal(Buffer.from(saved.native.bytes, 'base64').length, SIZE, 'the page\'s own data');
  assert.equal(openDialog(), null, 'no dialog');
  assert.match(lastToast().textContent, /^Saved "Warm Pad" in "Test sounds"\./);
  // a second save goes into the same sub-library
  p.item('Library', 'Save to Head Library').click();
  await settle(3);
  assert.equal(p.lib.subsList.length, 1);
  assert.equal(p.lib.patches.size, 2);
  // Undo removes the patch saved last; Open shows the sub-library on the Head Library page
  byText(lastToast(), 'button', 'Undo').click();
  await settle(3);
  assert.equal(p.lib.patches.size, 1);
  assert.match(lastToast().textContent, /^Removed "Warm Pad" from the Head Library\./);
  p.item('Library', 'Save to Head Library').click();
  await settle(3);
  byText(lastToast(), 'button', 'Open').click();
  await settle(2);
  assert.deepEqual(p.went, ['#/library']);
  assert.deepEqual(JSON.parse(kept.get('midimaster.mainlibFilter')), { sub: 'sub1' });
  assert.equal(p.sent.length, 0, 'nothing goes to the unit');
  p.view.destroy();
});

test('Save to Head Library as...: the sub-library is asked', async () => {
  const p = await mount(full());
  p.item('Library', 'Save to Head Library as...').click();
  await settle(3);
  assert.match(openDialog().getAttribute('label'), /^Save to the Head Library$/);
  assert.match(openDialog().textContent, /"Warm Pad" of the Test/);
  await answer('Cancel');
  assert.deepEqual(p.lib.calls, []);
  p.item('Library', 'Save to Head Library as...').click();
  await answer('Save');
  assert.deepEqual(p.lib.calls.map((c) => c[0]), ['createSub', 'addPatches']);
  p.view.destroy();
});

test('Save and Copy: not while the page shows default values that nobody changed', async () => {
  const p = await mount(full(), {}, { loaded: false });
  p.open('Library');
  for (const name of ['Save to Head Library', 'Save to Head Library as...', 'Copy patch']) {
    assert.equal(p.item('Library', name).disabled, true, name);
    assert.match(p.item('Library', name).getAttribute('title'), /^The page shows default values\. Read the patch or load one first\.$/);
  }
  p.key({ key: 'Escape', preventDefault() {}, stopPropagation() {}, target: { tagName: 'BODY' } });
  press(p, 'Cutoff', 'End');
  await settle(2);
  p.open('Library');
  assert.equal(p.isOpen('Library'), true);
  assert.equal(p.item('Library', 'Save to Head Library').disabled, false, 'a changed value counts');
  assert.match(p.item('Library', 'Save to Head Library').getAttribute('title'), /in "Test sounds"$/);
  p.view.destroy();
});

test('Copy and Paste: into the page or to the edit buffer through the send dialog, never into a memory slot', async () => {
  const { clearCopied, copiedSound } = await import('../js/devices/generic/views/soundmenu.js');
  clearCopied();
  const log = [];
  const a = await mount(full(log));
  a.open('Library');
  assert.equal(a.item('Library', 'Paste patch').disabled, true);
  assert.match(a.item('Library', 'Paste patch').getAttribute('title'), /^Nothing is copied yet\./);
  press(a, 'Cutoff', 'End'); // 127
  await settle(2);
  a.item('Library', 'Copy patch').click();
  assert.match(lastToast().textContent, /^Copied "Warm Pad"\./);
  assert.equal(copiedSound().patch.name, 'Warm Pad');
  const copied = [...a.g.objectData.patch];
  assert.equal(copied[0], 127);
  const sentA = a.sent.length;
  a.view.destroy();

  // the same model in another session of the editor: the page takes it
  const b = await mount(full(log));
  b.open('Library');
  const paste = b.item('Library', 'Paste patch');
  assert.equal(paste.disabled, false);
  assert.match(paste.getAttribute('title'), /^"Warm Pad" \(patch of the Test\)\. It goes into the page or to the edit buffer\. Nothing is stored\.$/);
  paste.click();
  await settle(4);
  const dlg = openDialog();
  assert.match(dlg.getAttribute('label'), /^Send "Warm Pad" to the Test$/);
  const mode = dlg.findAll((e) => e.tagName === 'SELECT')[0];
  assert.deepEqual(mode.findAll((e) => e.tagName === 'OPTION').map((o) => o.value), ['editor', 'buffer'], 'no memory slot is offered, though the page has slots');
  change(mode, 'editor');
  await answer('Send');
  await settle(3);
  assert.deepEqual([...b.g.objectData.patch], copied);
  assert.equal(b.sent.length, 0, 'into the page: nothing is sent');
  // to the edit buffer: the whole send of the page, once
  b.item('Library', 'Paste patch').click();
  await settle(4);
  change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], 'buffer');
  await answer('Send');
  await settle(4);
  assert.deepEqual(b.sent, [[0xf0, 0x7d, ...copied, 0xf7]]);
  assert.deepEqual(log, [], 'nothing was stored');
  assert.equal(b.lib.calls.length, 0, 'the Head Library is not written');
  b.view.destroy();
  assert.equal(sentA, a.sent.length);

  // another model with no translator on either side: said in the tooltip
  const c = await mount(full(), {}, { id: 'other-synth', model: 'Other' });
  c.open('Library');
  assert.equal(c.item('Library', 'Paste patch').disabled, true);
  assert.match(c.item('Library', 'Paste patch').getAttribute('title'), /^"Warm Pad" \(patch of the Test\) does not load into this page\.$/);
  c.view.destroy();
  clearCopied();
});

test('Paste: a send that writes the unit\'s memory asks first, as a load does', async () => {
  const { clearCopied } = await import('../js/devices/generic/views/soundmenu.js');
  clearCopied();
  const writes = () => patch({ sendAll: { label: 'Send to device', memory: true, build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] } });
  const a = await mount(writes());
  a.item('Library', 'Copy patch').click();
  a.view.destroy();
  const b = await mount(writes());
  b.open('Library');
  b.item('Library', 'Paste patch').click();
  await settle(4);
  const mode = openDialog().findAll((e) => e.tagName === 'SELECT')[0];
  assert.match(mode.findAll((e) => e.tagName === 'OPTION').find((o) => o.value === 'buffer').textContent, /replaces data in its memory/);
  change(mode, 'buffer');
  await answer('Send');
  await settle(3);
  assert.ok(openDialog(), 'the question of the send');
  assert.equal(b.sent.length, 0);
  await answer('Cancel');
  await settle(3);
  assert.equal(b.sent.length, 0, 'refused: nothing was sent');
  b.view.destroy();
  clearCopied();
});

// ------------------------------------------------------------ the style sheet
test('style sheet: the button line does not wrap while it is measured; the menu lies over the page', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = (await readFile(new URL('../css/app.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  assert.match(css, /\.obj-actions\.measure \{ flex-wrap: nowrap; overflow: hidden; \}/);
  assert.match(css, /\.obj-actions\.tight \.wide-only, \.obj-actions\.tight \.menu-caret \{ display: none; \}/);
  assert.match(css, /\.menu-panel \{ position: absolute;[^}]*z-index: 40;/);
  assert.match(css, /\.menu-panel\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.menu-wrap\.end > \.menu-panel \{ left: auto; right: 0; \}/);
});
