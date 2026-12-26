// Polish, UI stage 4 (intdocs/polish/PROGRESS.md), steps d to g: the page frame of an editor page.
//  - The state of a value (UI report entry 11): a setting that differs from the sound as read carries its mark on
//    every page, a dial and a fader show the value it had as a tick, the tab that holds it has a dot, and a page of
//    default values of a sound that can be read is drawn grey.
//  - Long pages (UX report U8, parts 2 and 3): a card folds to its title (kept per device and object), and a page
//    of more than six cards gets the row "On this page".
//  - Empty, waiting and wrong-field states (UI report entry 13): core/ui/states.js, the SysEx console's field, the
//    page body while a read runs.
//  - Lists and tables as quiet rows (UI report entry 4, parts 3 to 7): the style sheet.
//  - Ctrl+F goes to the filter of the slot list (UX report U4), and needsConnection() is the one answer of a
//    definition to "not connected" (UX report U9 part 5).
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { installFakeDom, settle, byText, openDialog } from './helpers/fakedom.js';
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
  // (what the page asks for: one class, or the first thing in a card that takes the focus)
  P.querySelectorAll = function all(sel) {
    if (sel.startsWith('[tabindex]')) return this.findAll((e) => e.getAttribute('tabindex') !== null || /^(SELECT|INPUT|BUTTON)$/.test(e.tagName));
    const c = sel.replace(/^\./, '');
    return this.findAll((e) => e.classList.contains(c));
  };
  P.querySelector = function first(sel) { return this.querySelectorAll(sel)[0] || null; };
  P.matches = function matches() { return false; };
});
after(() => {
  restore();
  if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
});

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const svgCls = (root, c) => root.findAll((e) => e.getAttribute('class') === c); // (a drawing's parts carry their class as an attribute)
const SIZE = 16;
const init = () => { const d = new Uint8Array(SIZE); d.set([10, 20, 30, 40]); return d; };
const dial = (key, label, group, offset, more = {}) => ({ key, label, group, offset, min: 0, max: 127, send: (v) => [[0xb0, 70 + offset, v]], ...more });
/** A live patch with three cards. more: changes to it. */
function patch(more = {}) {
  return {
    key: 'patch', label: 'Patch', size: SIZE, init, name: () => 'Warm Pad', fetch: async () => init(),
    params: [dial('cut', 'Cutoff', 'Filter', 0), dial('res', 'Resonance', 'Filter', 1), dial('lvl', 'Level', 'Amp', 2), dial('rate', 'Rate', 'Mod', 3)],
    sendAll: { label: 'Send to device', build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] },
    ...more,
  };
}
/** The same settings on three tabs. */
const tabbed = () => patch({
  sections: [{ key: 'f', label: 'Filter' }, { key: 'a', label: 'Amp' }, { key: 'm', label: 'Mod' }],
  params: [dial('cut', 'Cutoff', 'Filter', 0, { section: 'f' }), dial('res', 'Resonance', 'Filter', 1, { section: 'f' }), dial('lvl', 'Level', 'Amp', 2, { section: 'a' }), dial('rate', 'Rate', 'Mod', 3, { section: 'm' })],
});
/** A page of n cards with one dial each. */
const many = (n) => patch({ size: 32, init: () => new Uint8Array(32), params: Array.from({ length: n }, (_, i) => dial(`p${i}`, `Dial ${i + 1}`, `Card ${i + 1}`, i)) });

