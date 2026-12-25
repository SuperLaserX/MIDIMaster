// Roland S-220 editor (js/devices/defs/roland-s220.js, roland-s10-common.js): what it has more than the S-10, the demo
// unit, samples, WAV files, S-10 samples. The checks against the unit's own program: roland-s220-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { S220_PERF, initPerf2, WAVE_PARAMS } from '../js/devices/defs/roland-s220.js';
import s10 from '../js/devices/defs/roland-s10.js';
import * as D from '../js/devices/defs/roland-s10-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
const P = Object.fromEntries(WAVE_PARAMS.map((p) => [p.key, p]));
function device(ch = 0) {
  const T = def._test, sim = D.simulator(ch, S220_PERF), sent = [], said = [], subs = new Set(); Object.assign(T.cur, { place: 0, bank: 0 });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {} }, send = async (b) => { sent.push(b); for (const m of sim.handle(u8(b))) [...subs].forEach((f) => f(m)); };
  g.client = { send }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const objects = Object.fromEntries(def.objects.map((o) => [o.key, o])), ctx = { loaded: g.loadedKeys };
  const api = { g, data: null, confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])), toast: (t) => said.push(t), send, setData(d) { this.data = d; } };
  const read = async (k) => { const d = await objects[k].fetch(api); g.objectData[k] = u8(d); g.loadedKeys.add(k); return g.objectData[k]; };
  const set = async (k, key, v) => { const p = objects[k].params.find((q) => q.key === key), d = g.objectData[k]; writeParam(d, p, v); for (const m of [].concat(objects[k].sendParam(p, v, d, ctx))) if (m.length) await send(m); };
  return { T, sim, g, api, ctx, sent, said, read, set, objects };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
function noisy(st) { const d = D.initSample(st, 'NOISE', true), w = D.wordsPart(d); for (let i = 0; i < w.length; i += 2) { w[i] = (i * 7) & 127; w[i + 1] = ((i * 3) & 31) << 2; } return d; }

test('S-220: loop and address group share a byte; the second points follow Start', () => {
  const d = D.initWave(32768, 'A', true); for (const [on, set, byte] of [[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 3]]) { writeParam(d, P.type, on); writeParam(d, P.set, set); assert.equal(d[13], byte); assert.equal(readParam(d, P.type), on); assert.equal(readParam(d, P.set), set); assert.equal(D.playing(d).on, !!on); }
  writeParam(d, P.autoEnd, 9000); writeParam(d, P.autoLoop, 9000); assert.deepEqual(D.points2(d), { start: 0, end: 9000, loop: 9000 }); writeParam(d, P.start, 5000); assert.deepEqual(D.points2(d), { start: 5000, end: 9000, loop: 4000 });
  writeParam(d, P.start2, 1); assert.equal(D.points2(d).start, 0); writeParam(d, P.autoEnd, 99999); assert.equal(D.points2(d).end, 32767); assert.equal(D.points(d).start, 5000);
});

test('S-220: every setting goes into a dump and comes back, in every bank', () => {
  for (const s of D.STRUCTURES) s.parts.forEach((p) => {
    const w = D.initWave(s.per, 'Name', true); for (const q of WAVE_PARAMS) if (!q.input) writeParam(w, q, q.options ? q.options.at(-1)[0] : q.max - 3);
    D.setPoints(w, { start: 5, end: s.per - 9, loop: 77 }, 'all'); D.setPoints2(w, { end: s.per - 20, loop: 55 }); eq(D.waveOfBlock(D.blockOfWave(w, s.id, p[0]), p[0], s.per, true), w, s.name);
  });
  const perf = initPerf2(); [0x19, 0x1a, 0x1b, 0x1c, 0x31, 0x32, 0x33].forEach((i, k) => { perf[i] = [11, 22, 33, 44, 5, 1, 2][k]; }); eq(D.perfOfExtra(initPerf2(), D.extraOfPerf(perf)), perf);
});

