// JoMoX XBase09 editor (js/devices/defs/jomox-xbase09*.js): the parameters, the copy of its memory and its pairs of
// patterns, the demo unit, sending changes, the groove pages, the library and the translator. The checks against the
// unit's own OS: jomox-xbase09-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/jomox-xbase09.js';
import * as M from '../js/devices/defs/jomox-xbase09-memory.js';
import * as G from '../js/devices/defs/jomox-xbase09-groove.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import jazbase from '../js/devices/defs/jomox-jazbase.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = (key) => def.objects.find((o) => o.key === key), { S, STEP, TRIG } = M;

/** g and api with the demo unit behind them; panel: false: nobody enters dMP. */
function device({ panel = true, confirm = (title) => title !== 'Check it?' } = {}) {
  const sim = T.simulate(), sent = [], live = [], said = [], asked = [], subs = new Set(), state = { panel, tamper: null };
  const g = { objectData: {}, loadedKeys: new Set(), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.ctx.loaded = g.loadedKeys;
  g.client = { send: async (b) => { sent.push(b); sim.handle(b); } };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); if (state.panel) queueMicrotask(() => sim.panel().forEach((m) => cb(state.tamper ? state.tamper(m) : m))); return () => subs.delete(cb); } };
  const api = { g, get data() { return g.objectData.memory; }, ctx: g.ctx, send: (m) => { live.push(...m); m.forEach((x) => sim.handle(x)); }, confirm: async (...a) => { asked.push(a); return confirm(a[0]); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, live, said, asked, state, st: M.stateOf(g) };
}

