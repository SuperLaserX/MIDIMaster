// The zones over a keyboard (core/ui/zones.js, keyranges.js zonesOf), velocity ranges as typed numbers, one played key
// for a split point, and one gesture of the pointer as one undo step (history.js hold).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { noteName } from '../js/core/music.js';
import { history } from '../js/devices/generic/history.js';

let restore;
const win = new Emitter(); // what the window hears: pointermove, pointerup
const hadWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
before(() => {
  restore = installFakeDom();
  const toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  const w = globalThis.window ?? {};
  w.addEventListener = (t, f) => win.on(t, f);
  w.removeEventListener = (t, f) => win.off(t, f);
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: w });
});
after(() => { restore(); if (hadWin) Object.defineProperty(globalThis, 'window', hadWin); else delete globalThis.window; });

const key = (label, more = {}) => ({ key: `${more.section ?? ''}${more.group ?? ''}${label}`, label, group: 'Zone', offset: 0, min: 0, max: 127, format: (v) => noteName(v), ...more });
const zone = (i, more = {}) => [key('Bottom Key', { group: `Part ${i + 1}`, offset: 2 * i, ...more }), key('Top Key', { group: `Part ${i + 1}`, offset: 2 * i + 1, ...more })];
const load = () => import('../js/devices/generic/keyranges.js');

test('the zones of an object: its key ranges, named by what tells them apart; an arpeggio and a key track are none', async () => {
  const { zonesOf } = await load();
  const names = (params, sections) => zonesOf({ params, sections, init: () => new Uint8Array(99) }).map((z) => z.name);
  assert.deepEqual(names([...zone(0), ...zone(1)]), ['Part 1', 'Part 2']);
  assert.deepEqual(names([...zone(0, { section: 'a', group: 'Key zone' }), ...zone(1, { section: 'b', group: 'Key zone' })], [{ key: 'a', label: 'Timbre 1' }, { key: 'b', label: 'Timbre 2' }]), ['Timbre 1', 'Timbre 2']);
  assert.deepEqual(names([key('Tone 1 Key range lower'), key('Tone 1 Key range upper'), key('Tone 2 Key range lower'), key('Tone 2 Key range upper')]), ['Tone 1', 'Tone 2']);
  assert.deepEqual(names([...zone(0), ...zone(1, { group: 'Arpeggiator' })]), [], 'one zone is no picture');
  assert.deepEqual(names([...zone(0), ...zone(1), ...zone(2, { group: 'Filter 1' })]), ['Part 1', 'Part 2']);
  assert.deepEqual(zonesOf({ params: [...zone(0), ...zone(1)], zones: false }), []);
});
test('a velocity range: two numbers of 0 or 1 to 127, no fades, no lists', async () => {
  const { isVelocity } = await load();
  const v = (label, more) => ({ key: label, label, group: 'Zone', min: 1, max: 127, ...more });
  assert.equal(isVelocity(v('Lowest velocity'), v('Highest velocity')), true);
  assert.equal(isVelocity(v('Low', { group: 'Velocity' }), v('High', { group: 'Velocity' })), true);
  assert.equal(isVelocity(v('Bottom Velocity', { format: (x) => String(x).padStart(3, '0') }), v('Top Velocity')), true, '001 is a number too');
  assert.equal(isVelocity(v('Velocity fade low'), v('Velocity fade high')), false);
  assert.equal(isVelocity(v('Min', { group: 'Velocity' }), v('Max', { group: 'Velocity' })), true);
  assert.equal(isVelocity(v('Low level'), v('High level')), false);
  assert.equal(isVelocity(v('Low Velocity', { max: 7 }), v('High Velocity', { max: 7 })), false);
});
test('a setting that is one key', async () => {
  const { isOneKey } = await load();
  const is = (label, group = 'Zone') => isOneKey({ label, group });
  assert.deepEqual(['Split Point', 'Root key', 'Original Key', 'Note Number', 'Pad 3 Note number', 'Fixed Note'].map((l) => is(l)), Array(6).fill(true));
  assert.deepEqual(['Coarse tune', 'C# Note', 'Break Point 1', 'Low Key', 'Bias position', 'Step 1 Note 1'].map((l) => is(l)), Array(6).fill(false));
});
test('a key typed as text', async () => {
  const { valueForText } = await load();
  assert.equal(valueForText(key('k', { format: (v) => `${v} (${noteName(v)})` }), 'C#4'), 61, 'a unit that writes "61 (C#4)"');
  assert.deepEqual(['C4', 'c 4', 'Db4', 'C#4', 'H4', ''].map((t) => valueForText(key('k'), t)), [60, 60, 61, 61, null, null]);
});
test('history: what happens while the pointer is down is one step', () => {
  const H = history(), d = (v) => Uint8Array.of(v);
  H.reset(d(0));
  H.hold(true); H.mark(d(0), 'a', 0); H.mark(d(1), 'a', 5000); H.mark(d(2), 'b', 5001); H.hold(false);
  H.hold(true); H.mark(d(3), 'a', 5002); H.hold(false);
  assert.equal(H.undo(d(4))[0], 3);
  assert.equal(H.undo(d(3))[0], 0);
  assert.equal(H.canUndo, false);
});

