// Roland SH-201 (from its MIDI Implementation and owner's manual): the messages printed there, every setting, patches, selecting, the
// shared model; all in the simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-sh201.js';
import { preDelay, PRESETS, CC } from '../js/devices/defs/roland-sh201-model.js';
import { readParam, writeParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { rq1, dt1, intToAddr } from '../js/core/midi/roland.js';

const T = def._test, object = (key) => def.objects.find((o) => o.key === key), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []);
function open() {
  const S = def.simulate(), ctx = { deviceId: 0x10, channel: 0, data: {}, names: {}, loaded: new Set() };
  const client = { request: async (b, { collect }) => { for (const r of S.handle(b) ?? []) collect({ raw: Uint8Array.from(r) }); } };
  return { S, ctx, api: { ctx, g: { ctx, client, demo: true, objectData: ctx.data, loadedKeys: ctx.loaded }, send: (m) => list(m).forEach((x) => S.handle(x)) } };
}
const set = (o, d, key, v, ctx) => { const p = o.params.find((x) => x.key === key), was = d.slice(); writeShown(d, p, v, ctx); return list(o.sendParam(p, v, d, ctx, was)); };

test('SH-201: the messages printed in the document', () => {
  // the document's examples 1 to 3 (p. 7-8), with its own checksums where it prints a sum that fits
  const d = object('patch').init(), ctx = { deviceId: 0x10 };
  assert.equal(hex(set(object('patch'), d, 'size', 0, ctx)[0]), 'f0 41 10 00 00 16 12 10 00 04 02 00 6a f7');
  assert.equal(hex(rq1(T.MODEL, 0x10, intToAddr(T.USER + 2 * T.STEP + 3 * 128), 5)), 'f0 41 10 00 00 16 11 20 02 03 00 00 00 00 05 56 f7');
  assert.equal(hex(def.requests[1].bytes(ctx)), 'f0 41 10 00 00 16 11 10 00 00 00 00 00 15 42 19 f7');
  assert.equal(def._test.patch.size, 1240); assert.equal(PRESETS.length, 32); assert.equal(PRESETS[31], 'INIT PATCH');
});

test('SH-201: every byte of the map has one setting', () => {
  for (const b of [T.patch, T.system]) {
    const seen = new Array(b.size).fill(0); for (const p of b.params) for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
    const free = seen.flatMap((n, i) => (n === 1 ? [] : [`${i}:${n}`])); assert.deepEqual(free, b === T.patch ? Array.from({ length: 12 }, (_, i) => `${i}:0`) : ['0:0', '1:0', '2:0']);
    assert.equal(new Set(b.params.map((p) => p.key)).size, b.params.length);
  }
  assert.equal(preDelay(125), 100); assert.equal(preDelay(50), 5); assert.equal(preDelay(60), 10); assert.equal(preDelay(100), 50);
});

test('SH-201: every setting goes into the unit; both ends', async () => {
  let n = 0;
  for (const o of def.objects) {
    const { S, ctx, api } = open(), b = T[o.key], d = await o.fetch(api);
    for (const end of [1, 0]) for (const p of o.params) {
      const v = p.options ? p.options.at(end ? -1 : 0)[0] : paramRange(p)[end ? 'max' : 'min'], out = set(o, d, p.key, v, ctx);
      assert.equal(out.length, 1, p.key); out.forEach((m) => S.handle(m)); n++; assert.equal(readParam(d, p), v, p.key); assert.doesNotMatch(String(formatParam(p, v)), /undefined|NaN/, p.key);
    }
    assert.deepEqual(d, S.get(b, b.start), o.key); assert.equal(S.state.errors, 0); assert.ok(d.every((x) => x < 128));
    const syx = o.toSyx(d, ctx), msgs = []; for (let i = 0, at = 0; i < syx.length; i++) if (syx[i] === 0xf7) { msgs.push(syx.slice(at, i + 1)); at = i + 1; } assert.deepEqual(o.fromSyx(msgs), d);
  }
  assert.ok(n > 1300, String(n));
});

test('SH-201: texts', () => {
  const F = (k, v) => formatParam(T.P[k], v);
  assert.equal(F('feedback', 0), '-98 %'); assert.equal(F('feedback', 98), '+98 %'); assert.equal(F('ukeyFollow', 44), '-200'); assert.equal(F('upan', 0), 'L64'); assert.equal(F('upan', 127), '63R');
  assert.equal(F('tune', 24), '-100.0 ct'); assert.equal(F('tune', 2024), '+100.0 ct'); assert.equal(F('splitPoint', 21), 'A0'); assert.equal(F('splitPoint', 108), 'C8'); assert.equal(F('transpose', 70), '+6'); assert.equal(F('note1s1', 128), 'TIE');
  const d = object('patch').init(); d[33] = 7; assert.equal(T.P.uosc1Pw.dynamic(d).label, 'Spread'); assert.equal(T.P.losc1Pw.dynamic(d).label, 'PW / feedback');
  assert.equal(T.P.beamAssign.options.length, 37);
});

