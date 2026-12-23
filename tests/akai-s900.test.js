// Akai S900 / S950 editors (js/devices/defs/akai-s900-common.js): the bytes, the demo unit, programs and keygroups, samples,
// WAV, the library. The checks against the units' own code: akai-s900-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import s900 from '../js/devices/defs/akai-s900.js';
import s950 from '../js/devices/defs/akai-s950.js';
import * as D from '../js/devices/defs/akai-s900-common.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), DEFS = [s900, s950];
const par = (o, key) => o.params.find((p) => p.key === key);
function device(def, { spoil = (b) => b } = {}) {
  const T = def._test, sim = def.simulate(), sent = [], said = [], subs = new Set(), o = Object.fromEntries(def.objects.map((x) => [x.key, x])); Object.assign(T.cur, { program: 0, sample: 0, cat: null, g: null });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); } }, ctx = { loaded: g.loadedKeys }; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) [...subs].forEach((f) => f(m)); };
  g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  const read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; };
  const set = (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); for (const m of [o[k].sendParam(p, v, d, ctx)].flat(d ? 0 : 0)) if (m?.length) go(m); return d; };
  return { def, T, sim, g, o, ctx, api, sent, said, read, set, act: async (k, label, ...a) => { answers = a; await o[k].actions.find((x) => x.label === label).run(api(k)); }, names: () => sim.state.programs.map((p) => D.nameAt(p)).join(), samples: () => sim.state.samples.map((p) => D.nameAt(p)).join() };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('S900 / S950: every value of a program, of a sample and of the settings is kept, alone', () => {
  for (const def of DEFS) for (const obj of def.objects) {
    const d0 = obj.init(); if (obj.key === 'program') writeShown(d0, par(obj, 'threshold1'), 64, {});
    for (const p of obj.params.filter((q) => !q.readOnly && (q.section ?? 'kg1') !== 'common' ? /^kg1$/.test(q.section ?? 'kg1') : !q.readOnly)) {
      if (['start', 'end', 'loop', 'softSample1', 'loudSample1'].includes(p.key)) continue;
      for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max, Math.round((p.min + p.max) / 2) + 0]) {
        const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`);
        for (const q of obj.params) if (q !== p && (q.section ?? 'kg1') !== 'kg2' && !['threshold1', 'loop'].includes(p.key) && !/Sample/.test(q.key) && p.key !== 'threshold1') assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`);
        if (obj.fromSyx) { const m = [obj.toSyx(d, {})].flat(d instanceof Uint8Array && typeof obj.toSyx(d, {})[0] !== 'number' ? 1 : 0); if (obj.key !== 'program') eq(obj.fromSyx(m), d, p.key); else assert.ok(D.sameProgram(obj.fromSyx(m), d), p.key); }
      }
    }
  }
});

test('S900 / S950: what they share is the same byte; the filter envelope and release velocity are the S950\'s', () => {
  const [a, b] = DEFS.map((d) => new Set(d.objects[0].params.filter((p) => p.section === 'kg1').map((p) => p.key)));
  assert.deepEqual([...b].filter((k) => !a.has(k)), ['fAttack1', 'fDecay1', 'fSustain1', 'fRelease1', 'fAmount1', 'relVel1']); assert.deepEqual([...a].filter((k) => !b.has(k)), ['velXfade1']);
});

test('a sample\'s points stay inside it and apart, its rate where the unit lives', () => {
  const h = D.newHeader(1000); D.setPoints(h, { start: 5000 }, 'start'); assert.deepEqual(D.points(h), { length: 1000, start: 900, end: 1000, loop: 1000 });
  D.setPoints(h, { end: 3 }); assert.deepEqual(D.points(h), { length: 1000, start: 0, end: 100, loop: 100 }); D.setPoints(h, { loop: 1 }); assert.equal(D.points(h).loop, 5);
  const e = D.newHeader(1000), sp = s900.objects.find((o) => o.key === 'sample').params, at = (k) => { const { min, max } = sp.find((p) => p.key === k).dynamic(e); return [min, max]; }; D.setPoints(e, { start: 200, end: 700 }); e[26] = 0x4c;
  assert.deepEqual([at('start'), at('end'), at('loop')], [[0, 600], [300, 1000], [5, 700]]);
  const bad = u8(h); bad.fill(255, 20, 26); bad.fill(255, 28, 40); const f = D.fixHeader(bad); assert.ok(D.points(f).end <= 1000 && D.points(f).start <= 900); bad[20] = 7500 & 255; bad[21] = 7500 >> 8; const g = D.fixHeader(bad); assert.equal(g[20] | (g[21] << 8), 8000);
});

