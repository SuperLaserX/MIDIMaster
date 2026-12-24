// Resonator Neuronium editor (js/devices/defs/jomox-neuronium*.js): the parameters, the copy of its memory, the demo unit, sending
// changes, the library and the translators. The checks against the unit's own OS: jomox-neuronium-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/jomox-neuronium.js';
import * as M from '../js/devices/defs/jomox-neuronium-memory.js';
import { liveControllers, noteName } from '../js/devices/defs/jomox-neuronium-params.js';
import { demoPreset } from '../js/devices/defs/jomox-neuronium-sim.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = (key) => def.objects.find((o) => o.key === key), P = obj('preset'), par = (k) => P.params.find((p) => p.key === k);
const DUMP_KEYS = [7, 7, 7, 7, 4, 5, 3], LOAD_KEYS = [7, 7, 7, 7, 4, 5, 4];

/** g and api with the demo unit behind them. */
function device({ confirm = () => true } = {}) {
  const sim = T.simulate(), sent = [], live = [], said = [], asked = [], subs = new Set(), state = { tamper: null };
  const answer = (out) => queueMicrotask(() => { for (const m of out) for (const cb of [...subs]) cb(state.tamper ? state.tamper(m) : m); });
  const g = { objectData: {}, loadedKeys: new Set(), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.ctx.loaded = g.loadedKeys;
  g.client = { send: async (b) => { assert.equal(def.neverSend(b), null); sent.push(b); answer(sim.handle(b)); } };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const flat = (m) => (Array.isArray(m[0]) ? m.flatMap(flat) : [m]);
  const api = { g, get data() { return g.objectData.memory; }, ctx: g.ctx, send: (m) => { for (const x of flat(m)) { live.push(x); sim.handle(x); } }, confirm: async (...a) => { asked.push(a); return confirm(a[0]); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, live, said, asked, state, st: M.stateOf(g), keysSent: () => sent.filter((b) => b[1] === 88).map((b) => b[2]) };
}

test('Neuronium: every parameter reads back what is written and touches no other', () => {
  const ps = P.params; assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
  for (const p of ps) {
    const d = P.init(), was = d.slice(), before = ps.map((q) => readParam(d, q)), r = paramRange(p, d);
    for (const v of p.options ? p.options.map(([x]) => x) : [r.min, r.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
    const changed = ps.filter((q, i) => q !== p && readParam(d, q) !== before[i]).map((q) => q.key); assert.deepEqual(changed, [], p.key);
    assert.ok(d.filter((v, i) => v !== was[i]).length <= 2, p.key);
  }
  const groups = new Set(ps.map((p) => p.group)); assert.deepEqual(new Set(P.layout.map((l) => l.group)), groups);
  for (const k of Object.keys(P.groupInfo)) assert.ok(groups.has(k), k);
  assert.equal(noteName(36), 'C1'); assert.equal(par('n1.note').parse('C#5'), 85); assert.equal(par('n1.note').parse('c-1'), 12);
});

test('Neuronium: every byte of a preset that means something has a setting', () => {
  const free = new Set(); // left as read: high bytes of the levels and envelopes, word 46 of neurons 2-6, bits 2 and 3 of the control bytes
  for (let n = 0; n < 6; n++) { for (const w of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 47, 48, 49, 50]) free.add(M.hi(n, w)); if (n) { free.add(M.hi(n, 46)); free.add(M.lo(n, 46)); } }
  const touched = new Set(); for (const p of P.params) for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) for (const fill of [0, 255]) { const d = new Uint8Array(M.PRESET).fill(fill); writeParam(d, p, v); d.forEach((x, i) => { if (x !== fill) touched.add(i); }); }
  for (let i = 0; i < M.NAME_AT; i++) assert.equal(touched.has(i), !free.has(i), `byte ${i}`);
});

test('Neuronium: the steps are drawn as grids of 16', () => {
  for (const [group, lanes] of [['GECO steps 3', ['Mom', 'Dad', 'Stp']], ['Cutoff steps 6', ['Val', 'Stp']]]) {
    const f = findStepLanes(P.params.filter((p) => p.group === group), group, true); assert.deepEqual(f.lanes.map((l) => l.rest), lanes); assert.equal(f.length, 16);
    assert.ok(P.params.some((p) => p.key === P.groupInfo[group].steps.end));
  }
});

test('Neuronium: one memory out and in, names, and what is never sent', () => {
  const raw = T.simulate().panel()[0]; assert.equal(raw.length, 128006); assert.ok(def.recognise(raw)); eq(M.dumpOf(M.memoryOf(raw)), raw);
  assert.match(def.describe(raw), /4 presets/); assert.match(def.describe(raw.slice(0, 200)), /incomplete/); assert.equal(def.describe(u8([0xf0, 0x31, 0x7f, 0x66, 0, 0xf7])), null);
  assert.equal(M.dumpOf(M.memoryOf(raw), 5)[4], 5); assert.equal(def.neverSend(raw), null);
  const os = Uint8Array.from(raw); os[4] = 0x10;
  for (const b of [os, raw.slice(0, 900), [0xf0, 0x31, 0x7f, 0x64, 0x10, 0xf7], [0xf0, 0x31, 0x0d, 0x79, 0, 0xf7]]) assert.ok(def.neverSend(u8(b)));
  const d = M.initPreset(); P.nameField.set(d, 'Twelve chars'); assert.equal(P.name(d), 'Twelve chars'); P.nameField.set(d, 'x'); assert.equal(P.name(d), 'x');
});

test('Neuronium: a change is put into a fresh read, sent, read back', async () => {
  const x = device(), mine = demoPreset('Mine', { 'n2.in5': 9, 'n6.cut16': 77 });
  await T.readMemory(x.api); assert.deepEqual(x.keysSent(), [...DUMP_KEYS, 7, 7, 7, 7]); x.sent.length = 0;
  assert.equal(P.slots.store(0, 12, x.g.ctx, mine), null); assert.match(P.slots.names(0, x.g.ctx)[12], /Mine \(not sent\)/);
  const other = demoPreset('On the unit', {}); x.sim.state.memory.set(other, 30 * M.PRESET); x.sim.state.memory[M.SETTINGS] ^= 1; // changed there meanwhile
  const settings = x.sim.state.memory.slice(M.SETTINGS);
  assert.deepEqual(await T.sendChanges(x.api), { diff: [] });
  assert.deepEqual(x.keysSent(), [...DUMP_KEYS, 7, 7, 7, 7, ...LOAD_KEYS, ...DUMP_KEYS, 7, 7, 7, 7]);
  assert.equal(x.sent.filter((b) => b.length > 3).length, 1); eq(x.sent.at(-1), [0xc0, 0]);
  const m = x.sim.state.memory; assert.equal(x.sim.state.taken, 1);
  eq(M.presetFrom(m, 12), mine); eq(M.presetFrom(m, 30), other); eq(m.slice(M.SETTINGS), settings); assert.equal(M.pendingItems(x.st).length, 0);
});

test('Neuronium: nothing is sent when the read fails or is refused; a load it did not take keeps the changes', async () => {
  const a = device({ confirm: (t) => t !== 'Is it ready?' }), put = (x) => P.slots.store(0, 0, x.g.ctx, demoPreset('New', {})), big = (x) => x.sent.filter((b) => b.length > 3).length;
  put(a); assert.equal(await T.sendChanges(a.api), null); assert.equal(big(a), 0); assert.equal(M.pendingItems(a.st).length, 1); assert.deepEqual(a.keysSent().slice(-4), [7, 7, 7, 7]);
  a.state.tamper = (m) => u8([...m.slice(0, 900), 0xf7]); await assert.rejects(T.sendChanges(a.api), /incomplete/); assert.equal(big(a), 0);
  const b = device(); put(b); const handle = b.sim.handle; b.sim.handle = (m) => (m.length > 3 ? [] : handle(m)); // it was not ready
  const r = await T.sendChanges(b.api); assert.deepEqual(r.diff, ['000']); assert.equal(M.pendingItems(b.st).length, 1); assert.match(b.said.at(-1), /000/);
  b.sim.handle = handle; assert.deepEqual((await T.sendChanges(b.api)).diff, []); assert.equal(M.pendingItems(b.st).length, 0);
  put(b); P.slots.store(0, 0, b.g.ctx, M.presetFrom(b.st.copy, 0)); assert.equal(M.pendingItems(b.st).length, 0, 'back to what it has: no change');
});

test('Neuronium: the bytes of preset 100 the unit wears out are no difference', () => {
  const a = M.initMemory(), b = a.slice(); for (let i = M.WORN.from; i < M.WORN.to; i++) b[100 * M.PRESET + i] ^= 255; assert.deepEqual(M.differences(a, b), []);
  b[100 * M.PRESET + 5] ^= 1; b[99 * M.PRESET + 580] ^= 1; assert.deepEqual(M.differences(a, b), ['099', '100']);
});

test('Neuronium: replace all and put back', async () => {
  const x = device(), was = x.sim.state.memory.slice(), mem = M.initMemory(); mem.set(demoPreset('Only one', {}), 0);
  const [replace, back] = obj('memory').actions, api = { ...x.api, data: mem };
  await back.run(api); assert.equal(x.sent.length, 0);
  await replace.run(api); assert.equal(M.nameOf(M.presetFrom(x.sim.state.memory, 0)), 'Only one'); eq(x.sim.state.memory.slice(M.SETTINGS), was.slice(M.SETTINGS));
  await back.run(api); eq(x.sim.state.memory.slice(0, M.SETTINGS), was.slice(0, M.SETTINGS));
});

test('Neuronium: live: chosen by program change, an unsent one by its controllers', async () => {
  const x = device(), d = await P.slots.fetch(x.api, 0, 1); assert.deepEqual(x.live, [[0xc0, 1]]); eq(x.sim.state.edit, d);
  P.slots.store(0, 1, x.g.ctx, demoPreset('Changed', { 'n5.cutoff': 100, 'n2.a': 40, 'n2.s': 60, 'n3.note': 70, 'n1.note': 20 })); const e = await P.slots.fetch(x.api, 0, 1), now = x.sim.state.edit;
  for (const k of ['n5.cutoff', 'n2.a', 'n2.s', 'n3.note']) assert.equal(readParam(now, par(k)), readParam(e, par(k)), k);
  assert.ok(!liveControllers(e, x.g.ctx).some((m) => m[1] === 116), 'note 20 has no controller');
  assert.deepEqual(par('n3.r').send(200, { channel: 2 }), [[0xb2, 88, 7], [0xb2, 88, 14], [0xb2, 88, 5], [0xb2, 102, 100]]);
  for (const p of P.params.filter((q) => q.send)) for (const m of [p.send(p.min ?? 0, x.g.ctx)].filter(Boolean).flatMap((m) => (Array.isArray(m[0]) ? m : [m]))) assert.ok(m.every((b, i) => (i ? b < 128 : b === 0xb0)));
  assert.equal(def.gapAfter([0xc0, 1]), 100); assert.equal(def.gapAfter([0xb0, 88, 1]), 25); assert.equal(def.gapAfter([0xb0, 14, 1]), 0);
});

test('Neuronium: library items and translation', () => {
  const raw = T.simulate().panel()[0], items = def.libraryItems([raw]), of = (o) => items.filter((i) => i.object === o); assert.equal(of('memory').length, 1); assert.equal(of('preset').length, 4);
  const mem = obj('memory'); eq(mem.toSyx(mem.fromSyx([raw])), raw); const whole = of('memory')[0].data; eq(mem.fromCommon(mem.toCommon(whole)).data, whole); assert.ok(mem.fromCommon({ osc: [] }).report.dropped.length);
  for (const { data: d } of of('preset')) {
    const c = JSON.parse(JSON.stringify(P.toCommon(d))); eq(P.fromCommon(c).data, d); delete c.extra; const back = P.fromCommon(c).data; assert.equal(M.nameOf(back), M.nameOf(d));
    for (const k of ['cutoff', 'a', 'd', 's', 'r']) for (const n of [1, 6]) assert.equal(readParam(back, par(`n${n}.${k}`)), readParam(d, par(`n1.${k}`)), k);
  }
  const r = P.fromCommon({ kind: 'patch', name: 'Büro', osc: [{ on: true, wave: 'saw' }], filter: { cutoff: 0.5, resonance: 0.4 }, lfo: [{ rate: 0.4 }], effects: { chorus: {} } }); assert.equal(M.nameOf(r.data), 'B ro'); assert.match(r.report.dropped.join(), /resonance.*LFOs.*effects/); assert.equal(r.report.approximated.length, 1);
});
