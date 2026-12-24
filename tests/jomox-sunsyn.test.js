// JoMoX SunSyn editor (js/devices/defs/jomox-sunsyn*.js): the parameters, the copy of its memory, the demo unit, sending
// changes, the library and the translators. The checks against the unit's own OS: jomox-sunsyn-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/jomox-sunsyn.js';
import * as M from '../js/devices/defs/jomox-sunsyn-memory.js';
import { singleControllers, slideTime } from '../js/devices/defs/jomox-sunsyn-params.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = (key) => def.objects.find((o) => o.key === key), par = (key, k) => obj(key).params.find((p) => p.key === k);
const named = (name, v = {}) => { const d = M.initSingle(); for (const [k, x] of Object.entries(v)) writeParam(d, par('single', k), x); return M.writeName(d, M.NAME_AT.singles, name); };

/** g and api with the demo unit behind them; panel: false: nobody chooses BDump. */
function device({ panel = true, confirm = (title) => title !== 'Check it?' } = {}) {
  const sim = T.simulate(), sent = [], live = [], said = [], asked = [], subs = new Set(), state = { panel, tamper: null };
  const g = { objectData: {}, loadedKeys: new Set(), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.ctx.loaded = g.loadedKeys;
  g.client = { send: async (b) => { sent.push(b); sim.handle(b); } };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); if (state.panel) queueMicrotask(() => sim.panel().forEach((m) => cb(state.tamper ? state.tamper(m) : m))); return () => subs.delete(cb); } };
  const flat = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m.flatMap(flat) : [m]);
  const api = { g, get data() { return g.objectData.memory; }, ctx: g.ctx, send: (m) => { for (const x of flat(m)) { live.push(x); sim.handle(x); } }, confirm: async (...a) => { asked.push(a); return confirm(a[0]); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, live, said, asked, state, st: M.stateOf(g) };
}