test('live edits go to the unit\'s program only; names stay unique; the chain is always closed', () => fast(async () => {
  for (const def of DEFS) {
    const x = device(def); await x.read('program'); assert.equal(x.names(), 'BASS,KIT'); assert.equal(x.o.program.warning(x.ctx), null);
    x.sent.length = 0; x.set('program', 'attack1', 41); assert.equal(x.sent.length, 1); assert.equal(x.sim.state.programs[0][D.HEAD + 3], 41);
    const nf = x.o.program.nameField, d = nf.set(x.g.objectData.program, 'KIT'); assert.equal(nf.get(d), 'KIT-2'); const m = nf.send(d, x.ctx, x.g.objectData.program); x.sim.handle(m); x.g.objectData.program = d; assert.equal(x.names(), 'KIT-2,KIT');
    const other = D.newProgram(def === s950, 'FOREIGN', 'KICK'); x.g.objectData.program = other; x.sent.length = 0; x.set('program', 'decay1', 5); assert.equal(x.sent.length, 0); assert.match(x.o.program.warning(x.ctx), /not in the S9/);
    assert.match(x.o.program.sendAll.question(), /"KIT-2"/); D.putName(other, 'KIT'); x.sim.handle(x.o.program.sendAll.build(other, x.ctx)); assert.equal(x.names(), 'KIT-2,KIT', 'the other KIT is not lost');
    const two = new Uint8Array(D.HEAD + 2 * D.KG); two.set(other); two.fill(255, D.HEAD + 68, D.HEAD + 70); two.set(other.subarray(D.HEAD), D.HEAD + D.KG); two.fill(255, two.length - 2); const p = D.programOf(D.programMsg(two, 0)); assert.deepEqual([p[23], p[D.HEAD + 68] !== 0, p[p.length - 2], p[p.length - 1]], [2, true, 0, 0]);
  }
}));

test('keygroups added, copied and deleted; a program that does not fit is noticed', () => fast(async () => {
  const x = device(s900); x.T.cur.program = 1; await x.read('program'); await x.act('program', 'Add keygroup', { from: '0' }); let p = x.sim.state.programs[1]; assert.equal(D.count(p), 3); eq(p.subarray(D.base(2), D.base(2) + 40), p.subarray(D.base(0), D.base(0) + 40));
  await x.act('program', 'Delete keygroup', { n: '0' }); p = x.sim.state.programs[1]; assert.equal(D.nameAt(p, D.HEAD + 24), 'SNARE'); assert.equal(D.count(x.g.objectData.program), 2);
  assert.equal(x.o.program.multi.count(x.g.objectData.program), 2); assert.equal(par(x.o.program, 'low3').dynamic(x.g.objectData.program, x.ctx).hidden, true);
  await assert.rejects(async () => { for (let i = 0; i < 40; i++) await x.act('program', 'Add as new'); }, /memory is full/); assert.ok(x.sim.state.programs.length > 15); const n = x.T.cur.program; assert.ok(n < x.sim.state.programs.length);
  const big = new Uint8Array(D.HEAD + 29 * D.KG); big.set(D.newProgram(false)); x.g.setObjectData('program', big); await assert.rejects(x.act('program', 'Add as new'), /29 keygroups/); assert.throws(() => x.o.program.sendAll.build(big, x.ctx), /29 keygroups/);
}));

test('a sample: new, over another after a copy, put back; the short wave goes first; refusals', () => fast(async () => {
  const x = device(s950), d = D.initWave(3001); D.putName(d, 'TEST'); for (let i = D.HEADER; i < d.length; i++) d[i] = (i - D.HEADER) & 1 ? i % 128 : (i % 32) << 2; D.setPoints(d, { end: 2900, loop: 500 }); d[26] = 0x4c; const back = D.waveOf(D.waveMsg(d, 3)); eq(D.wavePart(back), D.wavePart(d));
  await x.read('sample'); x.g.setObjectData('wave', u8(d)); await x.act('wave', 'Send sample', { to: 'new', name: 'kick', copy: 'yes' }); assert.equal(x.samples(), 'BASS C2,KICK,SNARE,KICK-2'); let s = x.sim.state.samples[3]; assert.equal(D.wordsOf(s), 3002, 'an even number of words'); assert.deepEqual(D.points(s), { length: 3002, start: 0, end: 2900, loop: 500 });
  const old = u8(x.sim.state.samples[1]); x.sent.length = 0; x.g.setObjectData('wave', u8(d)); await x.act('wave', 'Send sample', { to: '1', name: 'KICK', copy: 'yes' }); assert.equal(x.sent.filter(D.isWave).length, 2); assert.equal(D.wordsOf(x.sim.state.samples[1]), 3002); assert.equal(x.samples(), 'BASS C2,KICK,SNARE,KICK-2');
  const p = x.sim.state.programs[1]; assert.notEqual(p[D.HEAD + 40] | p[D.HEAD + 41], 0, 'the program still finds KICK');
  await x.act('wave', 'Put back'); eq(D.wavePart(x.sim.state.samples[1]), D.wavePart(old)); assert.equal(D.nameAt(x.sim.state.samples[1]), 'KICK'); x.T.cur.sample = 1; eq(D.wavePart(await x.read('wave')), D.wavePart(old));
  D.putName(x.sim.state.samples[0], '02'); x.g.setObjectData('wave', u8(d)); await assert.rejects(x.act('wave', 'Send sample', { to: '2', name: 'S', copy: 'no' }), /Rename it first/); D.putName(x.sim.state.samples[0], 'A');
  x.sim.state.words = 10; await assert.rejects(x.act('wave', 'Send sample', { to: 'new', name: 'S', copy: 'no' }), /no room/); assert.equal(x.sim.state.samples.length, 4);
  let n = 0; const y = device(s900, { spoil: (b) => { if (!D.isWave(b) || n++) return b; b = u8(b); b[300] ^= 1; return b; } }); y.g.setObjectData('wave', u8(d)); await y.act('wave', 'Send sample', { to: 'new', name: 'NEW', copy: 'no' }); eq(D.wavePart(y.sim.state.samples[3]).subarray(0, 6002), D.wavePart(d)); assert.ok(n >= 3);
}));

