// Polish, UX stage 3 (intdocs/polish/PROGRESS.md), part 4: "Changed only" (U8 part 4) and the keys of an editor page
// (U10 part 3, decision D5). Both are in js/devices/generic/views/editor.js; the list of keys is on the Settings page.
//  - "Changed only" shows the cards that hold a setting which differs from the sound as read, and marks those
//    settings and the tabs that hold one. A card does not go while one of its controls is moved.
//  - Ctrl+Enter, Ctrl+G and Ctrl+S press Send, Get from device and Store: what a button asks, the key asks, and a
//    button that is disabled or not there leaves the key without effect. Alt+arrows move through tabs and slots.
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, openDialog } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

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
  document.querySelector = (sel) => (/dialog/.test(sel) ? openDialog() : null);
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
const SIZE = 16;
const init = () => { const d = new Uint8Array(SIZE); d.set([10, 20, 30, 40]); return d; };
const dial = (key, label, group, offset, more = {}) => ({ key, label, group, offset, min: 0, max: 127, send: (v) => [[0xb0, 70 + offset, v]], ...more });
/** A live patch with three cards (Filter: two dials; Amp: one; Mod: one) and a whole send. more: changes to it. */
function patch(more = {}) {
  return {
    key: 'patch', label: 'Patch', size: SIZE, init,
    params: [dial('cut', 'Cutoff', 'Filter', 0), dial('res', 'Resonance', 'Filter', 1), dial('lvl', 'Level', 'Amp', 2), dial('rate', 'Rate', 'Mod', 3)],
    sendAll: { label: 'Send to device', build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] },
    ...more,
  };
}
/** The same settings on three tabs: Filter (cut, res), Amp (lvl), Mod (rate). */
const tabbed = (more = {}) => patch({
  sections: [{ key: 'f', label: 'Filter' }, { key: 'a', label: 'Amp' }, { key: 'm', label: 'Mod' }],
  params: [dial('cut', 'Cutoff', 'Filter', 0, { section: 'f' }), dial('res', 'Resonance', 'Filter', 1, { section: 'f' }), dial('lvl', 'Level', 'Amp', 2, { section: 'a' }), dial('rate', 'Rate', 'Mod', 3, { section: 'm' })],
  ...more,
});
const NAMES = ['Piano 1', 'Piano 2', 'E.Piano', 'Strings', 'Brass', 'Organ'];
/** A patch with a list of 6 slots that can be played, read and stored. */
const slotted = (log = [], more = {}) => patch({
  slots: {
    label: 'Patches', banks: [[0, 'A']], count: 6, slotLabel: (bank, i) => `A${i + 1}`,
    recall: (bank, i) => { log.push(['recall', i]); return [[0xc0, i]]; },
    fetch: async (api, bank, i) => { log.push(['fetch', i]); return init(); },
    store: (bank, i) => { log.push(['store', i]); return [[0xf0, 0x7d, 0x55, i, 0xf7]]; },
  },
  ...more,
});