async function page(params, bytes, more = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const sent = [];
  const obj = { key: 'perf', label: 'Performance', size: 8, init: () => Uint8Array.from(bytes), params, sendParam: (p, v) => [[0xf0, 0x7d, p.offset, v, 0xf7]], ...more };
  const g = new Emitter(), shell = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { perf: obj.init() }, slotNames: {}, host: { shell },
    loadedKeys: new Set(['perf']), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: true,
    client: { on() {}, off() {}, sendNow: (b, o) => sent.push([[...b], o]), send: async (b, o) => { sent.push([[...b], o]); } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }, setSlotName() {},
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const cls = (c) => root.findAll((e) => e.classList.contains(c));
  const press = (el, type, more) => { const ev = new Event(type, { bubbles: true, cancelable: true }); Object.assign(ev, more); el.dispatchEvent(ev); };
  const undo = () => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === 'Undo')[0];
  return { g, shell, root, view, sent, cls, press, undo, bytes: (n = 4) => [...g.objectData.perf.slice(0, n)] };
}
test('an editor page: a row for each zone; the arrow keys, a typed key and a drag move an end; one drag is one undo step', async () => {
  const p = await page([...zone(0), ...zone(1)], [0, 127, 36, 96, 0, 0, 0, 0]);
  assert.deepEqual(p.cls('zone-name').map((e) => e.textContent), ['Part 1', 'Part 2']);
  const high = p.cls('zone-end').filter((e) => e.classList.contains('high'))[1], low = p.cls('zone-end').filter((e) => e.classList.contains('low'))[1];
  assert.equal(high.getAttribute('role'), 'slider');
  assert.equal(high.getAttribute('aria-label'), 'Part 2, highest key');
  assert.equal(high.getAttribute('aria-valuetext'), noteName(96));
  p.press(high, 'keydown', { key: 'ArrowLeft' });
  p.press(low, 'keydown', { key: 'PageUp' });
  assert.deepEqual(p.bytes(), [0, 127, 48, 95]);
  const box = p.cls('zone-key')[2];
  box.value = 'C4'; p.press(box, 'change');
  assert.equal(p.bytes()[2], 60);
  box.value = 'xyz'; p.press(box, 'change');
  assert.equal(p.bytes()[2], 60);
  assert.equal(box.value, noteName(60), 'a text that is no key: the key that is set');
  assert.equal(p.root.findAll((e) => e.tagName === 'SELECT').length >= 4, true, 'the lists of the cards stay');

  const track = p.cls('zone-track')[1];
  track.getBoundingClientRect = () => ({ left: 0, width: 1280, top: 0, right: 1280, bottom: 24, height: 24 });
  const before = p.sent.length, from = p.bytes();
  p.press(high, 'pointerdown', { button: 0, pointerId: 1, clientX: 960 });
  for (const x of [900, 850, 851, 852, 800, 10]) win.emit('pointermove', { pointerId: 1, clientX: x, preventDefault() {} });
  win.emit('pointermove', { pointerId: 2, clientX: 1200, preventDefault() {} }); // another finger
  assert.equal(p.bytes()[3], 60, 'it stops at the lowest key');
  win.emit('pointerup', { pointerId: 1 });
  win.emit('pointermove', { pointerId: 1, clientX: 1200, preventDefault() {} });
  assert.equal(p.bytes()[3], 60);
  assert.equal(p.sent.length - before, 4, 'one message for each key passed (90, 85, 80, 60), each may replace the one that waits');
  assert.ok(p.sent.slice(before).every(([, o]) => /perf:/.test(String(o?.key))), 'keyed as a turned dial is');
  p.undo().click();
  await settle(2);
  assert.deepEqual(p.bytes(), from, 'one step back: before the drag');
  p.view.destroy();
});
test('an editor page: a split point has the button for one played key; velocities are two numbers in one row', async () => {
  const p = await page([key('Split Point'), { key: 'vl', label: 'Lowest velocity', group: 'Zone', offset: 1, min: 1, max: 127 }, { key: 'vh', label: 'Highest velocity', group: 'Zone', offset: 2, min: 1, max: 127 }], [60, 1, 127, 0, 0, 0, 0, 0]);
  assert.equal(p.cls('zone-card').length, 0);
  const [split, vel] = p.cls('range').filter((e) => e.classList.contains('pair'));
  split.findAll((e) => e.classList.contains('range-keys'))[0].click();
  p.shell.emit('audition', [0x90, 48, 100]);
  p.shell.emit('audition', [0x90, 50, 100]);
  assert.equal(p.bytes()[0], 48);
  const boxes = vel.findAll((e) => e.tagName === 'INPUT');
  assert.deepEqual(boxes.map((b) => [b.getAttribute('type'), String(b.value)]), [['number', '1'], ['number', '127']]);
  assert.equal(vel.findAll((e) => e.tagName === 'BUTTON').length, 0);
  boxes[0].value = '40'; change(boxes[0], '40');
  assert.equal(p.bytes()[1], 40);
  p.view.destroy();
});
test('an editor page: the bar moves the whole zone, as wide as before and inside its limits; one undo step; Shift and an arrow key too', async () => {
  const p = await page([...zone(0), ...zone(1)], [0, 127, 36, 48, 0, 0, 0, 0]);
  const track = p.cls('zone-track')[1], bar = p.cls('zone-bar')[1];
  track.getBoundingClientRect = () => ({ left: 0, width: 1280, top: 0, right: 1280, bottom: 24, height: 24 });
  p.press(bar, 'pointerdown', { button: 0, pointerId: 1, clientX: 405 });
  const wide = new Set();
  for (const x of [455, 505, 700, 300, 605]) { win.emit('pointermove', { pointerId: 1, clientX: x, preventDefault() {} }); const b = p.bytes(); wide.add(b[3] - b[2]); }
  assert.deepEqual([...wide], [12]);
  assert.deepEqual(p.bytes(), [0, 127, 56, 68]);
  win.emit('pointermove', { pointerId: 1, clientX: 5000, preventDefault() {} });
  assert.deepEqual(p.bytes(), [0, 127, 115, 127], 'it stops at the highest key');
  win.emit('pointerup', { pointerId: 1 });
  p.undo().click();
  await settle(2);
  assert.deepEqual(p.bytes(), [0, 127, 36, 48]);
  p.press(p.cls('zone-end').filter((e) => e.classList.contains('low'))[1], 'keydown', { key: 'ArrowRight', shiftKey: true });
  assert.deepEqual(p.bytes(), [0, 127, 37, 49]);
  p.cls('zone-track')[0].getBoundingClientRect = track.getBoundingClientRect;
  p.press(p.cls('zone-bar')[0], 'pointerdown', { button: 0, pointerId: 1, clientX: 405 });
  win.emit('pointermove', { pointerId: 1, clientX: 600, preventDefault() {} });
  win.emit('pointerup', { pointerId: 1 });
  assert.deepEqual(p.bytes(), [0, 127, 37, 49], 'a zone over the whole keyboard stays');
  p.view.destroy();
});
test('an editor page: the same picture by velocity, when two zones have a velocity range', async () => {
  const vel = (i) => [['Lowest velocity', 4], ['Highest velocity', 5]].map(([label, o]) => ({ key: `v${i}${o}`, label, group: `Part ${i + 1}`, offset: o + 2 * i, min: 1, max: 127 }));
  const plain = await page([...zone(0), ...zone(1)], [0, 127, 36, 48, 0, 0, 0, 0]);
  const words = (p) => p.cls('zone-by')[0].findAll((e) => e.tagName === 'BUTTON').map((e) => e.textContent);
  assert.deepEqual(words(plain), [], 'no velocities: no choice');
  plain.view.destroy();
  const p = await page([...zone(0), ...vel(0), ...zone(1), ...vel(1)], [0, 127, 36, 48, 1, 80, 81, 127]);
  assert.deepEqual(words(p), ['Keys', 'Velocity']);
  p.cls('zone-by')[0].findAll((e) => e.tagName === 'BUTTON')[1].click();
  assert.deepEqual(p.cls('zone-key').map((e) => e.value), ['1', '80', '81', '127']);
  assert.deepEqual(p.cls('zk-mark').map((e) => e.textContent), ['1', '32', '64', '96', '127']);
  const high = p.cls('zone-end').filter((e) => e.classList.contains('high'))[0];
  assert.equal(high.getAttribute('aria-label'), 'Part 1, highest velocity');
  p.press(high, 'keydown', { key: 'PageDown' });
  const box = p.cls('zone-key')[2];
  box.value = '71'; p.press(box, 'change');
  box.value = '300'; p.press(box, 'change');
  assert.deepEqual(p.bytes(8), [0, 127, 36, 48, 1, 70, 71, 127]);
  p.cls('zone-by')[0].findAll((e) => e.tagName === 'BUTTON')[0].click();
  assert.equal(p.cls('zone-key')[2].value, noteName(36));
  p.view.destroy();
});
test('velocities as a list of ppp to fff, also with the values the other way round', async () => {
  const { velocityOf, valueForVelocity, velocityForText, velocityMarks, isVelocity } = await load();
  const L = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'], low = { label: 'LoVel', group: 'Range', options: L.map((t, i) => [i, t]) }, high = { label: 'HiVel', group: 'Range', options: [...L].reverse().map((t, i) => [i, t]) };
  assert.equal(isVelocity(low, high), true);
  assert.deepEqual([velocityOf(low, 2), velocityOf(high, 2), valueForVelocity(high, 7), velocityForText(high, 'MF'), velocityForText(high, 'x')], [2, 5, 0, 3, null]);
  assert.deepEqual(velocityMarks(high)[7], [7, 'fff']);
});
test('a page that shows one layer at a time (K2000, K2500): a row for each layer; an end moved shows its layer first', async () => {
  const { copyLayer } = await import('../js/devices/defs/kurzweil-k2000-model.js');
  for (const id of ['kurzweil-k2000', 'kurzweil-k2500']) {
    const o = (await import(`../js/devices/defs/${id}.js`)).default.objects.find((x) => x.key === 'program'), Z = o.zones, of = (k) => o.params.find((x) => x.key === k);
    for (const k of [Z.low, Z.high, ...Z.vel, Z.show]) assert.ok(of(k), `${id} ${k}`);
    assert.equal(Z.count(o.init()), 1);
  }
  const o = (await import('../js/devices/defs/kurzweil-k2000.js')).default.objects[0], Z = o.zones, of = (k) => o.params.find((x) => x.key === k);
  const p = await page(o.params.filter((x) => x.section === 'layer'), copyLayer(o.init(), 0), { zones: Z, sections: [{ key: 'layer', label: 'Layer' }], sendParam: () => [] });
  assert.deepEqual(p.cls('zone-name').map((e) => e.textContent), ['Layer 1', 'Layer 2']);
  const low = () => [0, 1].map((n) => Z.at(n, () => of(Z.low).get(p.g.objectData.perf))), was = low()[0];
  p.press(p.cls('zone-end').filter((e) => e.classList.contains('low'))[1], 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(low(), [was, was + 1]);
  assert.equal(of(Z.show).get(p.g.objectData.perf), 1, 'the second layer is shown now');
  await settle(2);
  assert.deepEqual(p.cls('zone-row').filter((e) => e.classList.contains('current')).map((e) => e.getAttribute('aria-label')), ['Layer 2']);
  assert.equal(p.cls('range').flatMap((e) => e.findAll((x) => x.tagName === 'SELECT')).length >= 4, true, 'ppp to fff stays a list');
  p.cls('zone-by')[0].findAll((e) => e.tagName === 'BUTTON')[1].click();
  assert.deepEqual(p.cls('zone-key').map((e) => e.value), ['ppp', 'fff', 'ppp', 'fff']);
  p.press(p.cls('zone-end').filter((e) => e.classList.contains('high'))[0], 'keydown', { key: 'ArrowLeft' });
  assert.deepEqual(p.cls('zone-key').map((e) => e.value), ['ppp', 'ff', 'ppp', 'fff']);
  of(Z.show).set(p.g.objectData.perf, 0);
  p.view.destroy();
});
test('the layers of the K1000, PC2 and PC3 families: each has its keys, one page shows them all', async () => {
  for (const id of ['kurzweil-k1000', 'kurzweil-k1200', 'kurzweil-pc2', 'kurzweil-pc1x', 'kurzweil-pc3', 'kurzweil-pc361', 'kurzweil-pc4', 'kurzweil-k2700']) {
    const o = Object.values((await import(`../js/devices/defs/${id}.js`)).default.objects).find((x) => x.zones?.count), Z = o.zones, of = (k) => o.params.find((x) => x.key === k), d = o.init(), was = of(Z.show).get(d);
    for (const k of [Z.low, Z.high, ...(Z.vel ?? []), Z.show]) assert.ok(of(k), `${id} ${k}`);
    const n = Z.count(d);
    assert.equal(Array.isArray(n) ? n.length : n, 1, id);
    assert.equal(Z.at(Array.isArray(n) ? n[0] : 0, () => of(Z.show).get(d)), Array.isArray(n) ? n[0] : 0);
    assert.equal(of(Z.show).get(d), was, `${id}: the layer shown stays`);
  }
});
test('layers with numbers of their own (K1000): a row for each, an end moved changes that layer only', async () => {
  const { newLayer, layerIds } = await import('../js/devices/defs/kurzweil-k1000-model.js');
  const o = Object.values((await import('../js/devices/defs/kurzweil-k1000.js')).default.objects).find((x) => x.zones?.count), Z = o.zones, of = (k) => o.params.find((x) => x.key === k), d = o.init();
  newLayer(d);
  const ids = layerIds(d);
  assert.equal(ids.length, 2);
  const p = await page(o.params.filter((x) => x.section === 'layer'), d, { zones: Z, sections: [{ key: 'layer', label: 'Layer' }], sendParam: () => [] });
  assert.deepEqual(p.cls('zone-name').map((e) => e.textContent), ids.map((n) => `Layer ${n}`));
  const low = () => ids.map((n) => Z.at(n, () => of(Z.low).get(p.g.objectData.perf))), was = low();
  p.press(p.cls('zone-end').filter((e) => e.classList.contains('low'))[1], 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(low(), [was[0], was[1] + 1]);
  of(Z.show).set(p.g.objectData.perf, 1);
  p.view.destroy();
});
test('K2000 keymap: a border between two samples moves; what a drag passes over comes back', async () => {
  const def = (await import('../js/devices/defs/kurzweil-k2000.js')).default, o = def.objects.find((x) => x.key === 'keymap');
  const { demoObjects } = await import('../js/devices/defs/kurzweil-k2000-demo.js'), { readObject, T, HEAD } = await import('../js/devices/defs/kurzweil-k2000-model.js'), { Keymap } = await import('../js/devices/defs/kurzweil-k2000-keymap.js'), { view } = await import('../js/devices/defs/kurzweil-k2000-params.js');
  const raw = demoObjects.keymap([200, 201, 202]), at = (k) => 28 + 6 * k; // 48 entries, 16 for each sample
  raw[at(16) + 2] = 7; // the first entry of the second sample is louder than its others
  view.level = 4; view.range = 1;
  const sent = [], p = await page(o.params, readObject(T.KEYMAP, raw), { groupInfo: o.groupInfo, sendParam: (q, v) => { sent.push([q.key, v]); return []; } });
  const form = () => p.g.objectData.perf.subarray(HEAD, HEAD + raw.length), sizes = () => new Keymap(form()).zones(4).map((z) => z.entries.length);
  assert.deepEqual(sizes(), [16, 16, 16]);
  const [low, high] = p.cls('zone-end'), strip = p.cls('key-parts')[0];
  strip.getBoundingClientRect = () => ({ left: 0, width: 1280 });
  const x = (k) => new Keymap(raw).entryNote(k) * 10, move = (k) => win.emit('pointermove', { pointerId: 1, clientX: x(k), preventDefault() {} });
  p.press(low, 'pointerdown', { button: 0, pointerId: 1 });
  move(20);
  assert.deepEqual(sizes(), [20, 12, 16]);
  assert.equal(form()[at(17) + 2], 0, 'the first zone grew with its own volume');
  move(99);
  assert.deepEqual(sizes(), [31, 1, 16], 'a zone keeps one entry');
  move(12);
  assert.deepEqual(sizes(), [12, 20, 16]);
  move(16);
  assert.deepEqual([...form()], [...raw], 'back at the start: every byte as before');
  move(18);
  win.emit('pointerup', { pointerId: 1 });
  assert.ok(sent.every(([k]) => k === 'lo'));
  assert.equal(p.cls('zone-end')[0], low, 'the handle stays the same element');
  p.press(high, 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(sizes(), [18, 15, 15]);
  p.cls('key-part')[0].click();
  assert.equal(view.range, 0);
  assert.equal(p.cls('zone-end')[0].hidden, true, 'nothing below the first zone');
  view.range = 0;
  p.view.destroy();
});
test('K2000 keymap: a drag sends only the entries that differ; a message left out for a newer one loses nothing', async () => {
  const def = (await import('../js/devices/defs/kurzweil-k2000.js')).default, o = def.objects.find((x) => x.key === 'keymap'), of = (k) => o.params.find((x) => x.key === k);
  const { demoObjects } = await import('../js/devices/defs/kurzweil-k2000-demo.js'), { readObject, T, HEAD } = await import('../js/devices/defs/kurzweil-k2000-model.js'), { parse, MSG } = await import('../js/devices/defs/kurzweil-k2000-protocol.js'), { view } = await import('../js/devices/defs/kurzweil-k2000-params.js');
  const raw = demoObjects.keymap([200, 201, 202]), d = readObject(T.KEYMAP, raw), ctx = { deviceId: 0, channel: 0 };
  o.slots.store(2, 0, ctx, d); // from now on the page holds an object of the unit's memory
  view.level = 4; view.range = 1;
  let last = null;
  for (const v of [18, 25, 9, 12]) { of('lo').set(d, v); last = o.sendParam(of('lo'), v, d, ctx); assert.ok(last.length); } // (only the last one leaves the queue)
  const unit = Uint8Array.from(raw);
  for (const m of last.map((x) => parse(Uint8Array.from(x)))) { assert.equal(m.msg, MSG.LOAD); assert.ok(m.data.length < raw.length / 2, 'not the whole object'); unit.set(m.data, m.offs); }
  assert.deepEqual([...unit], [...d.subarray(HEAD, HEAD + raw.length)]);
  view.range = 0;
});
