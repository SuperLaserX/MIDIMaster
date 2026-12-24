// Casio FZ-1 / FZ-10M / FZ-20M editors (js/devices/defs/casio-fz1-common.js): the bytes, the demo unit, settings, samples, WAV,
// the library. The checks against the units' own code: casio-fz1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fz1 from '../js/devices/defs/casio-fz1.js';
import fz10m from '../js/devices/defs/casio-fz10m.js';
import fz20m from '../js/devices/defs/casio-fz20m.js';
import * as D from '../js/devices/defs/casio-fz1-common.js';
import { requestAndRecord } from '../js/devices/generic/fulldump.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((x, i) => x === b[i]), m || `${a.length} / ${b.length} bytes, first at ${a.findIndex((x, i) => x !== b[i])}`), DEFS = [fz1, fz10m, fz20m];
const par = (o, key) => o.params.find((p) => p.key === key);
function device(def, { spoil = (b) => b } = {}) {
  const T = def._test, sim = def.simulate(), sent = [], said = [], subs = new Set(), o = Object.fromEntries(def.objects.map((x) => [x.key, x])); Object.assign(T.cur, { voice: 0, bank: 0, g: null, auto: false });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); } }, ctx = { loaded: g.loadedKeys, data: g.objectData }; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) [...subs].forEach((f) => f(m)); };
  g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = (k) => ({ g, ctx, obj: o[k], get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  const read = async (k, what = 'all') => { answers = [{ what }]; g.loadedKeys.delete(k); g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; };
  const set = (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); for (const m of [].concat(o[k].sendParam(p, v, d, ctx) ?? [])) go(m); return d; };
  return { def, T, sim, g, o, ctx, sent, said, read, set, act: async (k, label, ...a) => { answers = a; await o[k].actions.find((x) => x.label === label).run(api(k)); } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const values = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max, Math.round((p.min + p.max) / 2) || 0]);

