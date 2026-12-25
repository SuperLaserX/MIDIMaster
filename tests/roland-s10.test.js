// Roland S-10 / MKS-100 editors (js/devices/defs/roland-s10-common.js): the bytes, the demo unit, samples, WAV files, the
// library. The checks against the units' own programs: roland-s10-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import s10 from '../js/devices/defs/roland-s10.js';
import mks from '../js/devices/defs/roland-mks100.js';
import * as D from '../js/devices/defs/roland-s10-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
const P = Object.fromEntries(D.waveParams(true).map((p) => [p.key, p]));
function device(def, { ch = 0, spoil = null } = {}) {
  const T = def._test, sim = D.simulator(ch), sent = [], said = [], subs = new Set(); Object.assign(T.cur, { place: 0, bank: 0 });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {} }, send = async (b) => { sent.push(b); for (let m of sim.handle(u8(b))) { m = spoil?.(b, m) ?? m; if (m) [...subs].forEach((f) => f(m)); } };
  g.client = { send }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const objects = Object.fromEntries(def.objects.map((o) => [o.key, o])), ctx = { loaded: g.loadedKeys };
  const api = { g, data: null, confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])), toast: (t) => said.push(t), send, setData(d) { this.data = d; } };
  const read = async (k) => { const d = await objects[k].fetch(api); g.objectData[k] = d; g.loadedKeys.add(k); return d; };
  return { T, sim, g, api, ctx, sent, said, read, objects };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
function noisy(st) { const d = D.initSample(st, 'NOISE'), w = D.wordsPart(d); for (let i = 0; i < w.length; i += 2) { w[i] = (i * 7) & 127; w[i + 1] = ((i * 3) & 31) << 2; } return d; }

test('S-10: the points keep the rules of the unit and never cross the middle of ABCD', () => {
  const d = D.initWave(32768); assert.deepEqual(D.points(d), { start: 0, end: 32767, loop: 4 });
  writeParam(d, P.loop, 40000); assert.equal(D.points(d).loop, 32767); writeParam(d, P.start, 30000); assert.deepEqual(D.points(d), { start: 30000, end: 32767, loop: 2767 });
  writeParam(d, P.end, 1000); assert.deepEqual(D.points(d), { start: 0, end: 1000, loop: 1000 }); writeParam(d, P.end, 99999); assert.equal(D.points(d).end, 32767);
  const l = D.initWave(131072); writeParam(l, P.end, 1000); assert.equal(D.points(l).end, 131071); writeParam(l, P.end, 70000); assert.equal(D.points(l).end, 70000); writeParam(l, P.start, 66000); assert.equal(D.points(l).start, 0);
});

test('S-10: the settings of a dump and of the Wave page are the same, in every bank', () => {
  for (const s of D.STRUCTURES) s.parts.forEach((p) => {
    const w = D.initWave(s.per, 'Name \u00a5'); for (const q of D.waveParams(true)) if (!q.readOnly && !q.input) writeParam(w, q, q.options ? q.options.at(-1)[0] : q.max - 3);
    D.setPoints(w, { start: 5, end: s.per - 9, loop: 77 }, 'all'); const b = D.blockOfWave(w, s.id, p[0], true); eq(D.waveOfBlock(b, p[0], s.per), w, s.name); assert.equal(D.rateOf(b), 15000);
  });
  const c = D.moveSample(noisy(7), 8); assert.deepEqual([c[0], D.blockOf(c, 1)[9], D.blockOf(c, 1)[10]], [8, 8, 3]); eq(D.waveOfBlock(D.blockOf(c, 1), 3, 32768), D.waveOfBlock(D.blockOf(noisy(7), 1), 1, 32768)); eq(D.moveSample(c, 7), noisy(7));
  assert.equal(D.moveSample(noisy(0), 4), null); assert.deepEqual(D.targetsFor(0), [0, 1, 2, 3]); assert.equal(D.PLAY.length, 123); assert.equal(D.PLAY[122], 'Velocity switch C/D-A/B');
});

test('S-10: finds its channel, reads the pages, edits one parameter a message', () => fast(async () => {
  const x = device(s10, { ch: 5 }), w = await x.read('wave'), p = await x.read('perf'); assert.equal(D.stateOf(x.g).ch, 5); assert.equal(x.objects.wave.name(w), 'PLUCK'); assert.equal(p[25], 127);
  const n = x.sent.length; for (const [o, key, v] of [['wave', 'rate1', 33], ['wave', 'end', 9000], ['perf', 'arpRate', 12], ['perf', 'play', 38], ['perf', 'arp', 1]]) { const q = x.objects[o].params.find((y) => y.key === key), d = x.g.objectData[o]; writeParam(d, q, v); for (const m of [].concat(x.objects[o].sendParam(q, v, d, x.ctx))) await x.api.send(m); }
  assert.equal(x.sent.length - n, 7); assert.equal(x.sim.state.perf[6], 12); assert.equal(x.sim.state.arp, 1); assert.deepEqual(D.PLAY[38], 'Dual B-C'); 
  await x.read('wave'); assert.deepEqual(x.objects.wave.target.options(x.ctx).map((o) => o[1]), ['1: bank B', '3: bank C']); assert.equal(x.objects.wave.name(await x.read('wave')), 'THUMP');
  const live = x.objects.wave.receive(D.sampleMsgs(noisy(0))[0], w); assert.equal(live, null); assert.equal(x.objects.perf.receive(u8([0xf0, 0x41, 5, 0x10, 0x12, 0, 16, 1, 1, 0x6e, 0xf7]), p)[26], 1);
}));