/** The editor page of `obj`; on: more for the device context, or a context made before (the page opened again). */
async function mount(obj, on = {}, { connected = true, loaded = true } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  let g = on;
  if (!(g instanceof Emitter)) {
    g = new Emitter();
    const sent = [];
    Object.assign(g, {
      def: { objects: [obj] }, entry: { id: 'keys-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
      objectData: { [obj.key]: obj.init() }, slotNames: { [obj.key]: new Map(NAMES.map((n, i) => [`0:${i}`, n])) },
      loadedKeys: new Set(loaded ? [obj.key] : []), loading: new Set(), setBusy() {}, connected,
      pages: [{ key: obj.key, label: obj.label }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
      host: { error: () => {} }, error: GenericContext.prototype.error, sent,
      client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
      setObjectData: GenericContext.prototype.setObjectData, setParam: GenericContext.prototype.setParam,
      setSlotName(k, bank, slot, name) { (this.slotNames[k] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', k); },
    }, on);
    if (loaded) (g.unitHolds = new Set()).add(obj.key); // as after a read from the unit
  }
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const state = () => cls(root, 'obj-state')[0] || null;
  const control = (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0];
  return { g, obj, sent: g.sent, root, view, state, control,
    button: (label) => byText(state(), 'button', label), head: (label) => byText(root, 'button', label),
    cards: () => cls(root, 'card').filter((c) => !c.classList.contains('slots')).map((c) => c.findAll((e) => e.tagName === 'H2')[0]?.textContent || '').filter(Boolean),
    marked: () => root.findAll((e) => e.classList.contains('differs')).map((e) => e.textContent.replace(/\d+$/, '').trim()),
    notice: () => cls(root, 'notice').map((e) => e.textContent).join(' | '),
    tabs: () => root.findAll((e) => e.tagName === 'WA-TAB'), tabGroup: () => root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0],
    rows: () => (cls(root, 'slots')[0]?.findAll((e) => e.tagName === 'TR') || []),
    act: (word) => cls(cls(root, 'slots')[0], 'slot-acts')[0].findAll((e) => e.tagName === 'BUTTON' && !e.hidden).find((b) => b.textContent.startsWith(word)),
    data: () => g.objectData[obj.key],
    /** A key pressed somewhere in the window. */
    key: (ev) => { for (const f of [...docKeys]) f(ev); return ev; } };
}
/** Move a dial with the keyboard: End (the highest value) or Home (the lowest). */
function press(p, label, key) {
  const k = p.control(label);
  const ev = new Event('keydown', { bubbles: true });
  Object.assign(ev, { key, target: k });
  k.dispatchEvent(ev);
}
const keyEv = (key, more = {}) => ({ key, target: { tagName: 'BODY' }, preventDefault() { this.prevented = true; }, ...more });
const ctrl = (key, more = {}) => keyEv(key, { ctrlKey: true, ...more });
const alt = (key, more = {}) => keyEv(key, { altKey: true, ...more });

// ------------------------------------------------------------ U8 part 4: "Changed only"
test('changed only: the switch shows the cards with a setting that differs, and marks those settings', async () => {
  const p = await mount(patch());
  const sw = () => p.button('Changed only');
  assert.ok(sw(), 'the switch is in the state line');
  assert.equal(sw().disabled, true, 'nothing differs yet');
  assert.equal(sw().getAttribute('aria-pressed'), 'false');
  assert.deepEqual(p.cards(), ['Filter', 'Amp', 'Mod']);
  press(p, 'Cutoff', 'End');
  assert.equal(sw().disabled, false);
  assert.match(sw().title, /^Show only the cards with a setting that differs from the patch as read\.$/);
  assert.deepEqual(p.marked(), ['Cutoff'], 'the mark does not need the switch');
  sw().click();
  await settle(2);
  assert.equal(sw().getAttribute('aria-pressed'), 'true');
  assert.ok(sw().classList.contains('on'));
  assert.equal(sw().title, 'Show all settings again');
  assert.deepEqual(p.cards(), ['Filter'], 'the other cards are left out');
  assert.deepEqual(p.marked(), ['Cutoff'], 'the setting that differs is marked; Resonance of the same card is not');
  assert.equal(p.sent.length, 1, 'the switch sends nothing');
  // a second setting of the card: marked as it is moved
  press(p, 'Resonance', 'End');
  assert.deepEqual(p.marked(), ['Cutoff', 'Resonance']);
  // off again: every card, and the marks stay
  sw().click();
  await settle(2);
  assert.deepEqual(p.cards(), ['Filter', 'Amp', 'Mod']);
  assert.deepEqual(p.marked(), ['Cutoff', 'Resonance']);
  p.view.destroy();
});

test('changed only: a card stays while its control is moved back; Undo and a read work the cards out again', async () => {
  const p = await mount(patch());
  press(p, 'Level', 'End');
  p.button('Changed only').click();
  await settle(2);
  assert.deepEqual(p.cards(), ['Amp']);
  // back to the value as read by hand: the mark goes, the card stays under the hand
  press(p, 'Level', 'Home');
  assert.equal(p.data()[2], 0);
  assert.deepEqual(p.cards(), ['Amp']);
  assert.deepEqual(p.marked(), ['Level'], '0 is not the value as read (30)');
  p.button('Undo').click(); // 127 again
  await settle(2);
  p.button('Undo').click(); // 30: as read
  await settle(2);
  assert.equal(p.data()[2], 30);
  assert.deepEqual(p.cards(), [], 'nothing differs: no card');
  assert.match(p.notice(), /No setting differs from the patch as read\./);
  assert.equal(p.button('Changed only').disabled, false, 'the switch can be set to off');
  // the button of the notice switches it off
  byText(p.root, 'button', 'Show all settings').click();
  await settle(2);
  assert.deepEqual(p.cards(), ['Filter', 'Amp', 'Mod']);
  assert.equal(p.button('Changed only').getAttribute('aria-pressed'), 'false');
  p.view.destroy();
});

test('changed only: with tabs, the switch opens the first tab with a setting that differs and marks the tabs', async () => {
  const p = await mount(tabbed());
  assert.deepEqual(p.cards(), ['Filter']);
  // a change on the Mod tab, then back to the Filter tab
  const pick = (name) => { const ev = new Event('wa-tab-show'); ev.detail = { name }; ev.target = p.tabGroup(); p.tabGroup().dispatchEvent(ev); };
  pick('m');
  await settle(2);
  press(p, 'Rate', 'End');
  pick('f');
  await settle(2);
  assert.deepEqual(p.cards(), ['Filter']);
  p.button('Changed only').click();
  await settle(2);
  assert.equal(p.tabGroup().getAttribute('active'), 'm', 'the tab with the change is shown');
  assert.deepEqual(p.cards(), ['Mod']);
  assert.deepEqual(p.tabs().map((t) => [t.getAttribute('panel'), t.getAttribute('data-differs') !== null]), [['f', false], ['a', false], ['m', true]]);
  // a tab without one says so
  pick('a');
  await settle(2);
  assert.deepEqual(p.cards(), []);
  assert.match(p.notice(), /No setting on this tab differs from the patch as read\. A dot marks the tabs with settings that differ\./);
  // off: every card again; the dot of the tab with the change stays (the marks do not need the switch)
  p.button('Changed only').click();
  await settle(2);
  assert.deepEqual(p.tabs().map((t) => [t.getAttribute('panel'), t.getAttribute('data-differs') !== null]), [['f', false], ['a', false], ['m', true]]);
  assert.deepEqual(p.cards(), ['Amp']);
  p.view.destroy();
});

test('changed only: with Compare on, the settings of the edited version are the ones shown; kept for the session', async () => {
  const p = await mount(patch());
  press(p, 'Rate', 'End');
  p.button('Changed only').click();
  await settle(2);
  p.button('Compare').click();
  await settle(2);
  assert.equal(p.data()[3], 40, 'the sound as read is shown');
  assert.deepEqual(p.cards(), ['Mod']);
  assert.deepEqual(p.marked(), ['Rate']);
  p.button('Compare').click();
  await settle(2);
  // the page opened again in this session of the device: the switch is as it was
  p.view.destroy();
  const again = await mount(p.obj, p.g);
  assert.equal(again.button('Changed only').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(again.cards(), ['Mod']);
  again.view.destroy();
  // a page without steps has no switch
  const plain = await mount(patch({ history: false }));
  assert.equal(plain.state(), null);
  plain.view.destroy();
});

// ------------------------------------------------------------ U10 part 3: the keys
test('keys: Ctrl+Enter sends the whole sound, Ctrl+G reads it; the tooltips name the keys', async () => {
  let reads = 0;
  const p = await mount(patch({ fetch: async () => { reads++; return Uint8Array.from(init().map((v) => v + 1)); } }));
  assert.match(p.head('Get from device').getAttribute('title'), /^Read the patch from the Test \(Ctrl\+G\)$/);
  assert.equal(p.head('Send to device').getAttribute('title'), 'Ctrl+Enter');
  press(p, 'Cutoff', 'End');
  const e = p.key(ctrl('Enter'));
  await settle(2);
  assert.equal(e.prevented, true);
  assert.deepEqual(p.sent.at(-1).slice(0, 3), [0xf0, 0x7d, 127], 'the whole patch went');
  assert.equal(p.sent.length, 2);
  // Cmd on a Mac
  p.key(keyEv('Enter', { metaKey: true }));
  await settle(2);
  assert.equal(p.sent.length, 3);
  // Ctrl+G
  const gk = p.key(ctrl('g'));
  await settle(4);
  assert.equal(gk.prevented, true, 'not the browser\'s Find');
  assert.equal(reads, 1);
  assert.equal(p.data()[0], 11);
  // a key held down does not repeat the send; Shift and AltGr are other keys
  const n = p.sent.length;
  p.key(ctrl('Enter', { repeat: true }));
  for (const ev of [ctrl('Enter', { shiftKey: true }), ctrl('Enter', { altKey: true }), ctrl('g', { altKey: true }), keyEv('Enter'), keyEv('g')]) { p.key(ev); assert.equal(ev.prevented, undefined); }
  await settle(2);
  assert.equal(p.sent.length, n);
  assert.equal(reads, 1);
  p.view.destroy();
  assert.equal(docKeys.length, 0, 'the keys go with the page');
  // a send with a title of its own keeps it
  const t = await mount(patch({ sendAll: { label: 'Send', title: 'Sends the patch to the edit buffer.', build: (d) => [[0xf0, ...d, 0xf7]] } }));
  assert.equal(t.head('Send').getAttribute('title'), 'Sends the patch to the edit buffer. (Ctrl+Enter)');
  t.view.destroy();
});

test('keys: what a button asks, the key asks; a button that is disabled or not there leaves the key without effect', async () => {
  // a send that writes memory asks first
  const p = await mount(patch({ sendAll: { label: 'Write', question: () => 'This replaces program 1.', build: (d) => [[0xf0, ...d, 0xf7]] } }));
  p.key(ctrl('Enter'));
  await settle(2);
  assert.ok(openDialog(), 'the question of the button');
  // a dialog over the page takes the keys
  const under = p.key(ctrl('Enter'));
  assert.equal(under.prevented, undefined);
  await answer('Cancel');
  assert.equal(p.sent.length, 0, 'nothing went');
  p.key(ctrl('Enter'));
  await answer('Write');
  assert.equal(p.sent.length, 1);
  p.view.destroy();
  // a connection that cannot carry the send: the button is disabled, the key does nothing
  const q = await mount(patch({ needs: 'sysex', fetch: async () => init() }), { can: () => false, cannot: () => 'Not available over DIN: this needs USB.' });
  assert.equal(q.head('Send to device').disabled, true);
  assert.equal(q.head('Get from device').disabled, true);
  const e1 = q.key(ctrl('Enter')), e2 = q.key(ctrl('g'));
  await settle(2);
  assert.deepEqual([e1.prevented, e2.prevented], [true, true]);
  assert.equal(q.sent.length, 0);
  q.view.destroy();
  // no whole send and no read on this page: Ctrl+Enter is left alone, Ctrl+G and Ctrl+S never reach the browser
  const r = await mount(patch({ sendAll: undefined }));
  assert.equal(r.key(ctrl('Enter')).prevented, undefined);
  assert.equal(r.key(ctrl('g')).prevented, true);
  assert.equal(r.key(ctrl('s')).prevented, true);
  assert.equal(r.key(ctrl('S')).prevented, true, 'caps lock');
  assert.equal(r.sent.length, 0);
  r.view.destroy();
});

test('keys: what is typed in a text box is set before the send', async () => {
  const p = await mount(patch());
  let blurred = 0;
  const box = { tagName: 'INPUT', type: 'text', blur() { blurred++; } };
  p.key(ctrl('Enter', { target: box }));
  await settle(2);
  assert.equal(blurred, 1);
  assert.equal(p.sent.length, 1);
  // undo stays the text box's own
  const z = p.key(ctrl('z', { target: box }));
  assert.equal(z.prevented, undefined);
  p.view.destroy();
});

test('keys: Ctrl+S stores in the slot, and asks as the button does', async () => {
  const log = [];
  const p = await mount(slotted(log));
  assert.equal(p.act('Store').disabled, true, 'no slot yet');
  assert.equal(p.key(ctrl('s')).prevented, true);
  await settle(2);
  assert.equal(openDialog(), null, 'a disabled Store: nothing');
  p.rows()[2].click();
  await settle(2);
  assert.match(p.act('Store').getAttribute('title') || '', /Ctrl\+S/);
  p.key(ctrl('s'));
  await settle(2);
  assert.match(openDialog().textContent, /Store the editor contents into A3\?/);
  await answer('Cancel');
  assert.deepEqual(log.filter((x) => x[0] === 'store'), []);
  p.key(ctrl('s'));
  await answer('Store');
  assert.deepEqual(log.filter((x) => x[0] === 'store'), [['store', 2]]);
  p.view.destroy();
});

test('keys: Alt+Left and Alt+Right go through the tabs; a text box and a list keep their own keys', async () => {
  const p = await mount(tabbed());
  assert.match(p.tabGroup().getAttribute('title'), /Alt\+Left, Alt\+Right: the one before, the next one$/);
  assert.equal(p.tabGroup().getAttribute('active'), 'f');
  const r = p.key(alt('ArrowRight'));
  await settle(2);
  assert.equal(r.prevented, true, 'not the browser\'s Forward');
  assert.equal(p.tabGroup().getAttribute('active'), 'a');
  assert.deepEqual(p.cards(), ['Amp']);
  p.key(alt('ArrowRight'));
  await settle(2);
  const end = p.key(alt('ArrowRight')); // the last tab: nothing more, and the browser does not go on either
  await settle(2);
  assert.equal(p.tabGroup().getAttribute('active'), 'm');
  assert.equal(end.prevented, true);
  p.key(alt('ArrowLeft'));
  await settle(2);
  assert.equal(p.tabGroup().getAttribute('active'), 'a');
  assert.equal(p.g.viewState.patch.section, 'a', 'a pick of the person: kept as one');
  // not from a text box (Option+arrows move by words on a Mac), not from a list, not with Ctrl or Shift
  for (const ev of [alt('ArrowLeft', { target: { tagName: 'INPUT', type: 'text' } }), alt('ArrowLeft', { target: { tagName: 'SELECT' } }), alt('ArrowLeft', { ctrlKey: true }), alt('ArrowLeft', { shiftKey: true }), keyEv('ArrowLeft')]) {
    p.key(ev);
    assert.equal(ev.prevented, undefined);
  }
  await settle(2);
  assert.equal(p.tabGroup().getAttribute('active'), 'a');
  p.view.destroy();
  // a page without tabs leaves the keys to the browser
  const q = await mount(patch());
  assert.equal(q.key(alt('ArrowLeft')).prevented, undefined);
  assert.equal(q.key(alt('ArrowUp')).prevented, undefined, 'and without a slot list, these too');
  q.view.destroy();
});

test('keys: Alt+Down and Alt+Up go through the slot list from anywhere on the page', async () => {
  const log = [];
  const p = await mount(slotted(log));
  const selected = () => p.rows().findIndex((r) => r.getAttribute('aria-selected') === 'true');
  assert.equal(selected(), -1);
  assert.match(cls(p.root, 'slot-keys')[0].getAttribute('title'), /^Alt\+Up, Alt\+Down: the slot before, the next slot, from anywhere on the page$/);
  const d = p.key(alt('ArrowDown'));
  await settle(2);
  assert.equal(d.prevented, true);
  assert.equal(selected(), 0);
  p.key(alt('ArrowDown'));
  p.key(alt('ArrowDown'));
  await settle(2);
  assert.equal(selected(), 2);
  p.key(alt('ArrowUp'));
  await settle(2);
  assert.equal(selected(), 1);
  for (let i = 0; i < 9; i++) p.key(alt('ArrowDown'));
  await settle(2);
  assert.equal(selected(), 5, 'the last slot: it stays there');
  assert.deepEqual(log, [], 'a selection reads and sends nothing (Play on select is off)');
  // a list keeps Alt+Down: it opens with it
  const own = p.key(alt('ArrowDown', { target: { tagName: 'SELECT' } }));
  assert.equal(own.prevented, undefined);
  p.view.destroy();
});

test('settings: the keys are in one list, and the kept sounds can be removed there', async () => {
  const { keptCount, clearKept, keepEdits } = await import('../js/devices/generic/kept.js');
  const { editState, noteChange } = await import('../js/devices/generic/edits.js');
  const src = (await import('node:fs')).readFileSync(new URL('../js/shell/settings-view.js', import.meta.url), 'utf8');
  for (const k of ['+Z`', '+Y`', '+Shift+Z`', '+Enter`', '+G`', '+S`', '+Left`', '+Right`', '+Up`', '+Down`', '+F`', "'F6'"]) assert.ok(src.includes(k), `the list names ${k}`);
  assert.match(src, /cardTitle\('list-ul', 'Keys'\)/);
  // every key of the page's handler is in the list, and no other
  const ed = (await import('node:fs')).readFileSync(new URL('../js/devices/generic/views/editor.js', import.meta.url), 'utf8');
  const handler = ed.slice(ed.indexOf('function stateKey(ev)'), ed.indexOf('// ------------------------------------------------------------ files'));
  for (const k of ["'z'", "'y'", "'enter'", "'s'", "'g'", "'arrowleft'", "'arrowright'", "'arrowup'", "'arrowdown'", "'f'"]) assert.ok(handler.includes(k), `the handler takes ${k}`);
  assert.ok(!/'k'/.test(handler), 'Ctrl+K waits for the search (U7)');
  // the count and the removal
  kept.clear();
  assert.deepEqual(keptCount(), { sounds: 0, devices: 0 });
  const obj = patch();
  const g = { entry: { id: 'count-synth' }, def: { objects: [obj] }, objectData: { patch: init() }, unitHolds: new Set(['patch']) };
  const E = editState(g, obj, g.objectData.patch);
  g.objectData.patch[0] = 99; noteChange(E, g.objectData.patch, 'cut', true);
  keepEdits(g, 1000);
  assert.deepEqual(keptCount(), { sounds: 1, devices: 1 });
  assert.deepEqual(keptCount(true), { sounds: 0, devices: 0 }, 'demo mode has its own');
  clearKept();
  assert.deepEqual(keptCount(), { sounds: 0, devices: 0 });
  assert.equal([...kept.keys()].filter((k) => k.startsWith('midimaster.kept')).length, 0);
});

test('styles: a narrow page keeps the title whole; a marked tab keeps its width; no notice repeats the chip', async () => {
  const fs = await import('node:fs');
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const css = read('../css/app.css');
  // the page head: a rule of the page column (main is the container), so the sidebar and the dock count too
  assert.match(css, /\nmain \{[^}]*container-type: inline-size/, 'the page column is the container');
  const at = css.indexOf('@container (max-width: 700px) {');
  assert.ok(at > css.indexOf('\n.obj-actions {'), 'after the rules it changes');
  const block = css.slice(at, css.indexOf('\n}', at));
  assert.match(block, /\.obj-head \{ flex-wrap: wrap; \}/, 'the title is not cut beside the buttons');
  assert.match(block, /\.obj-actions \{ flex: 1 1 100%; justify-content: flex-start; \}/, 'the buttons take the lines under it, from the left');
  assert.match(block, /\.obj-head > \.name-field \.name-input \{ min-width: 0; max-width: 100%; \}/, 'a name box never wider than the page');
  // the dot of a tab is in the tab's own padding: the tabs do not move when the marks come and go
  assert.match(css, /\nwa-tab\[data-differs\]::part\(base\)::after \{[^}]*width: 6px;[^}]*margin: 0 -12px 0 6px; \}/);
  // the state chip says "changed, not sent / not stored": a definition does not say it a second time
  const vast = read('../js/devices/defs/kurzweil-vast-def.js');
  assert.doesNotMatch(vast, /Changed only here until you store it/);
  assert.match(vast, /: \{ notLive: true \}\)/, 'the objects that are not live stay so');
});
