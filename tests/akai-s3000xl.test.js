// Akai S3000XL family editors (js/devices/defs/akai-s3000xl-common.js): the bytes, the multi, the effects with their reverbs, the
// translators to and from the S3000, the demo unit. The checks against the units' own code: akai-s3000xl-emu.test.js, akai-s2000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import s3000xl from '../js/devices/defs/akai-s3000xl.js';
import s3200xl from '../js/devices/defs/akai-s3200xl.js';
import cd3000xl from '../js/devices/defs/akai-cd3000xl.js';
import { CELLS, takeStain } from '../js/devices/defs/akai-s1100-screen.js';
import s2000 from '../js/devices/defs/akai-s2000.js';
import s3000 from '../js/devices/defs/akai-s3000.js';
import s3200 from '../js/devices/defs/akai-s3200.js';
import * as Y from '../js/devices/defs/akai-s3000xl-common.js';
import { partMsg, partOf } from '../js/devices/defs/akai-s3000-common.js';
import * as S from '../js/devices/defs/akai-s1000-common.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { fullDumpSteps, stepComplete } from '../js/devices/generic/fulldump.js';

const F = Y.familyOf('s3000xl'), ALL = [s3000xl, s3200xl, cd3000xl, s2000], u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m || 'bytes differ'), msgs = (x) => (!x?.length ? [] : typeof x[0] === 'number' ? [x] : x);
const O = (def) => Object.fromEntries(def.objects.map((o) => [o.key, o])), o = O(s3000xl), par = (x, key) => x.params.find((p) => p.key === key);
function device(def = s3000xl, major = 17, minor = 0) {
  const o = O(def), sim = def.simulate(), sent = [], said = [], subs = new Set(), ctx = {}; Object.assign(def._test.cur, { program: 0, sample: 0, cat: null, kgs: null, g: null, pairs: null, fx: 0, rv: 0, known: undefined });
  const g = { ctx, objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); } }; ctx.loaded = g.loadedKeys;
  const go = (b) => { sent.push(b); for (let m of sim.handle(u8(b))) { if (m[3] === 1 && m[4] === 0x48) { m = u8(m); m[5] = minor; m[6] = major; } [...subs].forEach((f) => f(m)); } }; g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), confirm: async () => true, form: async () => null, toast: (t) => said.push(t) });
  return { sim, sent, said, ctx, g, go, api, o, read: async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; }, set: (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); for (const m of msgs(o[k].sendParam(p, v, d, ctx))) go(m); } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('every value of each object is kept, moves no other, and comes back from its messages', () => {
  for (const obj of s3000xl.objects) {
    if (['wave', 'programs', 'sample'].includes(obj.key)) continue;
    for (const kind of obj.key === 'effect' ? [0, 1, 2, 3, 4] : [0]) {
      const d0 = obj.init(); if (obj.key === 'effect') { d0[38] = kind; d0[70] = kind; } const mine = obj.params.filter((p) => !p.readOnly && !p.dynamic?.(d0, {})?.hidden && !/Sample1$|^prog_/.test(p.key)); assert.ok(mine.length > 5, obj.key);
      for (const p of obj.key === 'fxmap' ? mine.slice(0, 8) : obj.key === 'multi' ? mine.filter((q) => q.at < 2) : mine) {
        if (['fn', 'echoMode', 'room'].includes(p.key)) continue;
        for (const v of /^(fx[AB]|rv[CD])\d|^reverb$/.test(p.key) ? [0, 49] : p.options ? p.options.map((x) => x[0]) : [p.min, p.max]) {
          const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`); if (obj.key !== 'fxmap' && obj.key !== 'multi') for (const q of mine) if (q !== p && !/Fine$/.test(q.key)) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`);
          if (obj.fromSyx) { const back = obj.fromSyx(msgs(obj.toSyx(d, {}))); if (obj.key === 'program') assert.ok(F.sameProgram(back, d), p.key); else eq(back, d, `${obj.key} ${p.key} ${v}`); }
        }
      }
    }
  }
});

test('the start effects and reverbs pass unchanged; values its display cannot live with are held', () => {
  for (let i = 0; i < 50; i++) { const e = Y.effectAt(i), r = Y.reverbAt(i), df = [...Y.fixEffect(e)].map((v, j) => (v === e[j] ? '' : `${i}.${j}: ${e[j]}>${v}`)).filter(Boolean); assert.deepEqual(df, []); eq(Y.fixReverb(r), r, `reverb ${i}`); }
  const f = Y.fixEffect(new Uint8Array(96).fill(127)), w = (a) => f[a] | (f[a + 1] << 8); assert.deepEqual([w(60), w(66), w(72), w(80), w(84), w(14), f[95]], [275, 275, 670, 335, 335, 5000, 49]);
});