test('FZ: every value of a voice and of the effect settings is kept, alone', () => {
  const v0 = D.newVoice(2000, 'X'); for (const [k, v] of [['aEnd', 7], ['fEnd', 7]]) par({ params: D.VOICE_PARAMS }, k).set(v0, v);
  const tied = { start: ['stop'], stop: ['start'], aEnd: ['aSus'], fEnd: ['fSus'] };
  for (const [params, d0] of [[D.VOICE_PARAMS, v0], [D.EFFECT_PARAMS, D.initEffect()]]) for (const p of params) for (let v of values(p)) {
    if (p.key === 'mem' && (v === 0 || v === 0x13)) continue; if (p.max === D.MAX_WORDS && v > 2000) v = 1500;
    const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
    for (const q of params) if (q !== p && !tied[p.key]?.includes(q.key) && !(/^lt/.test(p.key) && /^lt/.test(q.key))) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`);
  }
});

test('FZ: every value of an area is kept, alone; taking an area out moves the others up', () => {
  const o = fz1.objects.find((x) => x.key === 'bank'), d0 = D.newBank('B'); par(o, 'areas').set(d0, 64); assert.equal(D.areasOf(d0), 64); const some = o.params.filter((p) => /^(common|area1|area2|area64)$/.test(p.section));
  for (const p of o.params.filter((q) => /^area(1|64)$/.test(q.section))) for (const v of values(p)) { const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${p.key} ${v}`); for (const q of some) if (q !== p) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`); }
  assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
});

test('FZ: rates and levels as its display counts them, directions as it works them out', () => {
  const P = Object.fromEntries(D.VOICE_PARAMS.map((p) => [p.key, p])), d = D.newVoice(100, 'X');
  for (let v = 0; v < 100; v++) for (const k of ['aR3', 'aL3']) { P[k].set(d, v); assert.equal(P[k].get(d), v); }
  P.aEnd.set(d, 4); for (const [i, v] of [[1, 50], [2, 80], [3, 20], [4, 20]]) P[`aL${i}`].set(d, v); assert.deepEqual([122, 123, 124, 125].map((o) => d[o] >> 7), [0, 0, 1, 1]); assert.equal(D.keyName(60), 'C04'); assert.equal(D.keyName(0), 'C-1'); assert.equal(D.keyName(61), '#C04');
});

test('FZ: a voice moves with its points, flags kept; a sample round-trips as messages and as WAV', () => {
  const d = D.newVoice(1000, 'MOVE'), P = Object.fromEntries(D.VOICE_PARAMS.map((p) => [p.key, p])); for (const [k, v] of [['ls2', 100], ['le2', 900], ['lf2', 77], ['ln2', 1], ['start', 5], ['stop', 995]]) P[k].set(d, v);
  const m = D.moveVoice(d, 70000); for (const [k, v] of [['ls2', 100], ['le2', 900], ['lf2', 77], ['ln2', 1], ['start', 5], ['stop', 995]]) assert.equal(P[k].get(m), v, k); eq(D.moveVoice(m, 0), d); assert.equal(P.ls2.get(D.moveVoice(d, 0, 50)), 50);
  for (const def of DEFS) { const o = def.objects.find((x) => x.key === 'sample'), s = D.makeSample(d, new Uint8Array(2000).map((_, i) => i * 7)); const l = o.toSyx(s); for (const b of l) assert.ok(def.recognise(b) && def.describe(b)); eq(o.fromSyx(l), s); assert.equal(def.libraryItems(l)[0].name, 'MOVE'); }
  const f = Float32Array.from({ length: 500 }, (_, i) => Math.sin(i / 9)), s = D.fromFloats(f, 18000, 'SINE', { start: 100, end: 399 }), w = parseWav(writeWav([D.toInt16(s)], 18000, { start: 100, end: 399 }).buffer ?? writeWav([D.toInt16(s)], 18000, null)); assert.equal(w.sampleRate, 18000); assert.equal(w.frames, 500); assert.equal(P.lt1.get(s), 0); assert.deepEqual([P.ls1.get(s), P.le1.get(s)], [100, 400]);
});

test('FZ demo: everything read, settings changed on two pages go out together, the samples stay', () => fast(async () => {
  for (const def of DEFS) {
    const x = device(def), before = u8(x.sim.state.memory); eq((await x.read('memory')).subarray(0, before.length), D.packed(before)); await x.read('voice'); await x.read('bank'); const n = x.sent.length;
    x.set('voice', 'cutoff', 21); x.set('voice', 'tune', -30); x.set('bank', 'level1', 55); assert.equal(x.sent.length, n, 'nothing goes out by itself'); x.T.cur.voice = 1; await x.read('voice'); assert.equal(D.voiceName(x.g.objectData.voice), 'THUMP'); x.set('voice', 'lfoRate', 99);
    await x.act('voice', 'Send settings'); const now = x.sim.state.memory; assert.equal(D.voiceIn(now, 0)[118], 21); assert.equal(D.voiceIn(now, 1)[160], 99); assert.equal(D.bankIn(now, 0)[450], 72); eq(D.wavesIn(now), D.wavesIn(before)); eq(D.voiceIn(now, 2), D.voiceIn(before, 2)); assert.equal(x.T.stateOf(x.g).dirty, false);
  }
}));

test('FZ demo: nothing goes out before a read, and settings with other samples are refused', () => fast(async () => {
  const x = device(fz1); x.g.setObjectData('voice', D.newVoice(10)); await x.act('voice', 'Send settings'); assert.equal(x.sent.length, 0); assert.match(x.said[0], /Read the FZ-1 first/);
  await x.read('memory'); const m = x.g.objectData.memory; m[8 * 656 + 4] ^= 1; const n = x.sent.length; await x.act('memory', 'Send settings'); assert.equal(x.sent.length, n); assert.match(x.said.at(-1), /other samples/);
}));

test('FZ demo: a sample over another, put back; damaged blocks come and go again; a silent unit is said', () => fast(async () => {
  let k = 0; const x = device(fz10m, { spoil: (b) => { if (b[5] === 0x74 && ++k % 9 === 4) { b = u8(b); b[9] ^= 1; } return b; } }), before = u8(x.sim.state.memory); await x.read('memory'); x.g.setObjectData('sample', D.makeSample(D.newVoice(700, 'A'), new Uint8Array(1400).fill(3)));
  await x.act('sample', 'Send sample', { to: '1', name: 'new name_' }); assert.equal(D.voiceName(D.voiceIn(x.sim.state.memory, 1)), 'NEW NAME'); eq(x.g.objectData.memory.subarray(0, D.SET), x.sim.state.memory.subarray(0, D.SET)); await x.act('sample', 'Put back'); eq(D.sampleIn(x.sim.state.memory, 1), D.sampleIn(before, 1)); eq(D.sampleIn(x.sim.state.memory, 2), D.sampleIn(before, 2));
  const deaf = device(fz1, { spoil: () => null }); await assert.rejects(deaf.read('effect'), /REMOTE MODE/); const cut = device(fz1), n = cut.sent.length; cut.g.client.sendAt = ((go) => (b) => { if (b[5] !== 0x72 || cut.sent.length < 40) go(b); })(cut.g.client.sendAt); await assert.rejects(cut.read('memory'), /stopped sending/); assert.equal(cut.g.loadedKeys.has('memory'), false); assert.equal(n, 0);
}));

test('FZ demo: effect values go out one by one and come in from the panel', () => fast(async () => {
  const x = device(fz1); await x.read('effect'); x.set('effect', 'bend', 12); assert.deepEqual([...x.sent.at(-1)], [0xf0, 0x44, 2, 0, 0x70, 0x78, 0, 96, 0xf7]); const o = x.o.effect, d = o.receive(D.frame(0, 0x78, 7, 33), x.g.objectData.effect); assert.equal(readParam(d, par(o, 'wheelLevel')), 33);
}));

test('FZ demo: the complete dump answers block by block and gives one entry with its banks and voices', async () => {
  const x = device(fz20m); x.g.transport.on('sysex', (raw) => { const a = x.def.answer(raw, x.ctx); if (a) queueMicrotask(() => x.g.client.sendAt(a)); });
  const got = await requestAndRecord({ transport: x.g.transport, client: x.g.client, ctx: x.ctx }, x.def.fullDump[0]), items = x.def.libraryItems(got); assert.deepEqual(items.map((i) => i.object), ['memory', 'bank', 'bank', 'sample', 'sample', 'sample']); eq(items[0].data.subarray(0, D.SET), D.packed(x.sim.state.memory).subarray(0, D.SET)); assert.equal(x.T.cur.auto, false);
  const hole = got.slice(); hole.splice(6, 1); assert.equal(x.def.libraryItems(hole).length, 0); assert.match(x.def.skipOnSend(got[1]), /Memory or Sample/);
});

test('FZ: a voice through the shared model: whole on an FZ, the sample of its place kept; its sound from elsewhere', () => {
  const o = fz1.objects.find((x) => x.key === 'voice'), v = D.newVoice(800, 'LEAD'); par(o, 'cutoff').set(v, 44); const c = o.toCommon(v), r = fz20m.objects.find((x) => x.key === 'voice').fromCommon(c, D.moveVoice(D.newVoice(300, 'OLD'), 5000)); assert.deepEqual(D.range(r.data), [5000, 5300]); assert.equal(r.data[118], 44); eq(o.fromCommon(c).data, v);
  delete c.extra; c.filter.cutoff = 0.5; const s = o.fromCommon(c, D.moveVoice(D.newVoice(300, 'OLD'), 5000)); assert.deepEqual(D.range(s.data), [5000, 5300]); assert.equal(s.data[118], 64); assert.equal(D.voiceName(s.data), 'LEAD'); assert.ok(s.report.dropped.length);
});