/** The editor page of `obj`. on: more for the device context. */
async function mount(obj, on = {}, { loaded = true } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const g = new Emitter();
  const sent = [];
  const saved = []; // what the page asked the device's settings to keep
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'frame-synth', maker: 'Maker', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { [obj.key]: obj.init() }, slotNames: { [obj.key]: new Map(['Piano 1', 'Piano 2', 'E.Piano'].map((n, i) => [`0:${i}`, n])) },
    loadedKeys: new Set(loaded ? [obj.key] : []), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: obj.key, label: obj.label }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: () => {}, shell: {}, settings: { value: { midi: { bytesPerSecond: 31250 } } }, device: { value: { views: {} }, update: (p) => saved.push(p) } },
    error: GenericContext.prototype.error, sent,
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData: GenericContext.prototype.setObjectData, setParam: GenericContext.prototype.setParam,
  }, on);
  if (loaded) (g.unitHolds = new Set()).add(obj.key);
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const card = (name) => cls(root, 'card').find((c) => c.getAttribute('data-card') === name) || null;
  return { g, obj, sent, saved, root, view, card,
    cards: () => cls(root, 'card').map((c) => c.getAttribute('data-card')).filter(Boolean),
    folded: () => cls(root, 'card').filter((c) => c.classList.contains('folded')).map((c) => c.getAttribute('data-card')),
    foldBtn: (name) => cls(card(name), 'fold-btn')[0],
    title: (name) => card(name).findAll((e) => e.tagName === 'H2')[0],
    control: (label) => root.findAll((e) => (e.classList.contains('knob') || e.classList.contains('pfield')) && e.textContent.includes(label))[0],
    marked: () => cls(root, 'differs').map((e) => e.textContent.replace(/\d+$/, '').trim()),
    ticks: () => svgCls(root, 'k-base').length,
    tabs: () => root.findAll((e) => e.tagName === 'WA-TAB').map((t) => [t.getAttribute('panel'), t.getAttribute('data-differs') !== null]),
    tabGroup: () => root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0],
    chip: () => cls(root, 'state-chip')[0]?.textContent,
    button: (label) => byText(root, 'button', label),
    grey: () => root.findAll((e) => e.getAttribute('data-unread') !== null).length,
    busy: () => root.findAll((e) => e.getAttribute('data-busy') !== null).length,
    index: () => cls(root, 'page-index')[0] || null,
    key: (ev) => { for (const f of [...docKeys]) f(ev); return ev; },
    links: () => cls(root, 'index-link') };
}
function press(p, label, key) {
  const k = p.control(label);
  const ev = new Event('keydown', { bubbles: true });
  Object.assign(ev, { key, target: k });
  k.dispatchEvent(ev);
}
const keyOn = (el, key) => { const ev = new Event('keydown', { bubbles: true }); ev.key = key; el.dispatchEvent(ev); return ev; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------ the state of a value (entry 11)
test('value state: a setting that differs from the sound as read is marked on every page, with the value it had', async () => {
  const p = await mount(patch());
  assert.deepEqual(p.marked(), [], 'as read: no mark');
  assert.equal(p.ticks(), 0, 'and no tick: a page of dials does not pay for them');
  press(p, 'Cutoff', 'End');
  assert.deepEqual(p.marked(), ['Cutoff'], 'the mark needs no switch');
  assert.equal(p.ticks(), 1, 'the dial shows where it was');
  const tick = svgCls(p.control('Cutoff'), 'k-base')[0];
  // 10 of 127 on an arc from 135 to 405 degrees, across the track (radius 15.5 to 22.5 about 23, 23)
  const a = Math.PI * 0.75 + Math.PI * 1.5 * (10 / 127);
  assert.equal(tick.getAttribute('x1'), (23 + 15.5 * Math.cos(a)).toFixed(2));
  assert.equal(tick.getAttribute('y2'), (23 + 22.5 * Math.sin(a)).toFixed(2));
  // a second one; the first back at its value by hand: its mark and tick go
  press(p, 'Level', 'End');
  assert.deepEqual(p.marked(), ['Cutoff', 'Level']);
  press(p, 'Cutoff', 'Home'); // 0: not the value as read
  assert.deepEqual(p.marked(), ['Cutoff', 'Level']);
  // undo brings the sound back step by step: the page is drawn again with the marks that are left
  p.button('Undo').click();
  await settle(2);
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual(p.marked(), ['Cutoff'], 'Level is as read again');
  assert.equal(p.ticks(), 1);
  p.button('Undo').click();
  await settle(2);
  assert.deepEqual(p.marked(), []);
  assert.equal(p.ticks(), 0);
  assert.equal(p.chip(), 'As read');
  // the marks send nothing
  assert.ok(p.sent.every((m) => m[0] === 0xb0), 'only the settings\' own messages went');
  p.view.destroy();
});

test('value state: the tab with a changed setting gets its dot at once, and loses it with the last change', async () => {
  const p = await mount(tabbed());
  assert.deepEqual(p.tabs(), [['f', false], ['a', false], ['m', false]]);
  press(p, 'Cutoff', 'End');
  assert.deepEqual(p.tabs(), [['f', true], ['a', false], ['m', false]], 'without the page drawn again');
  press(p, 'Resonance', 'End');
  press(p, 'Cutoff', 'Home');
  assert.deepEqual(p.tabs(), [['f', true], ['a', false], ['m', false]]);
  // another tab: the dot stays on the first
  const ev = new Event('wa-tab-show'); ev.detail = { name: 'a' }; ev.target = p.tabGroup(); p.tabGroup().dispatchEvent(ev);
  await settle(2);
  assert.deepEqual(p.cards(), ['Amp']);
  assert.deepEqual(p.tabs(), [['f', true], ['a', false], ['m', false]]);
  assert.deepEqual(p.marked(), [], 'nothing on this tab differs');
  p.view.destroy();
});

test('value state: default values of a sound that can be read are drawn grey until a read or a change', async () => {
  const p = await mount(patch(), {}, { loaded: false });
  assert.equal(p.chip(), 'Not read: default values');
  assert.equal(p.grey(), 1, 'the page body carries the mark (an attribute: the element has no class)');
  press(p, 'Cutoff', 'End');
  assert.equal(p.grey(), 0, 'a change: the person builds a sound');
  p.view.destroy();
  // a sound that cannot be read is never "not read"
  const q = await mount(patch({ fetch: undefined }), {}, { loaded: false });
  assert.equal(q.chip(), 'Default values');
  assert.equal(q.grey(), 0);
  q.view.destroy();
  // read: the normal look
  const r = await mount(patch());
  assert.equal(r.grey(), 0);
  r.view.destroy();
});

test('controls: a dial and a fader show the value the sound had as a tick, made only when asked for', async () => {
  const { knob, fader } = await import('../js/core/ui/controls.js');
  const k = knob({ label: 'Cutoff', min: 0, max: 100, value: 80 });
  assert.equal(svgCls(k, 'k-base').length, 0);
  k.setBase(50);
  const tick = svgCls(k, 'k-base')[0];
  assert.ok(tick, 'a line across the track');
  assert.equal(tick.getAttribute('x1'), '23.00', 'half way: straight up');
  assert.equal(tick.getAttribute('y1'), '7.50');
  assert.equal(tick.getAttribute('y2'), '0.50');
  k.setBase(0);
  assert.equal(svgCls(k, 'k-base').length, 1, 'the same line moves');
  assert.notEqual(tick.getAttribute('x1'), '23.00');
  k.setBase(null);
  assert.equal(svgCls(k, 'k-base').length, 0);
  k.setBase('x'); // not a number: no tick
  assert.equal(svgCls(k, 'k-base').length, 0);
  const f = fader({ label: 'Level', min: 0, max: 100, value: 20 });
  assert.equal(cls(f, 'f-base').length, 0);
  f.setBase(75);
  assert.equal(cls(f, 'f-base')[0].style.bottom, 'calc(75.00% - 1px)');
  assert.equal(cls(f, 'f-base')[0].parentNode, cls(f, 'f-track')[0], 'in the track, under the cap');
  f.setBase(null);
  assert.equal(cls(f, 'f-base').length, 0);
});

// ------------------------------------------------------------ long pages (U8 parts 2 and 3)
test('folding: a click on a card\'s title or arrow folds it; the page keeps it for the device and object', async () => {
  const p = await mount(patch());
  assert.deepEqual(p.cards(), ['Filter', 'Amp', 'Mod']);
  assert.deepEqual(p.folded(), []);
  const b = p.foldBtn('Amp');
  assert.equal(b.tagName, 'BUTTON');
  assert.equal(b.textContent, '', 'no text: the label says it');
  assert.deepEqual([b.getAttribute('aria-expanded'), b.getAttribute('aria-label'), b.getAttribute('title')], ['true', 'Fold Amp', 'Fold this card to its title']);
  b.click();
  assert.deepEqual(p.folded(), ['Amp']);
  assert.deepEqual([b.getAttribute('aria-expanded'), b.getAttribute('aria-label'), b.getAttribute('title')], ['false', 'Open Amp', 'Open this card']);
  assert.deepEqual(p.saved.at(-1), { views: { patch: { folded: ['\nAmp'] } } }, 'kept with the page\'s other view state');
  // the title does the same
  p.title('Filter').click();
  assert.deepEqual(p.folded(), ['Filter', 'Amp']);
  p.title('Filter').click();
  assert.deepEqual(p.folded(), ['Amp']);
  // the controls of a folded card are still there and follow the data
  assert.ok(p.control('Level'), 'built, only not shown');
  // a change on the page draws it again: the card stays folded
  p.g.emit('refresh');
  await settle(2);
  assert.deepEqual(p.folded(), ['Amp']);
  assert.equal(p.sent.length, 0, 'folding sends nothing');
  p.view.destroy();
  // the page opened again in this session: as it was left
  const again = await mount(patch(), { viewState: p.g.viewState });
  assert.deepEqual(again.folded(), ['Amp']);
  again.view.destroy();
  // and in a later session, from the device's stored views; a tab has its own cards
  const later = await mount(tabbed(), { host: { error: () => {}, shell: {}, settings: { value: { midi: { bytesPerSecond: 31250 } } }, device: { value: { views: { patch: { folded: ['f\nFilter', 'a\nFilter'] } } }, update() {} } } });
  assert.deepEqual(later.cards(), ['Filter']);
  assert.deepEqual(later.folded(), ['Filter']);
  later.view.destroy();
});

test('on this page: more than six cards get a row of links; a link opens a folded card and takes the focus there', async () => {
  const six = await mount(many(6));
  assert.equal(six.index(), null, 'six cards: no row');
  six.view.destroy();
  const p = await mount(many(8));
  const nav = p.index();
  assert.ok(nav, 'eight cards: the row');
  assert.equal(nav.tagName, 'NAV');
  assert.equal(nav.getAttribute('aria-label'), 'On this page');
  assert.equal(nav.parentNode.classList.contains('obj-bar'), true, 'under the tabs, where it stays in view');
  assert.equal(cls(nav, 'index-label')[0].textContent, 'On this page');
  assert.deepEqual(p.links().map((a) => a.textContent), ['Card 1', 'Card 2', 'Card 3', 'Card 4', 'Card 5', 'Card 6', 'Card 7', 'Card 8']);
  assert.ok(p.links().every((a) => a.tagName === 'A' && a.getAttribute('role') === 'link'), 'links, not buttons: nothing else on the page is found by a card\'s name');
  // one Tab stop: Left and Right move along the row
  assert.deepEqual(p.links().map((a) => a.getAttribute('tabindex')), ['0', '-1', '-1', '-1', '-1', '-1', '-1', '-1']);
  const e = keyOn(p.links()[0], 'ArrowRight');
  assert.equal(e.defaultPrevented, true);
  assert.equal(document.activeElement, p.links()[1]);
  assert.deepEqual(p.links().slice(0, 3).map((a) => a.getAttribute('tabindex')), ['-1', '0', '-1']);
  keyOn(p.links()[1], 'End');
  assert.equal(document.activeElement, p.links()[7]);
  assert.equal(keyOn(p.links()[7], 'ArrowRight').defaultPrevented, false, 'the last one: the key is left alone');
  // a folded card: its link opens it and puts the focus on its first control
  p.foldBtn('Card 3').click();
  assert.deepEqual(p.folded(), ['Card 3']);
  p.links()[2].click();
  assert.deepEqual(p.folded(), []);
  assert.equal(document.activeElement, p.control('Dial 3'));
  keyOn(p.links()[4], 'Enter');
  assert.equal(document.activeElement, p.control('Dial 5'));
  // Fold all, Unfold all
  p.button('Fold all').click();
  assert.equal(p.folded().length, 8);
  assert.equal(p.saved.at(-1).views.patch.folded.length, 8);
  assert.equal(p.button('Unfold all').textContent, 'Unfold all');
  p.button('Unfold all').click();
  assert.deepEqual(p.folded(), []);
  assert.deepEqual(p.saved.at(-1), { views: { patch: { folded: [] } } });
  // the page drawn again: the same row, the links of the new cards
  p.g.emit('refresh');
  await settle(2);
  assert.equal(p.index(), nav);
  assert.equal(p.links().length, 8);
  p.links()[7].click();
  assert.equal(document.activeElement, p.control('Dial 8'));
  p.view.destroy();
});

// ------------------------------------------------------------ empty, waiting and wrong-field states (entry 13)
test('states: an empty place has an icon, a title, one line and at most one button', async () => {
  const { emptyState } = await import('../js/core/ui/states.js');
  let ran = 0;
  const el = emptyState({ icon: 'inbox', title: 'The library is empty', text: 'Import files to start.', action: { label: 'Import files...', run: () => { ran++; } } });
  assert.ok(el.classList.contains('empty') && el.classList.contains('empty-state'), 'the class such places had before stays');
  assert.deepEqual(el.childNodes.map((c) => c.tagName), ['WA-ICON', 'DIV', 'DIV', 'BUTTON']);
  assert.equal(el.childNodes[0].getAttribute('name'), 'inbox');
  assert.equal(cls(el, 'empty-title')[0].textContent, 'The library is empty');
  assert.equal(cls(el, 'empty-text')[0].textContent, 'Import files to start.');
  const b = byText(el, 'button', 'Import files...');
  assert.equal(b.classList.contains('primary'), false, 'neutral, unless it is the page\'s main action');
  b.click();
  assert.equal(ran, 1);
  // the least: a title alone
  const bare = emptyState({ title: 'No device matches' });
  assert.deepEqual(bare.childNodes.map((c) => c.tagName), ['DIV']);
  assert.equal(emptyState({ title: 'X', action: { label: 'Go', primary: true, run() {} } }).childNodes[1].classList.contains('primary'), true);
});

test('states: a block that waits shows nothing for 300 ms, then the bar, then after 2 s what it waits for', async (t) => {
  const { busyBlock } = await import('../js/core/ui/states.js');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const el = document.createElement('div');
  el.append(document.createElement('p'));
  let stopped = 0;
  const w = busyBlock(el, 'Reading programs', { stop: () => { stopped++; } });
  t.mock.timers.tick(299);
  assert.equal(el.getAttribute('data-busy'), null, 'a short wait shows nothing');
  t.mock.timers.tick(1);
  assert.equal(el.getAttribute('data-busy'), '');
  assert.equal(el.getAttribute('aria-busy'), 'true');
  assert.equal(cls(el, 'busy-label').length, 0);
  w.set('Reading programs 37 / 100');
  t.mock.timers.tick(1700);
  const line = cls(el, 'busy-label')[0];
  assert.ok(line, 'after 2 s the block says what it waits for');
  assert.equal(line.childNodes[0].textContent, 'Reading programs 37 / 100');
  w.set('Reading programs 38 / 100');
  assert.equal(line.childNodes[0].textContent, 'Reading programs 38 / 100');
  byText(line, 'button', 'Stop').click();
  assert.equal(stopped, 1);
  w.done();
  assert.deepEqual([el.getAttribute('data-busy'), el.getAttribute('aria-busy'), cls(el, 'busy-label').length], [null, null, 0]);
  assert.equal(el.childNodes.length, 1, 'only what was there before');
  w.done(); // twice is fine
  // over before 300 ms: nothing ever shows
  const quick = busyBlock(el, 'Reading');
  t.mock.timers.tick(100);
  quick.done();
  t.mock.timers.tick(5000);
  assert.equal(el.getAttribute('data-busy'), null);
  assert.equal(cls(el, 'busy-label').length, 0);
  // a second block on the same element ends the first
  const a = busyBlock(el, 'One');
  const b2 = busyBlock(el, 'Two');
  t.mock.timers.tick(2500);
  assert.deepEqual(cls(el, 'busy-label').map((x) => x.textContent), ['Two']);
  a.done();
  assert.equal(el.getAttribute('data-busy'), '', 'the first one\'s end does not touch the second');
  b2.done();
  assert.equal(el.getAttribute('data-busy'), null);
  // nothing to mark: calls that do nothing
  busyBlock(null).done();
});

test('states: the page body waits while a read of the page runs', async () => {
  let give;
  const p = await mount(patch({ fetch: () => new Promise((r) => { give = r; }) }), {}, { loaded: false });
  p.button('Get from device').click();
  await settle(2);
  assert.equal(p.busy(), 0, 'not at once');
  await wait(340);
  assert.equal(p.busy(), 1, 'the body is dimmed while the unit answers');
  give(Uint8Array.from(init().map((v) => v + 1)));
  await settle(4);
  assert.equal(p.busy(), 0);
  assert.equal(p.chip(), 'As read');
  // a read that fails ends the wait too
  let fail;
  const q = await mount(patch({ fetch: () => new Promise((_, no) => { fail = no; }) }), {}, { loaded: false });
  q.button('Get from device').click();
  await wait(340);
  assert.equal(q.busy(), 1);
  fail(new Error('No reply from the Test.'));
  await settle(4);
  assert.equal(q.busy(), 0);
  q.view.destroy();
  p.view.destroy();
});

test('states: Edit on a slot dims the page body while the slot is read', async () => {
  let give;
  const p = await mount(patch({ slots: { banks: [[0, 'Bank', 3]], count: 3, fetch: () => new Promise((r) => { give = r; }), store: () => [] } }));
  const row = p.root.findAll((e) => e.classList.contains('tr') || e.getAttribute('role') === 'row')[0];
  assert.ok(row, 'a slot row');
  row.click();
  await settle(1);
  p.root.findAll((e) => e.tagName === 'BUTTON' && /^Edit/.test(e.textContent.trim()))[0].click();
  await wait(340);
  assert.equal(p.busy(), 1);
  give(init());
  await settle(4);
  assert.equal(p.busy(), 0);
  p.view.destroy();
});

test('states: a field with wrong text says so under it; the SysEx console checks every byte', async () => {
  const { fieldError } = await import('../js/core/ui/states.js');
  const inp = document.createElement('input'), line = document.createElement('div');
  line.hidden = true;
  fieldError(inp, line, 'Not a number.');
  assert.ok(inp.classList.contains('invalid'));
  assert.equal(inp.getAttribute('aria-invalid'), 'true');
  assert.equal(line.hidden, false);
  assert.deepEqual(line.childNodes.map((c) => c.tagName), ['WA-ICON', 'SPAN']);
  assert.equal(line.textContent, 'Not a number.');
  fieldError(inp, line, null);
  assert.deepEqual([inp.classList.contains('invalid'), inp.getAttribute('aria-invalid'), line.hidden, line.childNodes.length], [false, null, true, 0]);
  // the console
  const { consoleView } = await import('../js/devices/generic/views/console.js');
  const sent = [], errors = [];
  const g = { def: {}, ctx: { deviceId: 0 }, entry: { model: 'Test' }, host: { shell: {} }, error: (e) => errors.push(String(e.message)), transport: { on: () => () => {} },
    client: { send: async (b) => { sent.push([...b]); }, sendNow: (b) => sent.push([...b]) } };
  const root = document.createElement('div');
  const view = consoleView(root, g);
  const box = root.findAll((e) => e.tagName === 'INPUT')[0], wrong = cls(root, 'field-error')[0];
  assert.equal(wrong.hidden, true);
  const send = byText(root, 'button', 'Send');
  box.value = 'F0 42 ZZ';
  send.click();
  await settle(1);
  assert.equal(sent.length, 0, 'nothing goes out');
  assert.ok(box.classList.contains('invalid'));
  assert.match(wrong.textContent, /^"ZZ" is not a hex byte\. Write each byte as two characters, 0 to 9 and A to F, with a space between bytes\.$/);
  assert.equal(errors.length, 0, 'said at the field, not in the corner');
  // a byte with a wrong character at its end was sent as its first digit before
  box.value = 'F0 4Z F7';
  send.click();
  assert.equal(sent.length, 0);
  assert.match(wrong.textContent, /^"4Z" is not a hex byte/);
  box.value = 'F07E';
  send.click();
  assert.match(wrong.textContent, /^"F07E" is not a hex byte/);
  // typing takes the line away
  box.value = '0xF0 7E 7F 06 01 F7'; // ("0x" is taken as well)
  box.dispatchEvent(new Event('input'));
  assert.deepEqual([box.classList.contains('invalid'), wrong.hidden], [false, true]);
  send.click();
  await settle(1);
  assert.deepEqual(sent, [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]);
  // nothing typed
  box.value = '  ';
  send.click();
  assert.match(wrong.textContent, /^Type the bytes to send, in hex, with a space between bytes\.$/);
  assert.equal(sent.length, 1);
  // commas and single digits are bytes too, as before
  box.value = 'c0,5';
  send.click();
  await settle(1);
  assert.deepEqual(sent[1], [0xc0, 5]);
  view.destroy();
});

// ------------------------------------------------------------ Ctrl+F, needsConnection
test('keys: Ctrl+F puts the focus into the filter of the slot list; a page without a list keeps the browser\'s Find', async () => {
  const ctrl = (key, more = {}) => ({ key, ctrlKey: true, preventDefault() { this.prevented = true; }, ...more });
  const slots = { label: 'Patches', banks: [[0, 'A']], count: 16, slotLabel: (bank, i) => `A${i + 1}`, recall: (bank, i) => [[0xc0, i]], fetch: async () => init() };
  const p = await mount(patch({ slots }));
  const box = cls(p.root, 'slot-filter')[0];
  assert.ok(box);
  assert.equal(box.hidden, false, 'sixteen slots: the list has a filter');
  assert.match(box.getAttribute('title'), /^Show only the slots whose number or name has these words \(Ctrl\+F\)$/);
  let selected = 0;
  box.select = () => { selected++; };
  const e = p.key(ctrl('f'));
  assert.equal(e.prevented, true, 'not the browser\'s Find');
  assert.equal(document.activeElement, box);
  assert.equal(selected, 1, 'what was typed before is selected: the next letters replace it');
  assert.equal(p.key(ctrl('F')).prevented, true, 'caps lock');
  assert.equal(p.key(ctrl('f', { shiftKey: true })).prevented, undefined, 'Ctrl+Shift+F is another key');
  assert.equal(p.key(ctrl('f', { altKey: true })).prevented, undefined);
  assert.equal(p.sent.length, 0);
  p.view.destroy();
  const q = await mount(patch());
  assert.equal(q.key(ctrl('f')).prevented, undefined, 'no list: the key is left alone');
  q.view.destroy();
  // a short list has no filter: the key is left alone there too
  const r = await mount(patch({ slots: { ...slots, count: 3 } }));
  assert.equal(cls(r.root, 'slot-filter')[0].hidden, true);
  assert.equal(r.key(ctrl('f')).prevented, undefined);
  r.view.destroy();
});

test('needsConnection: one sentence for "not connected", true for a connected or a demo device', async () => {
  const { needsConnection, objectApi } = await import('../js/devices/generic/objects.js');
  const said = () => toasts.childNodes.map((e) => e.textContent);
  while (toasts.childNodes.length) toasts.childNodes[0].remove();
  assert.equal(needsConnection({ connected: true }), true);
  assert.equal(needsConnection({ demo: true }, { both: true }), true, 'a demo device answers');
  assert.equal(needsConnection({ connected: true, transport: { input: {}, output: {} } }, { both: true }), true);
  assert.deepEqual(said(), [], 'nothing is said when it can go on');
  assert.equal(needsConnection({ connected: false }), false);
  assert.equal(needsConnection({ connected: true, transport: { input: null, output: {} } }, { both: true }), false, 'replies need the input too');
  assert.equal(needsConnection(null, { what: 'Samples' }), false);
  assert.deepEqual(said(), ['Select the MIDI ports on the Connect page first.', 'Select both MIDI ports on the Connect page first.', 'Samples: select the MIDI ports on the Connect page first.']);
  assert.ok(toasts.childNodes.every((e) => e.classList.contains('warn')));
  // a definition reaches it through the object's api
  const api = objectApi({ connected: false, objectData: {} }, { key: 'x', init: () => new Uint8Array(1) });
  assert.equal(api.needsConnection(), false);
  assert.equal(objectApi({ connected: true, objectData: {} }, { key: 'x', init: () => new Uint8Array(1) }).needsConnection(), true);
});

// ------------------------------------------------------------ the heads of the other pages (entry 5.1)
test('MIDI channels page: the head has the title and the buttons as an editor page has them', async () => {
  const { multiView } = await import('../js/devices/generic/views/multi.js');
  const obj = patch({ multi: { count: 2, section: () => undefined, columns: [{ label: 'Level', params: ['Level'] }] }, sendAll: { label: 'Send to Test', build: () => [[0xf0, 0x7d, 0xf7]] } });
  const g = new Emitter();
  Object.assign(g, { def: { objects: [obj] }, entry: { id: 'frame-synth', maker: 'Maker', model: 'Test' }, ctx: {}, objectData: { patch: init() }, loadedKeys: new Set(['patch']), loading: new Set(), setBusy() {}, connected: true, slotNames: {}, nav() {}, error() {} });
  const root = document.createElement('div');
  multiView(root, g, {}, obj);
  const head = cls(root, 'obj-head')[0];
  assert.deepEqual(head.childNodes.map((e) => e.tagName), ['H1', 'DIV']);
  assert.ok(head.childNodes[1].classList.contains('obj-actions'), 'the buttons stand at the right, as in an editor');
  const buttons = head.childNodes[1].childNodes;
  assert.deepEqual(buttons.map((b) => b.textContent.trim()), ['Get from device', 'Send to Test', 'Open Patch']);
  assert.deepEqual(buttons.map((b) => b.classList.contains('primary')), [true, false, false], 'one filled button');
  assert.deepEqual(buttons.map((b) => b.findAll((e) => e.tagName === 'WA-ICON')[0]?.getAttribute('name') ?? null), ['download', 'paper-plane', null]);
});

// ------------------------------------------------------------ rows of a card
test('rows: a row of a card with no control to show is left out with its label, and comes back with one', async () => {
  const custom = (d) => ({ hidden: d[0] < 64 });
  const p = await mount(patch({
    params: [dial('cut', 'Cutoff', 'Notes', 0), dial('a1', 'Root', 'Notes', 1, { dynamic: custom }), dial('a2', 'Fifth', 'Notes', 2, { dynamic: custom }), dial('b1', 'Depth', 'Notes', 3)],
    layout: [{ group: 'Notes', rows: [{ label: 'Main', keys: ['cut'] }, { label: 'Harmony one', keys: ['a1', 'a2'] }, { label: '', keys: ['b1', 'a1x'] }] }],
  }));
  const rows = () => cls(p.root, 'row-label').map((e) => e.textContent);
  assert.deepEqual(rows(), ['Main', ''], 'both controls of the row are hidden');
  p.g.setObjectData('patch', Uint8Array.from(p.g.objectData.patch, (v, i) => (i ? v : 100)), {});
  await settle(2);
  assert.deepEqual(rows(), ['Main', 'Harmony one', '']);
  p.g.setObjectData('patch', Uint8Array.from(p.g.objectData.patch, (v, i) => (i ? v : 10)), {});
  await settle(2);
  assert.deepEqual(rows(), ['Main', '']);
});

// ------------------------------------------------------------ the style sheet
test('the style sheet: quiet tables, the list width, the marks, folding, the index, the states', async () => {
  const css = (await readFile(new URL('../css/app.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  // entry 4: the list follows the window; rows of 32 px; fields without a box; the first column stays; ROM is a word
  assert.match(css, /\n\.slots-col \{[^}]*flex: 0 0 var\(--slots-w\);[^}]*--slots-w: clamp\(300px, 24vw, 420px\); \}/);
  assert.match(css, /\n\.slots \{ width: var\(--slots-w\);/);
  assert.match(css, /\ntable\.list:is\(\.multi-table, \.kit-table, \.param-table\) td \{ padding-block: 1\.5px; height: 32px; \}/);
  assert.match(css, /\n:root\[data-density="compact"\] table\.list:is\(\.multi-table, \.kit-table, \.param-table\) td \{ padding-block: 0; height: 26px; \}/);
  assert.match(css, /td :is\(input:not\(\[type=checkbox\], \[type=radio\], \[type=range\], \[type=color\], \[type=file\]\), select\) \{\n  background-color: var\(--panel\); border-color: transparent; border-bottom-color: var\(--control-line\);/);
  assert.match(css, /\n:is\(\.multi-table, \.kit-table\) :is\(th, td\):first-child \{ position: sticky; left: 0; z-index: 1; background: var\(--panel\); box-shadow: 1px 0 0 var\(--line\); \}/);
  assert.match(css, /animation-timeline: scroll\(self inline\);/);
  assert.match(css, /\n@keyframes edge-fade \{ from, 94% \{ --edge-fade: 32px; \} to \{ --edge-fade: 0px; \} \}/);
  assert.match(css, /\n\.multi-num \{[^}]*flex-wrap: nowrap; white-space: nowrap; \}/);
  assert.match(css, /\n:root table\.list td \.badge\.rom \{ color: var\(--muted\); background: none; border-color: transparent;/);
  // entry 11
  assert.match(css, /\n\.knob \.k-base \{ stroke: var\(--text\);/);
  assert.match(css, /\n\.fader \.f-base \{ position: absolute;[^}]*height: 2px;/);
  assert.match(css, /\n\[data-unread\] \.knob \.k-arc \{ stroke: var\(--muted\); \}/);
  assert.match(css, /\n\.differs > :is\(\.k-label, \.p-label, \.f-label\)::after \{ content: ' \\25CF';/);
  // U8
  assert.match(css, /\n\.card\.folded > :not\(\.card-head\) \{ display: none; \}/);
  assert.match(css, /\n\.card:hover > \.card-head > \.fold-btn, \.fold-btn:focus-visible, \.card\.folded \.fold-btn \{ opacity: 1; \}/);
  assert.match(css, /\n\.page-index \.index-links \{[^}]*overflow-x: auto;[^}]*white-space: nowrap; \}/);
  assert.match(css, /\n\.index-link\[aria-current="true"\] \{/);
  // entry 13
  assert.match(css, /\n\.empty-state \{ display: flex; flex-direction: column; align-items: center;[^}]*padding: 32px; \}/);
  assert.match(css, /\n\[data-busy\] > :not\(\.busy-label\) \{ opacity: 0\.6; pointer-events: none;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \[data-busy\]::before \{ animation: none;/);
  assert.match(css, /\n:is\(input, select, textarea\)\.invalid \{ border-color: var\(--bad\); \}/);
  assert.match(css, /\n\.field-error\[hidden\] \{ display: none; \}/);
});
