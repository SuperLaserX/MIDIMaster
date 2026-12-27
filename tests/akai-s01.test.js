// Akai S01 editor (js/devices/defs/akai-s01.js): the bytes, the demo unit, samples, WAV files, the library. The checks
// against the unit's own code: akai-s01-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/akai-s01.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), [bank, sample, setup] = def.objects;
function device({ deaf = null, change = (r) => r } = {}) {
  const sim = T.simulate(), sent = [], said = [], subs = new Set(), g = { objectData: {}, loadedKeys: new Set(), setBusy() {} };
  g.client = { send: async (b) => { sent.push(b); if (deaf?.(b)) return; const r = change(sim.handle(b), b); queueMicrotask(() => { for (const m of r) [...subs].forEach((f) => f(m)); }); } };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = { g, data: null, setData(d) { this.data = d; }, confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])), toast: (t) => said.push(t) };
  return { sim, g, api, sent, said, ctx: { loaded: g.loadedKeys } };
}
const act = (l) => sample.actions.find((a) => a.label === l).run, random = (n, o = {}) => D.sampleFrom(D.fixPoints({ mode: 0, words: n, start: 5, end: n - 3, loop: 20, ...o }), Uint16Array.from({ length: n }, (_, i) => (i * 40503 + 7) & 0xffff));

test('S01: every value of every setting is kept, and leaves the others as they are', () => {
  for (const [o, d0] of [[bank, D.bankFrom(D.initAll(), { words: 1000, start: 0, end: 999, loop: 500 }, 0)], [setup, D.initSetup()]]) for (const p of o.params) {
    const r = { ...p, ...(p.dynamic?.(d0) ?? {}) }, vals = r.options ? r.options.map((x) => x[0]) : [r.min, r.max, Math.round((r.min + r.max) / 2)];
    for (const v of vals) { const d = u8(d0); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); for (const q of o.params) if (q !== p && !['start', 'end', 'loop'].includes(q.key)) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} changed ${q.key}`); if (o === setup) assert.ok(D.allOf(D.allMsg(d)), `${p.key} ${v}`); }
  }
  const h = D.fixPoints({ mode: 0, words: 100, start: 90, end: 20, loop: 500 }); assert.deepEqual([h.start, h.end, h.loop], [90, 90, 1]);
});

test('S01: a change sends the settings of all eight banks as they were read, points go to their own message', async () => {
  const x = device(); x.sim.state.all[D.initAll().length - 3] = 44; T.cur.bank = 1; const d = await bank.fetch(x.api), P = (k) => bank.params.find((p) => p.key === k), set = async (k, v) => { writeParam(d, P(k), v); for (const b of [bank.sendParam(P(k), v, d, x.ctx)].flat()) await x.g.client.send(b); };
  await set('level', 12); await set('mode', 2); await set('start', 30); assert.equal(x.sim.state.all[18 + 2], 12); assert.equal(x.sim.state.all[85], 44); assert.equal(x.sim.state.heads[1].start, 30); assert.equal(x.sim.state.heads[1].mode, 2);
  assert.throws(() => bank.sendParam(P('level'), 1, d, { loaded: new Set() }), /Read the bank first/);
  const s = await setup.fetch(x.api); writeParam(s, setup.params.find((p) => p.key === 'low3'), 60); await x.g.client.send(setup.sendParam(setup.params.find((p) => p.key === 'low3'), 60, s, x.ctx)); assert.equal(x.sim.state.all[8 + 30 + 7], 60); assert.equal(x.sim.state.all[18 + 2], 12, 'the bank keeps its level');
});

test('S01: samples: read, sent over another one, put back, erased; the wait before an answer is accepted without its F7', async () => {
  const x = device({ change: (r) => r.map((m) => (m[1] === 0x7e && m[3] === 0x7f ? u8([0xf0, 0x7e, 0, 0x7c, m[4], ...m]) : m)) }); T.cur.bank = 1; const was = await sample.fetch(x.api); eq(D.samplesOf(was), x.sim.state.waves[1]);
  await bank.fetch(x.api); const level = x.sim.state.all[20] = 61, d = random(333); x.api.data = d;
  assert.equal(await act('Send sample')(x.api), true); eq(x.sim.state.waves[1], D.samplesOf(d)); assert.equal(x.sim.state.all[20], level, 'the settings of the bank are kept'); eq(await sample.fetch(x.api), d); assert.match(x.said[0], /took the whole sample/);
  await act('Put back')(x.api); eq(await sample.fetch(x.api), was); await act('Erase bank')(x.api); assert.equal(x.sim.state.heads[1].words, 1); await assert.rejects(sample.fetch(x.api), /has no sample/);
  x.api.data = random(D.MEMORY + 1); const n = x.sent.length; await assert.rejects(act('Send sample')(x.api), /has room for/); assert.ok(!x.sent.slice(n).some((b) => b[3] === 6 || b[3] === 7), 'nothing is sent when there is no room');
});

test('S01: a damaged packet is asked for again', async () => {
  let once = 1; const x = device({ change: (r) => r.map((m) => { if (m[3] === 2 && m[1] === 0x7e && m[4] === 3 && once) { once = 0; const b = u8(m); b[40] ^= 1; return b; } return m; }) }); T.cur.bank = 2;
  eq(D.samplesOf(await sample.fetch(x.api)), x.sim.state.waves[2]); assert.ok(x.sent.some((b) => b[3] === 0x7e && b[4] === 3));
});

test('S01: files, library items, translators, monitor text', () => {
  T.cur.bank = 2; const d = random(250), msgs = D.sampleMsgs(d, 2); eq(sample.fromSyx(msgs), d); assert.equal(sample.fromSyx(msgs.slice(0, 4)), null);
  const all = D.initAll(); all[8 + 20 + 2] = 9; const b = D.bankFrom(all, { words: 250, start: 1, end: 200, loop: 9 }, 2); eq(bank.fromSyx(bank.toSyx(b)), b);
  const items = def.libraryItems([D.allMsg(all), D.headMsg(2, D.pointsOf(b)), ...msgs]); assert.deepEqual(items.map((i) => i.object), ['setup', 'bank', 'sample']); eq(items[1].data, b); eq(items[2].data, d);
  for (const [o, v] of [[bank, b], [setup, D.initSetup()], [sample, d]]) eq(o.fromCommon(o.toCommon(v), o === bank ? b : o.init()).data, v, o.key);
  const c = bank.toCommon(b); delete c.extra; const r = bank.fromCommon(c, D.initBank()); for (const k of ['level', 'release', 'coarse', 'fine', 'bend', 'one']) { const p = bank.params.find((q) => q.key === k); assert.equal(readParam(r.data, p), readParam(b, p), k); } assert.ok(r.report.dropped.length);
  for (const m of [D.allMsg(all), ...msgs]) { assert.ok(def.describe(m)); assert.ok(def.isOwn(m)); } assert.ok(def.recognise(D.allMsg(all))); assert.ok(!def.recognise(u8([0xf0, 0x47, 0, 1, 2, 0xf7])));
  const bad = D.allMsg(all); bad[7 + 1] = 101; assert.equal(D.allOf(bad), null); assert.match(def.sendQuestion([msgs[0]]), /another length/); assert.equal(def.sendQuestion([D.allMsg(all)]), null);
});