test('XBase09: every parameter reads back what is written and touches no other', () => {
  for (const key of ['kit', 'pattern']) {
    const o = obj(key), ps = o.params; assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    for (const p of ps.filter((q) => key === 'kit' || !/\D([2-9]|1[0-5])$/.test(q.key) || /^(lfo|t)\d/.test(q.key))) {
      if (p.key === 'scale') continue; // sets Last Step and the shuffle's range too
      const d = o.init(), before = ps.map((q) => readParam(d, q)), r = { ...paramRange(p, d), ...p.dynamic?.(d) };
      for (const v of p.options ? p.options.map(([x]) => x) : [r.min, r.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
      ps.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
    }
    assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort());
  }
  // every byte of a step the unit reads has a setting
  const d = M.initPattern().fill(0xff), was = u8(d), seen = new Set();
  for (const p of obj('pattern').params) { if (p.key === 'scale') continue; const r = { ...paramRange(p, d), ...p.dynamic?.(d) }, x = u8(was); for (const v of p.options ? p.options.map(([y]) => y) : [r.min, r.max]) { writeParam(x, p, v); x.forEach((b, i) => { if (b !== was[i]) seen.add(i); }); } }
  seen.add(M.P.scale);
  const free = [...Array(M.PATTERN).keys()].filter((i) => !seen.has(i));
  for (const i of free) assert.ok(i % STEP === S.lock || (i % STEP >= 21 && i % STEP <= 23), `byte ${i} has no setting`);
  assert.equal(formatParam(obj('pattern').params.find((p) => p.key === 't0.note1'), 13, d), 'd-1');
});

test('XBase09: scales take and free the second place', () => {
  const st = M.stateOf({}); st.copy = M.initMemory();
  M.keep(st, 'patterns', 15, M.withScale(M.initPattern(), 1));
  assert.deepEqual([...st.patterns.keys()], [15, 0], 'the 16th of a bank goes on in its first');
  const second = M.itemAt(st, 'patterns', 0); assert.ok(M.isSecondHalf(second)); assert.equal(second[M.P.last], 32);
  M.keep(st, 'patterns', 15, M.withScale(M.itemAt(st, 'patterns', 15), 0));
  assert.equal(st.patterns.size, 0, 'and back: no change is left');
});

test('XBase09: notes on the grid', () => {
  const at = () => M.initPattern(), p = G.patternModel(at, 3), e = (part, tick, note, vel = 64, gate = 12) => ({ part, tick, note, vel, gate });
  p.length = 20 * 12; p.events = [e('D', 0, 36, 127), e('D', 12, 42), e('D', 12, 51), e('D', 25, 40), e('D', 36, 99), e('T1', 0, 60), e('T1', 12, 20), e('D', 17 * 12, 47, 100)];
  const r = G.patternBytes(p, at, 3), d = r.places.get(3);
  assert.deepEqual([r.moved, r.dropped, r.foreign], [1, 1, 2]); assert.deepEqual([...r.places.keys()], [3, 4]);
  assert.equal(d[M.P.last], 20); assert.equal(d[S.trig], TRIG.bd); assert.equal(d[S.accent], 1); assert.equal(d[STEP + S.trig], TRIG.ch); assert.equal(d[2 * STEP + S.trig], TRIG.sd); assert.equal(d[S.track], 0x80 | 24);
  assert.equal(r.places.get(4)[STEP + S.trig], TRIG.oh); assert.equal(r.places.get(4)[STEP + S.sample], 7); assert.equal(r.places.get(4)[STEP + S.accent], 4);
  const steps = Array.from({ length: 100 }, (_, i) => ({ pattern: i % 64, repeats: 1 + i })); assert.deepEqual(M.decodeSong(M.encodeSong(steps)), steps);
});

test('XBase09: a change is put into a fresh read, sent as one memory and taken by the demo unit', async () => {
  const x = device(), { groove } = T;
  await T.readMemory(x.api); assert.equal(x.g.objectData.memory.length, M.MEMORY);
  const p = groove.patterns.open(x.api, 0, 0); p.events = p.events.filter((e) => e.note !== 36); groove.patterns.keep(x.api, 0, 0, p);
  obj('kit').slots.store(0, 7, x.g.ctx, u8(Array(21).fill(9)));
  groove.songs.keep(x.api, 9, { steps: [{ pattern: 5, repeats: 2 }] });
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern P01', 'Song So9', 'Kit F07']);
  assert.match(obj('kit').slots.names(0, x.g.ctx)[7], /not sent/);
  // something changed on the unit meanwhile stays
  x.sim.state.memory[M.AREAS.patterns.at(40)] = 200; x.sim.state.memory[M.SYSTEM + M.SYS.tempo] = 11;
  const lines = await T.sendChanges(x.api); assert.deepEqual(lines, []); assert.equal(x.sent.length, 1); assert.equal(x.sent[0].length, 65510);
  assert.deepEqual(x.asked.map((a) => a[0]), ['Send to the XBase09', 'Now the way back', 'Check it?']); assert.match(x.asked[1][1], /Ld/);
  const m = x.sim.state.memory; assert.equal(m[M.AREAS.patterns.at(40)], 200); assert.equal(m[M.SYSTEM + M.SYS.tempo], 11); assert.equal(m[M.AREAS.kits.at(7)], 9); assert.equal(m[M.AREAS.kits.at(7) + 17], 9);
  assert.equal(m[S.trig] & TRIG.bd, 0); assert.deepEqual(M.decodeSong(M.partFrom(m, 'songs', 9)), [{ pattern: 5, repeats: 2 }]);
  assert.equal(T.pending(x.api).length, 0);
  // Get all: nothing differs
  await T.readMemory(x.api); assert.equal(T.pending(x.api).length, 0);
});

test('XBase09: nothing is sent when the read fails or the second question is refused, and a bad check keeps the changes', async () => {
  const a = device({ confirm: (t) => t !== 'Now the way back' }); obj('kit').slots.store(0, 0, a.g.ctx, u8(Array(21).fill(3)));
  assert.equal(await T.sendChanges(a.api), null); assert.equal(a.sent.length, 0); assert.equal(T.pending(a.api).length, 1);
  a.state.tamper = (m) => u8([...m.slice(0, 900), 0xf7]); await assert.rejects(T.sendChanges(a.api), /incomplete/); assert.equal(a.sent.length, 0);
  const b = device({ confirm: () => true }); obj('kit').slots.store(0, 0, b.g.ctx, u8(Array(21).fill(3))); b.sim.state.ready = false; // Ld was not entered
  const lines = await T.sendChanges(b.api); assert.match(lines[0], /F00/); assert.equal(T.pending(b.api).length, 1);
});

test('XBase09: the kit page live: controllers out and in, a stored kit', async () => {
  const x = device(), kit = obj('kit'), d = await kit.slots.fetch(x.api, 0, 1);
  assert.equal(x.live.length, 17); assert.deepEqual([...x.live[0]], [0xb0, 100, d[0] >> 1]); eq(x.sim.state.edit.slice(0, 17), d.slice(0, 17).map((v) => v & 0xfe));
  assert.equal(kit.receive([0xb0, 101, d[1] >> 1], d, x.g.ctx), null); assert.equal(kit.receive([0xb0, 119, 5], d, x.g.ctx)[20], 10); assert.equal(kit.receive([0xb1, 101, 1], d, x.g.ctx), null); assert.equal(kit.receive([0xb0, 7, 1], d, x.g.ctx), null);
  assert.deepEqual(def.groove.transport.start(x.g.ctx).map((m) => [...m]), [[0xc0, 1], [0xfa]]);
  M.stateOf(x.g).place.patterns = 63; assert.equal(def.groove.transport.start(x.g.ctx).length, 1, 'P64 has no program change');
  assert.equal(obj('pattern').slots.recall(3, 15, x.g.ctx), null);
});

test('XBase09: a kit goes into all steps of a pattern', async () => {
  const x = device(), kit = u8(Array.from({ length: 21 }, (_, i) => i + 1)), api = { ...x.api, data: obj('pattern').init() };
  await T.kitIntoSteps(api); assert.match(x.said[0], /Read a kit/);
  x.g.setObjectData('kit', kit); await T.kitIntoSteps(api);
  const d = x.g.objectData.pattern; for (const k of [0, 15]) eq(d.slice(k * STEP, k * STEP + 17), kit.slice(0, 17)); assert.equal(d[M.P.last], 16);
});

test('XBase09: files, the monitor and the library', () => {
  const raw = T.simulate().panel()[0], items = def.libraryItems([raw]);
  assert.ok(def.recognise(raw)); assert.match(def.describe(raw), /4 patterns, 1 songs, 5 kits/); assert.match(def.describe(raw.slice(0, 99)), /incomplete/); assert.equal(def.recognise(raw.slice(0, 99)), false);
  assert.equal(items.filter((i) => i.object === 'kit').length, 4); assert.equal(items.filter((i) => i.object === 'pattern').length, 4);
  const mem = obj('memory'); eq(mem.toSyx(mem.fromSyx([raw])), raw);
  for (const key of ['pattern', 'memory']) { const o = obj(key), d = items.find((i) => i.object === key).data; eq(o.fromCommon(o.toCommon(d)).data, d); assert.ok(o.fromCommon({ osc: [] }).report.dropped.length); }
});

test('XBase09: kits translate', () => {
  const kit = obj('kit'), d = u8(Array.from({ length: 21 }, (_, i) => 10 + 11 * i)), c = kit.toCommon(d);
  assert.equal(c.kind, 'rhythm'); eq(kit.fromCommon(c, kit.init()).data.slice(0, 18), d.slice(0, 18));
  delete c.extra; const back = kit.fromCommon(c, kit.init()).data; for (const i of [1, 2, 5, 8, 9, 10]) assert.ok(Math.abs(back[i] - d[i]) <= 6, `byte ${i}: ${back[i]} for ${d[i]}`);
  const r = kit.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', sound: { osc: [{ on: true, wave: 'sine', coarse: -12 }], amp: { env: { decay: 0.5, sustain: 0 } } } }, { note: 49, name: 'Crash' }] }, d);
  assert.equal(r.data[2], 128); assert.match(r.report.dropped.join(), /1 other drum/);
  const jazz = jazbase.objects.find((o) => o.key === 'kit'), j = jazz.init(), from = kit.fromCommon(jazz.toCommon(j), d); eq(from.data.slice(0, 7), j.slice(19, 26), 'the Kick of a JazBase'); eq(from.data.slice(13, 18), d.slice(13, 18));
});