test('S-10: samples both ways, lost packets asked again, Put back', () => fast(async () => {
  let n = 0; const x = device(s10, { spoil: (b, m) => (m[4] === 0x42 && ++n === 40 ? u8([...m.slice(0, -2), m.at(-2) ^ 1, 0xf7]) : null) }), { sample } = x.objects;
  x.T.cur.bank = 1; const b = await x.read('sample'); assert.equal(sample.name(b), 'THUMP'); assert.ok(x.sent.some((m) => m[4] === 0x4e)); assert.ok(!x.sent.some((m) => m[4] === 0x4f));
  const d = noisy(4); await sample.actions[0].run({ ...x.api, data: d }); eq(await x.T.readSample(x.api, 4), d); assert.equal(D.stateOf(x.g).before.length, 2);
  x.T.cur.bank = 0; await assert.rejects(x.read('sample'), /structure AB/); await sample.actions[1].run(x.api); eq(await x.T.readSample(x.api, 1), b);
  await assert.rejects(sample.actions[0].run({ ...x.api, data: u8([1, 2, 3]) }), /no S-10 sample/);
  const deaf = device(s10); deaf.sim.state.ch = 99; await assert.rejects(deaf.read('wave'), /EXCLUSIVE/);
}));

test('S-10: WAV files: the same bytes again, and new sounds', () => fast(async () => {
  for (const st of [0, 7, 10]) {
    const x = device(s10), d = noisy(st); let zip; x.api.data = d; x.api.save = (b, name) => { zip = { name, arrayBuffer: async () => u8(b).slice().buffer }; }; x.T.saveWav(x.api); x.api.pick = async () => [zip]; x.api.data = null; await x.T.importWav(x.api); eq(x.api.data, d); assert.match(x.said.at(-1), /The same sample/);
  }
  const wav = (n, rate, loop) => { const b = writeWav([Int16Array.from({ length: n }, (_, i) => ((i * 97) % 4000) * 8 - 16000)], rate, loop); return [{ name: 'Long one 12.wav', arrayBuffer: async () => new Uint8Array(b).slice().buffer }]; };
  for (const [n, rate, loop, st, want] of [[100, 30000, null, 0, { start: 0, end: 99, loop: 4 }], [40000, 30000, { start: 100, end: 30000 }, 4, { start: 0, end: 30000, loop: 29901 }], [70000, 15000, null, 6, { start: 0, end: 69999, loop: 4 }]]) {
    const x = device(mks); x.api.pick = async () => wav(n, rate, loop); await x.T.importWav(x.api); const d = x.api.data; assert.ok(D.isSample(d)); assert.equal(d[0], st); assert.equal(D.rateOf(D.blockOf(d, 0)), rate);
    const w = D.waveOfBlock(D.blockOf(d, 0), 0, D.STRUCTURES[st].per); assert.deepEqual(D.points(w), want); assert.equal(mks.objects[2].name(d), 'LONG ONE'); assert.equal(D.valuesOf(D.wordsPart(d))[131071 % (d.length >> 2)] !== undefined, true);
  }
  const x = device(s10); x.api.pick = async () => wav(140000, 15000); await assert.rejects(x.T.importWav(x.api), /holds/);
}));

test('S-10: files, library items, translators, monitor text', () => {
  const sim = D.simulator(3).handle, asks = s10.fullDump.flatMap((s) => [].concat(s.bytes({ loaded: new Set() }))), all = D.simulator(0), msgs = asks.flatMap((b) => all.handle(b)), sample = noisy(9);
  assert.equal(sim(asks[0]).length, 0); msgs.push(...D.sampleMsgs(sample)); const items = s10.libraryItems(msgs), objs = Object.fromEntries(s10.objects.map((o) => [o.key, o]));
  assert.deepEqual(items.map((i) => i.object), ['wave', 'perf', 'sample']); for (const m of msgs) { assert.ok(s10.recognise(m)); assert.ok(s10.describe(m)); assert.ok(s10.isOwn(m)); } for (const a of asks) assert.ok(s10.isRequest(a));
  for (const it of items) { const o = objs[it.object]; eq(o.fromSyx([].concat(o.toSyx(it.data))), it.data, it.object); if (o.toCommon) eq(o.fromCommon(o.toCommon(it.data), o.init()).data, it.data, it.object); }
  eq(items[2].data, sample); assert.equal(s10.libraryItems(D.sampleMsgs(sample).slice(1)).length, 0); assert.match(s10.sendQuestion(D.sampleMsgs(noisy(0))), /Send sample/);
  const c = objs.wave.toCommon(D.initWave()); delete c.extra; const r = objs.wave.fromCommon({ ...c, name: 'Long name here' }, D.initWave()); assert.equal(objs.wave.name(r.data), 'Long name'); assert.equal(readParam(r.data, P.rate1), 127);
  const m2 = mks.objects[0], a2 = D.initWave(); writeParam(a2, P.type, 3); assert.equal(m2.fromCommon(objs.wave.toCommon(a2), m2.init()).data[13], 2);
});
