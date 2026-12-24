// Akai S3000 family editors (js/devices/defs/akai-s3000-common.js): the bytes, single values as parts of records, the 50 effects, the
// translators, the demo unit. The checks against the unit's own code: akai-s3000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import cd3000 from '../js/devices/defs/akai-cd3000.js';
import cd3000i from '../js/devices/defs/akai-cd3000i.js';
import s3000 from '../js/devices/defs/akai-s3000.js';
import s2800 from '../js/devices/defs/akai-s2800.js';
import s3200 from '../js/devices/defs/akai-s3200.js';
import s1000 from '../js/devices/defs/akai-s1000.js';
import * as D from '../js/devices/defs/akai-s3000-common.js';
import * as S from '../js/devices/defs/akai-s1000-common.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { fullDumpSteps, stepComplete } from '../js/devices/generic/fulldump.js';

const F = D.S3000, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m || 'bytes differ'), msgs = (x) => (!x?.length ? [] : typeof x[0] === 'number' ? [x] : x);
const O = (def) => Object.fromEntries(def.objects.map((o) => [o.key, o])), o = O(cd3000), par = (x, key) => x.params.find((p) => p.key === key);
function device(def = cd3000) {
  const o = O(def), sim = def.simulate(), sent = [], subs = new Set(), ctx = {}; Object.assign(def._test.cur, { program: 0, sample: 0, cat: null, kgs: null, g: null, effects: null, fx: 0, reverbs: null, rv: 0 });
  const g = { ctx, objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); } }; ctx.loaded = g.loadedKeys;
  const go = (b) => { sent.push(b); for (const m of sim.handle(u8(b))) [...subs].forEach((f) => f(m)); }; g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), confirm: async () => true, form: async () => null, toast() {} });
  return { sim, sent, ctx, g, go, api, read: async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; }, set: (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); for (const m of msgs(o[k].sendParam(p, v, d, ctx))) go(m); } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('every value of each object is kept and moves no other', () => {
  for (const def of [s3200, s2800, cd3000]) for (const obj of def.objects) {
    if (obj.key === 'wave' || obj.key === 'programs') continue; const kinds = obj.key === 'effect' ? [6, 7, 8, 9] : [0];
    for (const kind of kinds) {
      const d0 = obj.init(); if (kind) d0[13] = kind; const mine = obj.params.filter((p) => !p.readOnly && !p.dynamic?.(d0, {})?.hidden); assert.ok(mine.length > 4, obj.key);
      for (const p of mine) {
        if (/Sample1$|^(start|end|at\d|len\d|dwell\d|type)$/.test(p.key)) continue; const opts = /map$/.test(obj.key) ? [[0], [49]] : p.options;
        for (const v of opts ? opts.map((x) => x[0]) : [p.min, p.max]) {
          const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`); if (!/map$/.test(obj.key) || p === mine[0]) for (const q of mine) if (q !== p && !/^(left|right)Fine$/.test(q.key)) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`);
          if (obj.fromSyx) { const back = obj.fromSyx(msgs(obj.toSyx(d, {}))); if (obj.key === 'program') assert.ok(F.sameProgram(back, d), p.key); else eq(back, d, p.key); }
        }
      }
    }
  }
});

test('parts of records: item, place and count in 7 bits each', () => {
  const d = u8([0, 255, 0x5a]), m = D.partMsg(0x2a, 200, 98, 150, d, 3); eq(m.slice(0, 12), [0xf0, 0x47, 3, 0x2a, 0x48, 72, 1, 98, 22, 1, 3, 0]); const p = D.partOf(m, 0x2a); assert.deepEqual([p.item, p.sel, p.at], [200, 98, 150]); eq(p.data, d);
  assert.equal(D.partOf(m, 0x28), null); const bad = u8(m); bad[13] = 16; assert.equal(D.partOf(bad, 0x2a), null); assert.equal(D.partOf(D.partMsg(0x2e, 0, 1, 0, []), 0x2e).data.length, 0);
});

test('live edits are parts of a record, a keygroup\'s with its number; the effects switch loads the effect anew', () => fast(async () => {
  const x = device(); await x.read('program'); x.sent.length = 0; x.set('program', 'ampAttack1', 41); x.set('program', 'loudness', 33); assert.deepEqual(x.sent.map((m) => m[3]), [0x2a, 0x28]);
  const p = x.sim.state.programs[0]; assert.equal(readParam(p, par(o.program, 'ampAttack1')), 41); assert.equal(readParam(p, par(o.program, 'loudness')), 33);
  await x.read('midi'); x.sent.length = 0; x.set('midi', 'fxOn', 0); assert.equal(x.sent.at(-1)[3], 0x2e); assert.equal(x.sent.at(-1).length, 13);
}));