test('SunSyn: every parameter reads back what is written and touches no other', () => {
  for (const key of ['single', 'multi']) {
    const o = obj(key), ps = o.params; assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    for (const p of ps) {
      const d = o.init(), before = ps.map((q) => readParam(d, q)), r = { ...paramRange(p, d), ...p.dynamic?.(d) };
      const values = p.options ? p.options.map(([x]) => x) : [r.min, r.max];
      for (const v of values) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
      ps.forEach((q, i) => { if (q !== p && !/^(lfo\d\.(speed|sync|slow|bpm|div)|bpm|div)/.test(`${q.key}`)) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
    }
    const groups = new Set(ps.map((p) => p.group)); for (const l of o.layout) assert.ok(groups.has(l.group), l.group); assert.equal(new Set(o.layout.map((l) => l.group)).size, groups.size);
  }
});

test('SunSyn: names', () => {
  const f = obj('single').nameField, d = M.initSingle();
  f.set(d, '▲Pad ▼'); assert.equal(f.get(d), '▲Pad ▼'); f.set(d, 'x'); assert.equal(f.get(d), 'x'); assert.equal(f.length, 12);
  const m = M.initMulti(); obj('multi').nameField.set(m, 'Twelve chars'); assert.equal(obj('multi').name(m), 'Twelve chars'); assert.equal(obj('multi').init().length, 68);
});

test('SunSyn: one memory out and in, and what is no memory', () => {
  const raw = T.simulate().panel()[0]; assert.equal(raw.length, 125958); assert.ok(def.recognise(raw)); eq(M.dumpOf(M.memoryOf(raw)), raw);
  assert.match(def.describe(raw), /singles, 1 multis/); assert.match(def.describe(raw.slice(0, 200)), /incomplete/); assert.equal(def.describe(u8([0xf0, 0x31, 0x7f, 0x55, 0, 0xf7])), null);
  assert.equal(M.dumpOf(M.memoryOf(raw), 5)[4], 5, 'the receive channel');
  assert.equal(def.neverSend(raw), null);
  for (const b of [[0xf0, 0x31, 0x7f, 0x66, 0x10, 0xf7], [0xf0, 0x31, 0x7f, 0x66, 0x20, 0xf7], [0xf0, 0x31, 0x0d, 0x79, 0, 0xf7], [0xf0, 0x31, 0x3e, 0x66, 0, 0xf7]]) assert.ok(def.neverSend(u8(b)));
});

test('SunSyn: a change is put into a fresh read, sent as one memory and taken by the demo unit', async () => {
  const x = device();
  await T.readMemory(x.api); assert.equal(x.g.objectData.memory.length, M.MEMORY);
  assert.equal(obj('single').slots.store(1, 3, x.g.ctx, named('Mine', { cutoff: 33 })), null);
  const mu = obj('multi').init(); writeParam(mu, par('multi', 'single1'), 131); obj('multi').slots.store(0, 5, x.g.ctx, mu);
  assert.deepEqual(M.pendingItems(x.st).map((i) => i.label).length, 2); assert.match(obj('single').slots.names(1, x.g.ctx)[3], /Mine \(not sent\)/);
  const other = named('On the unit'); x.sim.state.memory.set(other, M.AREAS.singles.at(9)); x.sim.state.memory[M.SETTINGS + 1] ^= 1; // changed there meanwhile
  const settings = x.sim.state.memory.slice(M.SETTINGS);
  x.api.send([[0xc0, 2]]); // the unit would take the message's bytes for more program changes
  const r = await T.sendChanges(x.api); assert.deepEqual(r, { diff: [], checked: false });
  assert.deepEqual(x.sent.map((b) => b.length), [3, 125958]); eq(x.sent[0], [0xb0, 119, 0]);
  assert.deepEqual(x.asked.map((a) => a[0]), ['Send to the SunSyn', 'Now the way back', 'Check it?']); assert.match(x.asked[1][1], /BLoad/);
  const m = x.sim.state.memory; assert.equal(x.sim.state.taken, 1);
  eq(M.partFrom(m, 'singles', 131), named('Mine', { cutoff: 33 })); eq(M.partFrom(m, 'singles', 9), other); eq(M.partFrom(m, 'multis', 5), mu); eq(m.slice(M.SETTINGS), settings);
  assert.equal(M.pendingItems(x.st).length, 0); await T.readMemory(x.api); assert.equal(M.pendingItems(x.st).length, 0);
});

test('SunSyn: nothing is sent when the read fails or is refused, and a bad check keeps the changes', async () => {
  const a = device({ confirm: (t) => t !== 'Now the way back' }), put = (x) => obj('single').slots.store(0, 0, x.g.ctx, named('New'));
  put(a); assert.equal(await T.sendChanges(a.api), null); assert.equal(a.sent.length, 0); assert.equal(M.pendingItems(a.st).length, 1);
  a.state.tamper = (m) => u8([...m.slice(0, 900), 0xf7]); await assert.rejects(T.sendChanges(a.api), /incomplete/); assert.equal(a.sent.length, 0); assert.equal(M.pendingItems(a.st).length, 1);
  const b = device({ confirm: () => true }); put(b); b.sim.state.ready = false; // BLoad was not chosen
  const r = await T.sendChanges(b.api); assert.equal(r.checked, true); assert.match(r.diff.join(), /000/); assert.equal(M.pendingItems(b.st).length, 1);
  b.sim.state.ready = true; assert.deepEqual((await T.sendChanges(b.api)).diff, []); assert.equal(M.pendingItems(b.st).length, 0);
  M.pendingItems(b.st); put(b); obj('single').slots.store(0, 0, b.g.ctx, M.partFrom(b.st.copy, 'singles', 0)); assert.equal(M.pendingItems(b.st).length, 0, 'back to what it has: no change');
});

test('SunSyn: replace all and put back', async () => {
  const x = device({ confirm: () => true }), was = x.sim.state.memory.slice(), mem = M.initMemory(); mem.set(named('Only one'), 0);
  const [replace, back] = obj('memory').actions, api = { ...x.api, data: mem };
  await back.run(api); assert.equal(x.sent.length, 0);
  await replace.run(api); assert.equal(M.nameOf('singles', M.partFrom(x.sim.state.memory, 'singles', 0)), 'Only one'); eq(x.sim.state.memory.slice(M.SETTINGS), was.slice(M.SETTINGS));
  await back.run(api); eq(x.sim.state.memory.slice(0, M.SETTINGS), was.slice(0, M.SETTINGS));
});

test('SunSyn: singles live: chosen, sent by controllers, followed', async () => {
  const x = device(), s = obj('single'), d = await s.slots.fetch(x.api, 0, 1);
  eq(x.live[0], [0xc0, 1]); eq(x.live[1], [0xb0, 119, 0]); assert.equal(x.live.length, 2); eq(x.sim.state.edit, d);
  s.slots.store(0, 1, x.g.ctx, named('Changed', { cutoff: 100, 'r2.mod': 5, 'r2.s1': 3 })); const e = await s.slots.fetch(x.api, 0, 1);
  assert.ok(x.live.length > 60); for (const k of ['cutoff', 'r2.mod', 'r2.s1']) assert.equal(readParam(x.sim.state.edit, par('single', k)), readParam(e, par('single', k)), k);
  assert.equal(s.slots.recall(1, 0, x.g.ctx), null, 'no message chooses 128-255');
  assert.ok(!singleControllers(d, x.g.ctx).some((m) => m[1] === 61), 'Morph would work the other settings out anew');
  const got = s.receive(u8([0xb0, 14, 50]), d, x.g.ctx); assert.equal(readParam(got, par('single', 'cutoff')), 100);
  assert.equal(s.receive(u8([0xb1, 14, 50]), d, x.g.ctx), null); assert.equal(s.receive(u8([0xb0, 7, 50]), d, x.g.ctx), null);
  assert.equal(def.gapAfter([0xc0, 1]), 100); assert.equal(slideTime([0xb0, 14, 1]), 120); assert.equal(slideTime([0xb0, 40, 1]), 0);
});

test('SunSyn: library items of a memory', () => {
  const raw = T.simulate().panel()[0], items = def.libraryItems([raw]), of = (o) => items.filter((i) => i.object === o);
  assert.equal(of('memory').length, 1); assert.equal(of('single').length, 7); assert.equal(of('multi').length, 1); assert.ok(of('single').some((i) => i.name === 'Upper Bank'));
  const mem = obj('memory'); eq(mem.toSyx(mem.fromSyx([raw])), raw); const d = of('memory')[0].data, c = mem.toCommon(d); eq(mem.fromCommon(c).data, d); assert.ok(mem.fromCommon({ osc: [] }).report.dropped.length);
  const hook = obj('multi').multi, labels = new Set(obj('multi').params.map((p) => p.label)); for (const col of hook.columns) assert.ok(col.params.every((p) => labels.has(p)));
});

test('SunSyn: singles and multis translate', () => {
  const s = obj('single'), mem = T.simulate().state.memory;
  for (const i of [0, 1, 2, 3, 4, 5]) {
    const d = M.partFrom(mem, 'singles', i), c = JSON.parse(JSON.stringify(s.toCommon(d))); eq(s.fromCommon(c).data, d);
    delete c.extra; const back = s.fromCommon(c).data; assert.equal(M.nameOf('singles', back), M.nameOf('singles', d));
    for (const k of ['cutoff', 'reso', 'vcfEnv', 'e1.a', 'e1.d', 'e1.s', 'e1.r', 'e2.a', 'e2.r', 'lfo1.speed']) assert.ok(Math.abs(readParam(back, par('single', k)) - readParam(d, par('single', k))) <= 2, `${i} ${k}`);
  }
  const r = s.fromCommon({ kind: 'patch', name: 'Büro', osc: [{ on: true, wave: 'square', coarse: 12, level: 1 }, { on: true, wave: 'sine', coarse: -5, fine: 0, level: 0.5 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.25, envDepth: -0.5 }, effects: { chorus: {} } });
  const v = (k) => readParam(r.data, par('single', k));
  assert.deepEqual([v('vco1.wave'), v('vco1.range'), v('vco2.range'), v('semi'), v('poles'), v('lo1'), v('inv')], [1, 3, 1, 7, 1, 0, 1]); assert.ok(Math.abs(v('cutoff') - 128) < 2); assert.match(r.report.dropped.join(), /effects/); assert.match(r.report.approximated.join(), /sine/);
  assert.equal(M.nameOf('singles', r.data), 'B ro');
  const mu = obj('multi'), d = M.partFrom(mem, 'multis', 0), c = mu.toCommon(d); eq(mu.fromCommon(c).data, d); delete c.extra; const back = mu.fromCommon(c).data;
  for (const k of ['channel1', 'channel2', 'vol1']) assert.equal(readParam(back, par('multi', k)), readParam(d, par('multi', k)), k);
});
