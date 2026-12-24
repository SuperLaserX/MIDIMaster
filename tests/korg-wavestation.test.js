// Korg Wavestation, A/D and SR: the editors against their demo units. The units' own programs: korg-wavestation-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ws from '../js/devices/defs/korg-wavestation.js';
import ad from '../js/devices/defs/korg-wavestation-ad.js';
import sr from '../js/devices/defs/korg-wavestation-sr.js';
import * as C from '../js/devices/defs/korg-ws-codec.js';
import * as P from '../js/devices/defs/korg-ws-params.js';
import * as Q from '../js/devices/defs/korg-ws-seq.js';
import { EFFECTS, WAVES } from '../js/devices/defs/korg-ws-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const DEFS = { ws, ad, sr };
const { M, FN } = C;
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${a.length}/${b.length} ${d.slice(0, 10).join(', ')}`); };
const random = rng(11);
const pick = (p, d, ctx) => { const v = { ...p, ...p.dynamic?.(d, ctx) }; if (v.hidden && !p.hidden) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };

/** The editor joined to its demo unit. */
function demo(key) {
  const def = DEFS[key], sim = def.simulate(), sent = [];
  Object.assign(def._unit, { api: null, ready: null, live: { perf: false, patch: false }, part: 0, at: { perf: [0, 0], patch: [0, 0], seq: null, setup: 0 }, setups: null, put: null, heard: {}, jobs: {} });
  const one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); };
  const g = {
    objectData: {}, loadedKeys: new Set(), deviceId: 0, transport: { output: { name: key } }, setBusy() {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); },
    client: { request: async (q, o) => { const got = []; for (const raw of one(q)) { if (o.collect) { if (o.collect(null, raw)) { got.push({ raw }); if (o.complete(got)) return { messages: got }; } } else if (o.match(null, raw)) return { raw }; } throw new Error('No reply'); } },
  };
  const ctx = { get deviceId() { return g.deviceId; }, names: {}, data: g.objectData };
  const api = { g, ctx, send: (o) => list(o).forEach(one), setData() {}, toast() {}, confirm: async () => true };
  const obj = Object.fromEntries(def.objects.map((o) => [o.key, o]));
  return { def, sim, st: sim.state, g, ctx, api, obj, sent, load: async (k) => { g.setObjectData(k, await obj[k].fetch(api)); return g.objectData[k]; } };
}

for (const key of Object.keys(DEFS)) {
  const u = C.UNITS[key];
  test(`${u.name}: every change reaches the demo unit as the page shows it`, async () => {
    const T = demo(key), { obj, api, ctx, st, g } = T;
    await T.load('global');
    for (const k of ['perf', 'patch']) { await T.load(k); api.send(obj[k].sendAll.build(g.objectData[k], ctx)); }
    for (let r = 0; r < 2; r++) for (const k of ['perf', 'patch', 'global']) for (const p of obj[k].params) {
      const d = g.objectData[k], v = pick(p, d, ctx);
      if (v === null || ['channel', 'parameters'].includes(p.key) || !writeShown(d, p, v, ctx)) continue;
      api.send(obj[k].sendParam(p, readParam(d, p), d, ctx));
      same(k === 'global' ? st.global : st[k], d, `${k} ${p.key} = ${v}`);
      if (k === 'perf') T.def._unit.live.patch = false;
      if (k === 'patch') T.def._unit.live.patch = true;
    }
  });

  test(`${u.name}: stores change one place of a bank`, async () => {
    const T = demo(key), { obj, api, ctx } = T, last = C.ramBanks(u).at(-1);
    for (const [k, b, i, d] of [['perf', last, 49, P.initPerf()], ['patch', last, 34, C.derive(P.initPatch())], ['seq', last, 31, Q.initSeq('NEW')], ['setup', 0, u.sr ? 31 : 15, P.initSetup(u)]]) {
      const s = obj[k].slots, near = await s.fetch(api, b, i - 1);
      api.send(s.store(b, i, ctx, d));
      assert.ok(await s.stored(api, b, i, d), k);
      same(await s.fetch(api, b, i), d, k); same(await s.fetch(api, b, i - 1), near, `${k} before`);
    }
    assert.ok(!u.banks.some(([, kind], b) => kind === 'ROM' && obj.patch.slots.writable(b)), 'ROM banks are not written');
    T.st.protect = 1;
    await assert.rejects(obj.seq.slots.stored(api, last, 1, Q.initSeq('X')), /Memory Protect/);
  });

  test(`${u.name}: complete dump by bank, and what the library makes of it`, async () => {
    const T = demo(key), kinds = {};
    for (const s of T.def.fullDump) {
      assert.ok(s.entry && s.seconds, s.label);
      const got = list(s.bytes(T.ctx)).flatMap((m) => (T.sim.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r))).filter(s.accept);
      assert.equal(got.length, s.expect, s.label);
      assert.ok(got.every(T.def.recognise));
      for (const i of T.def.libraryItems(got)) if (i.object) kinds[i.object] = (kinds[i.object] || 0) + 1;
    }
    const n = u.banks.filter(([, k]) => k !== 'CARD').length;
    assert.deepEqual([kinds.perf, kinds.patch, kinds.seq, kinds.setup, kinds.global, kinds.scale, kinds.map], [50 * n, 35 * n, 32 * n, u.sr ? 32 : 16, 1, 1, 1]);
  });

  test(`${u.name}: translators keep the sound within the family`, () => {
    const T = demo(key);
    for (const [k, d] of [['patch', T.st.banks[0].patches[1]], ['perf', T.st.banks[0].perfs[1]], ['seq', Q.unpackBank(T.st.banks[0].seqs)[2]], ['setup', T.st.setups[1]]]) {
      const o = T.obj[k], back = o.fromCommon(o.toCommon(d));
      same(back.data ?? back, d, k);
    }
  });
}

test('messages: sums, changes, identities, one model beside another', () => {
  const d = P.initPatch(), m = M.patch(3, 1, 7, d), p = C.parse(m);
  assert.ok(p.good && p.ch === 3); assert.deepEqual(p.head, [1, 7]); same(p.data, d, 'patch');
  m[20] ^= 1; assert.ok(!C.parse(m).good, 'a damaged one is seen');
  assert.deepEqual([...M.param(0, 0x15b, -12)], [0xf0, 0x42, 0x30, 0x28, 0x41, 0x5b, 2, 0x2d, 0x31, 0x32, 0, 0xf7]);
  // as the unit writes them: a sign before every number, 7F before 0
  assert.deepEqual([[0x2b, 0x36], [0x2d, 0x32], [0x7f, 0x30]].map((t) => C.parse(Uint8Array.from([0xf0, 0x42, 0x30, 0x28, 0x41, 0x2f, 0, ...t, 0, 0xf7])).value), [6, -2, 0]);
  const ids = Object.values(DEFS).map((x) => Uint8Array.from(x.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]));
  assert.deepEqual(Object.values(DEFS).map((x) => ids.map((r) => !!x.identity(r))), [[true, false, false], [false, true, false], [false, false, true]]);
  assert.ok(sr.recognise(M.req(0, FN.setupSelectSr, 20)) && !ws.recognise(M.req(0, FN.setupSelectSr, 20)));
});

test('effects: every value of every effect fits its bytes and no other setting\'s', () => {
  assert.deepEqual([EFFECTS.length, WAVES.length], [56, 484]);
  for (let t = 2; t < 58; t++) {
    const d = P.initPerf(); P.setFxType(d, P.FX_AT, 0, t);
    const fields = P.fxFields(d, P.FX_AT, 0), at = P.FX_AT + 5, read = () => fields.map((f) => P.readPlaces(d, at, f[6], f[3] < 0));
    assert.equal(P.fxType(d, P.FX_AT, 0), t);
    fields.forEach((f, k) => { for (const v of [f[3], f[4]]) { const want = read(); want[k] = v; P.writePlaces(d, at, f[6], v); assert.deepEqual(read(), want, `${t} ${f[1]} ${v}`); } });
    if (t > 55) assert.equal(P.fxType(d, P.FX_AT, 1), t, 'a stereo vocoder takes both');
  }
});

test('what goes together: structure, SR wave banks, limits, routing', () => {
  const T = demo('ws'), by = (o) => Object.fromEntries(o.params.map((p) => [p.key, p]));
  const d = P.initPatch(), pa = by(T.obj.patch); d[86] = 0; writeShown(d, pa.aCutoff, 41, T.ctx);
  writeShown(d, pa.structure, 1, T.ctx); assert.equal(readParam(d, pa.cCutoff), 41, 'C starts as a copy of A');
  const S = demo('sr'), ps = by(S.obj.patch), e = P.initPatch();
  writeShown(e, ps.aBank, 0, S.ctx); assert.deepEqual(P.oscWave(e, 0), { bank: 0, wave: 0 }, 'other banks hold sequences only');
  writeShown(e, ps.aWave, 400, S.ctx); assert.deepEqual(P.oscWave(e, 0), { bank: 2, wave: 400 });
  const f = P.initPerf(), pp = by(T.obj.perf); writeShown(f, pp.p0KeyLo, 90, T.ctx); writeShown(f, pp.p0KeyHi, 40, T.ctx); assert.equal(readParam(f, pp.p0KeyLo), 40);
  writeShown(f, pp.fxRouting, 1, T.ctx); assert.equal(f[18], 0xbb);
});

test('wave sequences: a bank packed and unpacked, the pool of 500 steps, the EX waves', () => {
  const recs = Array.from({ length: 32 }, (_, i) => Q.settle(Q.withSteps(Q.initSeq(`S${i}`), Array.from({ length: 1 + (i % 15) }, (_, k) => ({ ...Q.NEW_STEP, wave: Q.ROM_WAVE | (32 + i * 15 + k), semi: k - 7, dur: 5 + k })))));
  const b = Q.packBank(recs);
  Q.unpackBank(b).forEach((r, i) => same(r, recs[i], `sequence ${i}`));
  assert.equal(Q.getStep(Q.withSteps(recs[0], [{ ...Q.NEW_STEP, wave: Q.ROM_WAVE | 500, semi: -24 }]), 0).wave, Q.ROM_WAVE | 500);
  assert.equal(Q.packBank([Q.withSteps(recs[0], Array(255).fill(Q.NEW_STEP)), Q.withSteps(recs[1], Array(246).fill(Q.NEW_STEP))]), null, '501 steps do not fit');
});

test('panel changes: the part, the oscillators and what is ignored', async () => {
  const T = demo('ws'), { obj, api, g, ctx } = T; await T.load('perf'); const d = await T.load('patch'); d[86] = 1; api.send(obj.patch.sendAll.build(d, ctx));
  const hear = (no, v) => { const m = M.param(0, no, v); T.def.parse(m); return obj.patch.receive(m, d); };
  const cut = (x) => [0, 1, 2, 3].map((o) => x[C.oscAt(o) + 66]);
  hear(0x4f, 2); const c = cut(d); assert.deepEqual(cut(hear(0x5d, 5)), [c[0], c[1], 5, c[3]]);
  hear(0x4f, -1); assert.deepEqual(cut(hear(0x5d, 6)), [6, c[1], 6, c[3]], 'ALL: those of the structure');
  T.def.parse(P.change(0, 0x38, 4)); assert.equal(hear(0x5d, 7), null, 'another part');
});