test('effects: read with the gaps between them, edited in place, too large values held', () => fast(async () => {
  const x = device(); const e = await x.read('effect'); eq(e, D.effectAt(0)); cd3000._test.cur.fx = 49; eq(await x.read('effect'), D.effectAt(49)); x.set('effect', 'output', 12); assert.equal(x.sim.state.effects[64 * 49 + 15], 12); eq(x.sim.state.effects.subarray(0, 64 * 49), new Uint8Array(Array.from({ length: 49 }, (_, i) => [...D.effectAt(i)]).flat()));
  await x.read('fxmap'); x.set('fxmap', 'fx127', 49); assert.equal(x.sim.state.fxMap[127], 49); assert.equal(x.sim.state.fxMap[126], 0);
  const f = D.fixEffect(new Uint8Array(64).fill(127)); assert.equal(f[13], 9); assert.equal(f[27] | (f[28] << 8), 999); assert.equal(f[45] | (f[46] << 8), 180); assert.equal(f[16], 50); for (let i = 0; i < 50; i++) { eq(D.fixEffect(D.effectAt(i)), D.effectAt(i)); eq(D.fixReverb(D.reverbAt(i)), D.reverbAt(i)); }
  const r = D.reverbAt(25); r[32] = 222; eq(D.fixReverb(r), r); r[32] = 150; assert.equal(D.fixReverb(r)[32], 99);
}));

test('translators: whole within the family, from an S1000 with its keygroups, the envelopes from elsewhere', () => {
  const p = o.program.init(); for (const [k, v] of [['ampAttack1', 20], ['cutoff1', 60], ['resonance1', 9], ['velLoud', 30], ['lfoRate', 33]]) writeShown(p, par(o.program, k), v, {});
  const c = o.program.toCommon(p); assert.ok(F.sameProgram(o.program.fromCommon(c, o.program.init()).data, p)); delete c.extra; const r = o.program.fromCommon(c, o.program.init()); for (const k of ['ampAttack1', 'cutoff1', 'resonance1', 'velLoud', 'lfoRate']) assert.equal(readParam(r.data, par(o.program, k)), readParam(p, par(o.program, k)), k); assert.ok(r.report.dropped.some((t) => /waves/.test(t)));
  const a = O(s1000), q = S.joinProgram(S.newHead('OLD ONE'), ['KICK', 'SNARE'].map((n) => S.newKeygroup(n))); writeShown(q, par(a.program, 'ampDecay2'), 44, {}); writeShown(q, par(a.program, 'cutoff1'), 70, {});
  const n = o.program.fromCommon(a.program.toCommon(q), o.program.init()).data; assert.equal(S.nameAt(n), 'OLD ONE'); assert.equal(F.count(n), 2); assert.equal(readParam(n, par(o.program, 'ampDecay2')), 44); assert.equal(readParam(n, par(o.program, 'cutoff1')), 70);
  const back = a.program.fromCommon(o.program.toCommon(n), a.program.init()); assert.equal(readParam(back.data, par(a.program, 'cutoff1')), 70);
});

test('waves go both ways between the S1000 and the CD3000', () => {
  const a = O(s1000), w = S.initWave(700, 'TONE'); for (let i = S.REC; i < w.length; i++) w[i] = (i * 31) & 255; const n = o.wave.fromCommon(a.wave.toCommon(w), o.wave.init()).data; eq(n.subarray(192), w.subarray(150)); const b = a.wave.fromCommon(o.wave.toCommon(n), a.wave.init()).data; eq(b.subarray(150), w.subarray(150)); assert.equal(S.nameAt(b), 'TONE');
});