test('the multi: read, a program by its name, one missing, the version known first', () => fast(async () => {
  const x = device(); await x.read('multi'); assert.equal(readParam(x.g.objectData.multi, par(o.multi, 'prog_1')), 1); x.sent.length = 0; x.set('multi', 'prog_3', 2); assert.equal(x.sent.length, 1); assert.equal(S.nameAt(x.sim.state.multi, 512 + 2 * 192 + 3), s3000xl._test.cur.cat.programs[1]); x.set('multi', 'level_3', 41); assert.equal(x.sim.state.multi[512 + 2 * 192 + 23], 41);
  const d = x.g.objectData.multi; S.putName(d, 'LOST', 512 + 3 * 192 + 3); const p = par(o.multi, 'prog_4'); assert.equal(readParam(d, p), 999); assert.match(p.dynamic(d).options.at(-1)[1], /LOST \(not in the unit\)/);
  x.sent.length = 0; await o.multi.actions[0].run(x.api('multi')); const keys = x.sent.filter((m) => m[3] === 0x20).map((m) => m[5]); assert.deepEqual(keys.slice(0, 4), [0, 0, 4, 4]);
}));

test('an OS 1.06 is never sent anything of the multi: 42 stops it', () => fast(async () => {
  const x = device(s3000xl, 16, 6); await x.read('program'); await assert.rejects(() => x.read('multi'), /OS 1.50/); const d = o.multi.init(); assert.equal(msgs(o.multi.sendParam(par(o.multi, 'level_1'), 5, d, x.ctx)).length, 0); assert.equal(msgs(o.multi.sendAll.build(d, x.ctx)).length, 0); assert.equal(msgs(o.multi.nameField.send(d, x.ctx)).length, 0);
  for (const step of fullDumpSteps(s3000xl)) { const l = msgs(step.bytes(x.ctx)); for (const b of l) for (let m of x.sim.handle(u8(b))) { if (m[3] === 1) { m = u8(m); m[5] = 6; m[6] = 16; } step.end?.(m); } x.sent.push(...l); }
  assert.ok(!x.sent.some((m) => m[3] === 0x41 || m[3] === 0x42)); assert.match(s3000xl.skipOnSend(msgs(o.multi.toSyx(d))[0]), /1\.50/); const y = device(s3000xl); assert.ok(y); assert.match(s3000xl.skipOnSend(msgs(o.multi.toSyx(d))[0]), /open the Multi page/);
}));

for (const def of [s3000xl, s2000]) test(`${def === s2000 ? 'S2000' : 'S3000XL'}: the complete dump holds everything and restores it`, () => fast(async () => {
  const x = device(def); await x.read('program'); x.sim.state.pairs[5] = 11; x.sim.state.multi[512 + 23] = 7; const all = [];
  for (const step of fullDumpSteps(def)) { assert.ok(step.end || !step.group || step.entry); const r = msgs(step.bytes(x.ctx)).flatMap((b) => x.sim.handle(u8(b))).map((m) => { if (m[3] === 1) { m = u8(m); m[6] = 17; } return m; }); r.forEach((m) => step.end?.(m)); const l = r.filter((m) => step.accept(m)); if (l.length) assert.ok(stepComplete(step, l), step.label); all.push(...l); }
  const items = def.libraryItems(all), n = (k) => items.filter((i) => i.object === k).length; assert.deepEqual(['effect', 'reverb', 'fxmap', 'fxio', 'multi', 'drums'].map(n), [50, 50, 1, 1, 1, def === s2000 ? 0 : 1]); for (const m of all) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  const y = device(def); y.sim.state.pairs.fill(0); y.sim.state.multi.fill(0, 512); y.sim.state.fxMap.fill(9); y.sim.state.programs = [F.newProgram('OLD', 'SINE')]; await y.read('program');
  for (const m of all) if (!def.skipOnSend(m)) for (const b of def.rewriteOnSend(m, y.ctx) || [m]) { const w = def.awaitOnSend(b), r = y.sim.handle(b); assert.ok(r.some((q) => w.answer(q) && w.ok(q)), def.describe(b)); }
  eq(y.sim.state.pairs, x.sim.state.pairs); eq(y.sim.state.fxMap, x.sim.state.fxMap); assert.equal(y.sim.state.multi[512 + 23], 7); assert.equal(S.nameAt(y.sim.state.multi, 515), 'BASS');
}));