test('WAV: 12 bits and the loop survive the way out and in', () => {
  const f = Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i / 20) * 0.9), d = D.fromFloats(f, 32000, 'SINE', { start: 1000, end: 1799 }); assert.deepEqual(D.points(d), { length: 2000, start: 0, end: 1800, loop: 800 });
  const p = D.points(d), w = parseWav(writeWav([D.toInt16(d)], 32000, { start: p.end - p.loop, end: p.end - 1 }).buffer ?? writeWav([D.toInt16(d)], 32000, { start: 1000, end: 1799 })); assert.equal(w.sampleRate, 32000); assert.deepEqual(w.loop, { start: 1000, end: 1799 });
  const e = D.fromFloats(w.channels[0], 32000, 'SINE', w.loop); for (let i = D.HEADER; i < d.length; i += 2) assert.ok(Math.abs(((d[i + 1] << 5) | (d[i] >> 2)) - ((e[i + 1] << 5) | (e[i] >> 2))) <= 1); eq(e.subarray(0, D.HEADER), d.subarray(0, D.HEADER));
});

test('the complete dump asks for what the unit holds and numbers it; raw samples do not go out from the library', () => fast(async () => {
  const x = device(s950); assert.equal(s950.fullDump.length, 3 + 99 + 99); await x.read('program'); const steps = s950.fullDump, results = []; assert.equal(steps.length, 3 + 2 + 3);
  for (const step of steps) { const b = step.bytes(x.ctx), got = b.length ? x.sim.handle(u8(b)) : []; if (step.end) assert.ok(got.some((m) => step.end(m))); results.push({ step, messages: got.filter((m) => step.accept(m)) }); }
  s950.afterFullDump({ results }); const all = results.flatMap((r) => r.messages); assert.equal(all.length, 2 + 2 + 3); assert.deepEqual(all.filter(D.programOf).map((m) => m[5]), [0, 1]);
  const items = s950.libraryItems(all); assert.deepEqual(items.map((i) => i.object), ['midi', 'drums', 'program', 'program', 'sample', 'sample', 'sample']); for (const m of all) { assert.ok(s950.recognise(m)); assert.ok(s950.describe(m)); }
  assert.ok(s950.skipOnSend(all[5])); assert.equal(s950.skipOnSend(all[2]), null); assert.match(s950.sendQuestion(all), /Programs go to/); const sys = u8(D.systemOf(all[0])); sys[29] = 2; assert.equal(D.systemOf(s950.rewriteOnSend(D.systemMsg(sys), x.ctx)[0])[29], 1, 'never RS232');
}));

test('translators: whole within the family, S900 and S950 their own bytes, the envelope from elsewhere', () => {
  const [a, b] = DEFS.map((d) => Object.fromEntries(d.objects.map((o) => [o.key, o]))), p = b.program.init(); for (const [k, v] of [['fAmount1', 30], ['attack1', 20], ['relVel1', 1], ['softFilter1', 60], ['velLoud1', 70], ['lfoRate1', 33]]) writeShown(p, par(b.program, k), v, {});
  const c = b.program.toCommon(p); assert.ok(D.sameProgram(b.program.fromCommon(c, b.program.init()).data, p)); const q = a.program.fromCommon(c, a.program.init()); assert.equal(q.data[D.HEAD + 34], 32); assert.equal(q.data[D.HEAD + 18] & 16, 0); assert.ok(q.report.dropped.length); assert.equal(readParam(q.data, par(a.program, 'attack1')), 20);
  delete c.extra; const r = b.program.fromCommon(c, b.program.init()); for (const k of ['fAmount1', 'attack1', 'softFilter1', 'velLoud1', 'lfoRate1']) assert.equal(readParam(r.data, par(b.program, k)), readParam(p, par(b.program, k)), k); assert.ok(r.report.dropped.some((t) => /waves/.test(t)));
  const w = D.initWave(500); eq(a.wave.fromCommon(b.wave.toCommon(w), a.wave.init()).data, w);
});