test('S-220: pages, parts of a byte, MULTI', () => fast(async () => {
  const x = device(3), w = await x.read('wave'), p = await x.read('perf'); assert.equal(D.stateOf(x.g).ch, 3); assert.equal(w.length, 61); assert.equal(p[53], 127); assert.equal(x.objects.wave.name(w), 'PLUCK');
  await x.set('perf', 'sep1', 0); assert.equal(x.sim.state.perf[0x31], 13); await x.set('perf', 'mode', 5); assert.equal(x.sim.state.perf[57], 5); await x.read('wave'); assert.deepEqual(x.objects.wave.target.options(x.ctx).map((o) => o[1]), ['1: bank AB', '2: bank CD']);
  await x.set('perf', 'play', 36); await x.read('wave'); assert.deepEqual(x.objects.wave.target.options(x.ctx).map((o) => o[1]), ['1: bank A', '3: bank CD']); assert.equal((await x.read('perf'))[57], 0);
  const n = x.sent.length; await x.set('wave', 'set', 1); await x.set('wave', 'start2', 1); await x.set('wave', 'end', 9000); assert.equal(x.sent.length - n, 1 + 3 + 5); eq(await x.T.readWave(x.api, 0), x.g.objectData.wave);
  const all = x.objects.perf.sendAll.build(x.g.objectData.perf, x.ctx); assert.ok(!all.some((m) => m[0] !== 0xf0 || (m[6] === 16 && m[7] === 5))); assert.equal(def.gapAfter(all.find((m) => m[6] === 8 && m[7] === 0x23)), 20);
}));

test('S-220: samples both ways, WAV files, Put back', () => fast(async () => {
  const x = device(), { sample } = x.objects; x.T.cur.bank = 1; const b = await x.read('sample'); assert.equal(sample.name(b), 'THUMP'); assert.ok(D.extraOf(b));
  const d = noisy(4); await sample.actions[0].run({ ...x.api, data: d }); eq(await x.T.readSample(x.api, 4), d); assert.equal(D.stateOf(x.g).before.length, 2); await sample.actions[1].run(x.api); eq(await x.T.readSample(x.api, 1), b);
  for (const st of [0, 7, 10]) { const e = noisy(st); let zip; x.api.data = e; x.api.save = (z, name) => { zip = { name, arrayBuffer: async () => u8(z).slice().buffer }; }; x.T.saveWav(x.api); x.api.pick = async () => [zip]; x.api.data = null; await x.T.importWav(x.api); eq(x.api.data, e); }
  // a sample of the S-10, saved as WAV there, becomes one of this unit
  const old = D.initSample(0, 'OLD'); let zip; s10._test.saveWav({ data: old, toast() {}, save: (z, name) => { zip = { name, arrayBuffer: async () => u8(z).slice().buffer }; } }); x.api.pick = async () => [zip]; await x.T.importWav(x.api); eq(x.api.data, D.convertSample(old, true)); assert.match(x.said.at(-1), /another model/);
  await assert.rejects(sample.actions[0].run({ ...x.api, data: old }), /no S-220 sample/);
}));

test('S-220: files, library items, and sounds from and to the S-10', () => {
  const all = D.simulator(0, S220_PERF), msgs = def.fullDump.flatMap((s) => [].concat(s.bytes({ loaded: new Set() }))).flatMap((b) => all.handle(b)), sample = noisy(9), objs = Object.fromEntries(def.objects.map((o) => [o.key, o]));
  msgs.push(...D.sampleMsgs(sample)); const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object), ['wave', 'perf', 'sample']); assert.match(items[0].label, /bank A/); for (const m of msgs) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  for (const it of items) { const o = objs[it.object]; eq(o.fromSyx([].concat(o.toSyx(it.data))), it.data, it.object); if (o.toCommon) eq(o.fromCommon(o.toCommon(it.data), o.init()).data, it.data, it.object); }
  const old = Object.fromEntries(s10.objects.map((o) => [o.key, o])), w = D.initWave(); w[13] = 2; w[11] = 70; const c = old.wave.toCommon(w), r = objs.wave.fromCommon(c, objs.wave.init()).data; assert.equal(r[13], 2); assert.equal(r[0x39], 70); eq(old.wave.fromCommon(objs.wave.toCommon(r), old.wave.init()).data, w);
  const s = D.initSample(8, 'TWO'), t = objs.sample.fromCommon(old.sample.toCommon(s)).data; assert.ok(D.extraOf(t)); eq(old.sample.fromCommon(objs.sample.toCommon(t)).data, s); eq(s10.libraryItems(D.sampleMsgs(t))[0].data, s); eq(def.libraryItems(D.sampleMsgs(s))[0].data, t);
  const f = def.libraryItems(old.perf.toSyx(old.perf.init())); assert.equal(f[0].object, 'perf'); assert.equal(f[0].data.length, 59); eq(s10.libraryItems(objs.wave.toSyx(r))[0].data, w);
});