test('SH-201: patches: names, load, store, select', async () => {
  const { S, ctx, api } = open(), o = object('patch'), s = o.slots;
  assert.equal(await s.fetchName(api, 0, 9), 'Demo B-2'); assert.equal(await s.fetchName(api, 1, 9), '201 Lead');
  const d = await s.fetch(api, 0, 9); assert.equal(o.name(d), 'Demo B-2'); assert.equal(o.name(await s.fetch(api, 1, 3)), 'RingModBell');
  o.nameField.set(d, 'Mine'); list(o.nameField.send(d, ctx)).forEach((m) => S.handle(m)); assert.equal(o.name(S.get(T.patch, T.TEMP)), 'Mine');
  list(s.store(0, 31, ctx, d)).forEach((m) => S.handle(m)); assert.deepEqual(S.get(T.patch, T.USER + 31 * T.STEP), d); assert.equal(S.state.errors, 0);
  assert.deepEqual(s.recall(0, 4, ctx), [[0xb0, 0, 87], [0xb0, 32, 0], [0xc0, 4]]); assert.equal(s.recall(1, 4, ctx)[1][2], 64);
  // a unit that counts its banks as the MIDI document does
  ctx.loaded.add('system'); ctx.data.system = object('system').init(); ctx.data.system.set([87, 32, 0]); assert.equal(s.recall(0, 4, ctx)[1][2], 32); assert.equal(s.recall(1, 4, ctx)[1][2], 0);
});

test('SH-201: follows the panel', () => {
  const o = object('patch'), d = o.init(), raw = dt1(T.MODEL, 0x10, intToAddr(T.TEMP + 128 + 19), [33]);
  assert.equal(readParam(o.receive(raw, d), T.P.ucutoff), 33); assert.equal(readParam(o.receive([0xb0, 102, 44], d), T.P.lcutoff), 44); assert.equal(readParam(o.receive([0xb0, 81, 0], d), T.P.ufilterDepth), 1); assert.equal(o.receive([0xb0, 20, 5], d), null);
  assert.equal(o.receive(dt1(T.MODEL, 0x10, intToAddr(T.USER), [33]), d), null);
  const all = Object.values(CC).flatMap(Object.values); assert.equal(new Set(all).size, all.length); assert.equal(T.CC.size, all.length);
});

test('SH-201: the complete dump', () => {
  const { S, ctx } = open(), msgs = [];
  for (const st of fullDumpSteps(def)) for (const b of list(st.bytes(ctx))) msgs.push(...S.handle(b).filter((r) => !st.accept || st.accept(r)));
  const all = def.libraryItems(msgs); assert.equal(all.length, 34); assert.equal(all.find((x) => x.key === 'user9').name, 'Demo B-2'); assert.ok(msgs.every(def.recognise)); assert.match(def.describe(msgs[0]), /System/);
  const u = all.find((x) => x.key === 'user31'); assert.deepEqual(object('patch').fromSyx(u.msgs), S.get(T.patch, T.USER + 31 * T.STEP));
});

test('SH-201: the shared sound model', () => {
  const o = object('patch'), d = o.init(), w = (k, v) => writeParam(d, { ...T.P[k], dynamic: undefined }, v);
  w('uosc1Wave', 7); w('uosc1Pw', 90); w('uosc2Wave', 1); w('uosc2Pitch', 52); w('ucutoff', 70); w('ulfo1Depth1', 100); w('ulfo1To1', 2); w('keyMode', 1); w('losc1Wave', 4); w('ulfo2Depth2', 90); w('ulfo2To2', 2); w('ubalance', 40); w('delayOn', 1); w('udelayDepth', 60);
  const c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.equal(c.osc.length, 4); assert.equal(c.osc[0].wave, 'supersaw'); assert.equal(c.osc[1].coarse, -12); assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  delete c.extra; const r = o.fromCommon(c, o.init()), g = (k) => readParam(r.data, { ...T.P[k], dynamic: undefined });
  assert.equal(g('uosc1Wave'), 7); assert.equal(g('uosc1Pw'), 90); assert.equal(g('uosc2Pitch'), 52); assert.equal(g('keyMode'), 1); assert.equal(g('losc1Wave'), 4); assert.equal(g('ucutoff'), 70); assert.equal(g('ulfo1Depth1'), 100); assert.equal(g('ulfo1To1'), 2); assert.equal(g('ulfo2To2'), 2); assert.equal(g('ulfo2Depth2'), 90); assert.equal(g('delayOn'), 1); assert.equal(g('udelayDepth'), 60);
  const x = o.fromCommon({ name: 'Bad ~ name that is long', osc: [{ wave: 'rom:Piano' }], filter: { type: 'notch', cutoff: 0.5 } }, o.init()); assert.equal(o.name(x.data).length <= 12, true); assert.ok(x.report.approximated.length >= 2); assert.ok(x.data.every((v) => v < 128));
});