for (const def of [cd3000, s3200]) test(`the complete dump holds the 50 effects${def === s3200 ? ' and reverbs' : ''} and their numbers; sent back they are the same`, () => fast(async () => {
  const x = device(def); await x.read('program'); const all = [];
  for (const step of fullDumpSteps(def)) { assert.ok(step.end || !step.group || step.entry); const l = msgs(step.bytes(x.ctx)).flatMap((b) => x.sim.handle(u8(b))).filter((m) => step.accept(m)); if (l.length) assert.ok(stepComplete(step, l), step.label); all.push(...l); }
  const items = def.libraryItems(all), n = (k) => items.filter((i) => i.object === k).length; assert.equal(n('effect'), 50); assert.equal(n('fxmap'), 1); assert.equal(n('reverb'), def === s3200 ? 50 : 0); assert.equal(n('program'), x.sim.state.programs.length); assert.equal(n('sample'), x.sim.state.samples.length); for (const m of all) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  const y = device(def); y.sim.state.effects.fill(0); y.sim.state.fxMap.fill(9); y.sim.state.reverbs?.fill(0); y.sim.state.programs = [F.newProgram('OLD', 'SINE')]; await y.read('program'); def.sendQuestion(all);
  for (const m of all) if (!def.skipOnSend(m)) for (const b of def.rewriteOnSend(m, y.ctx) || [m]) { const w = def.awaitOnSend(b), r = y.sim.handle(b); assert.ok(r.some((q) => w.answer(q) && w.ok(q)), def.describe(b)); }
  if (def === s3200) eq(y.sim.state.reverbs, x.sim.state.reverbs); eq(y.sim.state.effects, x.sim.state.effects); eq(y.sim.state.fxMap, x.sim.state.fxMap); assert.equal(y.sim.state.programs.length, x.sim.state.programs.length + 1);
}));

test('what each model has: outputs, the second filter board, reverbs', () => {
  const opts = (d) => par(O(d).program, 'mono').options.length, keys = (d) => new Set(O(d).program.params.map((p) => p.key)); assert.deepEqual([s2800, s3000, cd3000, cd3000i, s3200].map(opts), [4, 10, 10, 10, 12]);
  for (const d of [s2800, s3000, cd3000i]) { assert.ok(!keys(d).has('cutoffB1')); assert.equal(O(d).reverb, undefined); assert.equal(par(O(d).program, 'filtSrc1').options.length, 14); } assert.ok(keys(s3200).has('toneSlope1') && keys(s3200).has('auxR41') && O(s3200).reverb); assert.equal(par(O(s3200).program, 'filt2Src3').options[14][1], 'Envelope 3');
});

test('a program goes from one model to another: outputs by their meaning, what is missing is said', () => {
  const p = O(s3200).program.init(), to = (d, q = p, from = s3200) => O(d).program.fromCommon(O(from).program.toCommon(q), O(d).program.init()); writeShown(p, par(O(s3200).program, 'mono'), 10, {}); writeShown(p, par(O(s3200).program, 'cutoffB1'), 44, {});
  let r = to(s3000); assert.equal(r.data[22], 8); assert.ok(r.report.dropped.some((t) => /second filter/.test(t))); r = to(s2800); assert.equal(r.data[22], 2); r = to(s3200); assert.equal(r.data[22], 10); assert.equal(readParam(r.data, par(O(s3200).program, 'cutoffB1')), 44);
  const q = O(s2800).program.init(); q[22] = 2; assert.equal(to(s3000, q, s2800).data[22], 8); q[22] = 1; assert.equal(to(s3000, q, s2800).data[22], 1); q[22] = 255; assert.equal(to(s3200, q, s2800).data[22], 255);
});

test('OS 1.00 gets whole records, and a program replaced leaves no hole', () => fast(async () => {
  const x = device(s3200), t = x.sim.handle; x.sim.handle = (b) => t.call(x.sim, b).map((m) => { if (m[3] === 1 && m[4] === 0x48) { m = u8(m); m[5] = 0; m[6] = 11; } return m; }); await x.read('program'); x.sent.length = 0; x.set('program', 'ampAttack1', 41); x.set('program', 'loudness', 33); assert.deepEqual(x.sent.map((m) => m[3]), [9, 7]);
  const names = () => x.sim.state.programs.map((p) => S.nameAt(p)).sort().join(), one = F.newProgram('SHORT', 'SINE'), before = x.sim.state.programs.length; x.g.objectData.program = one; await x.read('programs'); const two = x.sim.state.programs.findIndex((p) => F.count(p) > 1);
  if (two >= 0) { s3200._test.cur.program = two; await x.read('program'); x.sent.length = 0; for (const m of msgs(O(s3200).program.sendAll.build(one, x.ctx))) x.go(m); assert.ok(x.sent.some((m) => m[3] === 0x12)); assert.equal(x.sim.state.programs.length, before); assert.match(names(), /SHORT/); }
}));

test('the S1000 editor and the CD3000 editor each leave the other\'s dumps alone', () => {
  const p = msgs(o.program.toSyx(o.program.init(), {})), q = msgs(O(s1000).program.toSyx(O(s1000).program.init(), {})); assert.equal(O(s1000).program.fromSyx(p), null); assert.equal(o.program.fromSyx(q), null);
});