test('what each model has', () => {
  for (const d of ALL) { const p = O(d).program; assert.equal(par(p, 'mono').options.length, 9); assert.equal(par(p, 'filtSrc1').options.length, 15); assert.ok(par(p, 'cutoffB1') && par(p, 'kFx1') && par(p, 'fxSend')); assert.equal(par(O(d).midi, 'fxOn'), undefined); }
  assert.equal(O(s2000).drums, undefined); assert.equal(s2000.pages?.length ?? 0, 0); assert.equal(s3000xl.pages.length, 1); assert.match(par(o.program, 'on21').help, /option/); assert.equal(par(O(s3200xl).program, 'on21').help, undefined);
});

test('programs go to the S3000 and back: the way to the effects by its meaning, sample outputs counted anew', () => {
  const to = (d, from, q) => O(d).program.fromCommon(O(from).program.toCommon(q), O(d).program.init()), p = O(s3000).program.init(); p[22] = 8; p[70] = 61; p[192 + 137] = 2;
  let r = to(s3000xl, s3000, p).data; assert.deepEqual([r[22], r[113], r[114]], [255, 1, 61]); assert.equal(r[192 + 137], 1, 'effects + 2 went round to output 1'); const b = to(s3000, s3000xl, r).data; assert.deepEqual([b[22], b[70], b[113]], [8, 61, 0]); assert.equal(b[192 + 137], 2);
  const q = O(s3200).program.init(); q[22] = 9; r = to(s2000, s3200, q).data; assert.equal(r[113], 3); assert.equal(to(s3200, s2000, r).data[22], 9); const z = O(s3000).program.init(); z[22] = 3; r = to(s3000xl, s3000, z).data; assert.deepEqual([r[22], r[113], r[192 + 162]], [3, 0, 25]); assert.ok(F.sameProgram(to(s3200xl, s3000xl, r).data, r));
});

test('parts of effects go to their place; the S3000 editor leaves these dumps alone', () => {
  const m = msgs(o.reverb.toSyx(Y.reverbAt(3)))[0], p = partOf(m, 0x2e); assert.deepEqual([p.sel, p.at, p.data.length], [2, 96, 32]); assert.equal(O(s3000).effect.fromSyx([m]), null); assert.equal(o.effect.fromSyx([partMsg(0x2e, 0, 2, 0, new Uint8Array(64))]), null);
});
test('a sample is sent only as it is answered: packet by packet, a lost one again', () => {
  const sim = s3000xl.simulate(), n = 0, ask = (...x) => sim.handle(u8([0xf0, 0x7e, 0, ...x, 0xf7])), all = ask(3, n, 0); assert.equal(all.length, 1); assert.equal(all[0].length, 21);
  const a = ask(0x7f, 0), again = ask(0x7e, 0), b = ask(0x7f, 0); assert.equal(a[0][4], 0); assert.deepEqual([...again[0]], [...a[0]]); assert.equal(b[0][4], 1); assert.deepEqual(ask(0x7d, 1), []); assert.deepEqual(ask(0x7f, 1), []);
});
test('the leftover in the picture of an XL is found and taken off; a clean picture stays', () => {
  const text = new Uint8Array(CELLS); for (let c = 0; c < 30; c++) for (let y = 0; y < 64; y++) if (y % 9 > 6 ? 0 : (c * 7 + y) % 3 === 0) text[(c << 6) | y] = (c * 31 + y * 5) & 0x7e; for (let c = 0; c < 30; c++) for (let y = 16; y < 24; y++) text[(c << 6) | y] = 0; const clean = text.map((x, i) => ((i >> 6) > 9 ? 0 : x));
  const pic = Uint8Array.from(clean); for (let k = 0; k < 256; k++) [k >= 145 && k < 170 ? 0xff : 0, k >= 145 && k < 170 ? 0x5f : 0xa0].forEach((v, j) => { const i = 240 + 2 * k + j; pic[((i % 30) << 6) | Math.floor(i / 30)] ^= v; });
  assert.equal(takeStain(pic), 240); assert.deepEqual(pic, clean); assert.equal(takeStain(pic), -1); assert.deepEqual(pic, clean);
});
test('the S2000: a wider transpose, no level by message', () => {
  const p = (d, k) => d.objects.find((x) => x.key === 'midi').params.find((x) => x.key === k), d = s2000.objects.find((x) => x.key === 'midi').init(); assert.equal(p(s2000, 'mLevel'), undefined); assert.ok(p(s3000xl, 'mLevel'));
  for (const v of [-50, -10, 0, 50]) { writeShown(d, p(s2000, 'mTrans'), v, {}); assert.equal(readParam(d, p(s2000, 'mTrans')), v); } assert.equal(p(s3000xl, 'mTrans').max, 9);
});
