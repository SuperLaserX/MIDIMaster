// Yamaha FS1R: messages, parameters, simulator, sequences, dumps, translation (docs/devices/yamaha-fs1r.md). Its own OS: yamaha-fs1r-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-fs1r.js';
import * as F from '../js/devices/defs/yamaha-fs1r-format.js';
import * as D from '../js/devices/defs/yamaha-fs1r-data.js';
import * as Q from '../js/devices/defs/yamaha-fs1r-fseq.js';
import { fromDx, toDx } from '../js/devices/defs/yamaha-fs1r-dx.js';
import { ALGORITHMS as DX, opBase } from '../js/devices/defs/yamaha-dx-voice.js';
import { readParam, writeParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, P, S4, S] = def.objects, ctx = { deviceId: 0, channel: 0, data: {} };
const by = (o, key) => o.params.find((p) => p.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), list = (out) => (Array.isArray(out[0]) ? out : [out]);
function open() {
  const sim = def.simulate(), sent = [], handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: {}, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  return { sim, handle, sent, api: { g, ctx, send: (b) => list(b).forEach((x) => { sent.push(x); handle(x); }) } };
}
const dxVoice = (seed, alg) => {
  let s = seed; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; }, MAX = [99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 3, 3, 7, 3, 7, 99, 1, 31, 99, 14], v = new Uint8Array(156);
  for (let o = 0; o < 6; o++) MAX.forEach((m, i) => { v[o * 21 + i] = rnd(m + 1); });
  for (let i = 126; i < 134; i++) v[i] = rnd(100);
  v.set([alg, rnd(8), rnd(2), rnd(100), rnd(100), rnd(100), rnd(100), rnd(2), rnd(6), rnd(8), rnd(49)], 134);
  for (let i = 0; i < 10; i++) v[145 + i] = 65 + rnd(26);
  v[155] = 63;
  return v;
};

test('the messages: built, checked and taken apart', () => {
  assert.deepEqual(F.askDump(ctx, [0x51, 0, 5]), [0xf0, 0x43, 0x20, 0x5e, 0x51, 0, 5, 0xf7]);
  assert.deepEqual(F.change({ deviceId: 2 }, [0x10, 0, 0x18], 1000), [0xf0, 0x43, 0x12, 0x5e, 0x10, 0, 0x18, 7, 104, 0xf7]);
  const m = F.dumpMsg(ctx, [0, 0, 0], F.systemInit());
  assert.equal(m.length, 76 + 11);
  assert.equal(m.slice(4, -1).reduce((a, b) => a + b, 0) & 127, 0);
  assert.equal(F.parseDump(m).kind, 'system');
  m[20] ^= 1;
  assert.equal(F.parseDump(m), null);
  // a sequence counts in pairs
  for (const [k, count] of [[0, 3216], [1, 6416], [3, 12816]]) { const f = Q.fseqDemo(k), x = F.dumpMsg(ctx, F.addressOf.storedFseq(2), F.fseqBytes(f)); assert.equal(x[4] * 128 + x[5], count); const y = F.parseDump(x); assert.deepEqual([y.kind, y.stored, y.no], ['fseq', true, 2]); assert.deepEqual(F.fseqBytes(y.data), F.fseqBytes(f)); }
  assert.deepEqual([F.voiceAddress(0x2c, 2), F.voiceAddress(F.op(3) + 5, 1), F.perfAddress(0xa8), F.perfAddress(F.part(2) + 4)], [[0x42, 0, 0x2c], [0x61, 3, 5], [0x10, 1, 0x28], [0x32, 0, 4]]);
  for (let at = 0; at < F.PERF_SIZE; at++) assert.equal(F.parseChange(F.change(ctx, F.perfAddress(at), 1)).at, at);
  for (let at = 0; at < F.VOICE_SIZE; at++) { const x = F.parseChange(F.change(ctx, F.voiceAddress(at, 3), 1)); assert.deepEqual([x.at, x.no], [at, 3]); }
  assert.ok(def.recognise(Uint8Array.from(F.dumpMsg(ctx, [0x51, 0, 0], V.init()))) && !def.recognise(Uint8Array.from(F.askDump(ctx, [0, 0, 0]))) && !def.recognise(Uint8Array.from([0xf0, 0x43, 0, 0x5c, 0, 1, 0, 0, 0, 0, 0, 0xf7])));
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const left = { voice: [...Array(10).keys(), 10, 11, 12, 13, 15, 0x14, 0x1a, 0x1b, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3f, 0x5e, 0x5f, 0x60, 0x61, 0x62, 0x63, 0x6d, 0x6f, ...Array.from({ length: 8 }, (_, o) => [F.op(o) + 0x1c, F.op(o) + 0x1d, F.op(o) + 0x1e]).flat()],
    performance: [...Array(14).keys(), 15, 0x13, 0x25, 0x7a, 0x7b, 0xbf, ...[0, 1, 2, 3].flatMap((i) => [0x30, 0x31, 0x32, 0x33].map((x) => F.part(i) + x))] };
  for (const o of [V, P]) {
    const has = new Set(o.params.flatMap((p) => Array.from({ length: p.size }, (_, i) => p.offset + i)));
    assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !has.has(i)), left[o.key].sort((a, b) => a - b), o.key);
  }
  for (const o of def.objects) {
    const groups = new Set(o.layout.map((l) => l.group));
    assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), [], o.key);
    for (const g of groups) assert.ok(o.params.some((p) => p.group === g && !p.hidden), `${g}: a card without a setting that shows is not drawn, its picture neither`);
    for (const l of o.layout.filter((x) => x.rows)) { const keys = l.rows.flatMap((r) => r.keys); assert.deepEqual(o.params.filter((p) => p.group === l.group).map((p) => p.key).filter((k) => !keys.includes(k)), [], l.group); for (const k of keys) assert.ok(by(o, k), k); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
  assert.deepEqual([D.ALGORITHMS.length, D.REVERBS.length, D.VARIATIONS.length, D.INSERTIONS.length, D.VOICE_NAMES.length, D.PERFORMANCE_NAMES.length, D.FSEQ_NAMES.length], [88, 17, 29, 41, 11, 3, 90]);
});

test('every setting goes into the unit, in every effect type; what is sent comes back as it is', () => {
  let n = 0;
  const go = (o, obj, d, get, skip = () => false) => {
    for (const end of ['max', 'min']) for (const p of obj.params) {
      const v = shown(p, d);
      if (v.hidden || p.readOnly || skip(p)) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
      writeShown(d, p, value, ctx);
      list(obj.sendParam(p, value, d, ctx)).forEach((m) => { assert.equal(m.length, 10); o.handle(m); });
      assert.equal(readParam(get(), p), value, `${p.key} ${v.label}`);
      assert.ok(String(formatParam(v, value)).length, p.key);
      n++;
    }
    assert.deepEqual(get(), d);
  };
  for (let k = 0; k < 41; k++) {
    const o = open(), d = P.init();
    d[F.REVERB] = k % 17; d[F.VARIATION] = k % 29; d[F.INSERTION] = k; [F.REVERB, F.VARIATION, F.INSERTION].forEach((t) => F.effectStart(d, t));
    o.handle(P.sendAll.build(d, ctx));
    assert.deepEqual(o.sim.mem.edit, d, `type ${k}`);
    go(o, P, d, () => o.sim.mem.edit, (p) => ['rtype', 'vtype', 'itype', 'qp', 'qb', 'qn'].includes(p.key) || /^p\drn$/.test(p.key) || (k && p.section !== 'fx'));
  }
  for (const form of [0, 5, 7]) for (const fixed of [0, 1]) {
    const o = open(), d = V.init();
    for (let i = 0; i < 8; i++) { d[F.op(i) + 4] = 56 | form; if (fixed || form === 7) { d[F.op(i) + 5] |= 64; d[F.op(i) + 0x24] = 5; } }
    o.handle(V.sendAll.build(d, ctx));
    go(o, V, d, () => o.sim.mem.parts[0], (p) => /^o\d(fo|fx|nm|sw)$/.test(p.key));
  }
  const o = open(), d = Uint8Array.from(o.sim.mem.system);
  go(o, S, d, () => o.sim.mem.system);
  assert.ok(n > 6000, String(n));
});

test('settings that follow others', () => {
  const d = V.init(), text = (key) => { const p = shown(by(V, key), d); return p.hidden ? null : formatParam(p, readParam(d, p)); };
  assert.deepEqual([text('o1co'), text('o1fs'), text('o1bw'), text('o1tr'), text('o1ft')], ['1.000', null, null, '0', null]);
  writeParam(d, by(V, 'o1fi'), 99); d[F.op(0) + 1] = 31;
  writeParam(d, by(V, 'o1fx'), 1);
  assert.deepEqual([d[F.op(0) + 1], shown(by(V, 'o1co'), d).max, shown(by(V, 'o1fi'), d).max], [21, 21, 127]); // as the unit clips it
  assert.equal(list(V.sendParam(by(V, 'o1fx'), 1, d, ctx)).length, 3);
  d[F.op(0) + 1] = 17; d[F.op(0) + 2] = 0;
  assert.equal(text('o1co'), '880.5 Hz');
  writeParam(d, by(V, 'o1fo'), 5); assert.equal(shown(by(V, 'o1bw'), d).label, 'Resonance');
  writeParam(d, by(V, 'o1fo'), 7); assert.deepEqual([shown(by(V, 'o1bw'), d).label, text('o1ks')], ['Band Width', null]);
  writeParam(d, by(V, 'o8sw'), 1); writeParam(d, by(V, 'o3sw'), 1);
  assert.deepEqual([d[0x28], d[0x29], text('o8ft')], [1, 4, '8']);
  writeParam(d, by(V, 'o1nm'), 2); writeParam(d, by(V, 'o1fo'), 0);
  assert.deepEqual([d[F.op(0) + 5] >> 6, readParam(d, by(V, 'o1nm')), shown(by(V, 'o1nm'), d).options.length, V.sendParam(by(V, 'o1fo'), 0, d, ctx).length], [0, 1, 2, 5]); // no longer a formant
  writeParam(d, by(V, 'o1nm'), 1); assert.equal(text('o1nc'), null);
  const p = P.init(), pt = (key) => { const x = shown(by(P, key), p); return x.hidden ? null : formatParam(x, readParam(p, x)); };
  p[F.part(0) + 1] = 2; p[F.part(0) + 2] = 9;
  assert.equal(pt('p1pr'), `010 ${D.VOICE_NAMES[0][9].trim()}`);
  assert.deepEqual([pt('p2pr'), pt('qs'), shown(by(P, 'p1rn'), p).max], [null, '100.0 %', 4]);
  p[0x18] = 0; p[0x19] = 2; assert.equal(pt('qs'), 'MIDI');
  assert.equal(formatParam(by(S, 'tune'), 0), '0 (440.0 Hz)');
});

test('the parts: whose voice the page reads and changes', async () => {
  const o = open();
  V.target.set(2);
  try {
    assert.deepEqual(V.sendParam(by(V, 'fb'), 5, F.voiceInit(), ctx).slice(4, 7), [0x42, 0, 0x3d]);
    list(V.slots.recall(0, 7, ctx)).forEach(o.handle);
    assert.equal(F.voiceName(await V.fetch(o.api)), 'Demo 008');
    list(V.slots.recall(3, 1, ctx)).forEach(o.handle);
    assert.equal(o.sim.mem.edit[F.part(2) + 1], 4);
    assert.equal(F.voiceName(await V.fetch(o.api)), D.VOICE_NAMES[2][1].trimEnd());
    const c = F.change(ctx, F.voiceAddress(0x11, 2), 44), d = V.init();
    assert.equal(V.receive(c, d)[0x11], 44);
    assert.equal(V.receive(F.change(ctx, F.voiceAddress(0x11, 1), 44), d), null);
  } finally { V.target.set(0); }
});

test('memories: names, reading, Store with its check, choosing', async () => {
  const o = open(), v = F.setVoiceName(V.init(), 'Mine'), p = F.setPerfName(P.init(), 'My own set');
  o.api.send(V.slots.store(0, 63, ctx, v)); assert.ok(await V.slots.stored(o.api, 0, 63, v));
  o.api.send(P.slots.store(0, 127, ctx, p)); assert.ok(await P.slots.stored(o.api, 0, 127, p));
  const q = Q.fseqDemo(4); o.api.send(S4.slots.store(0, 5, ctx, q)); assert.ok(await S4.slots.stored(o.api, 0, 5, q));
  o.api.send(S4.slots.store(0, 0, ctx, Q.fseqDemo(1))); assert.equal(F.frames(o.sim.mem.fseqs[0]), 128); // no room: number 2 is in use
  list(P.slots.recall(0, 127, ctx)).forEach(o.handle);
  assert.equal(F.perfName(await P.fetch(o.api)), 'My own set');
  list(P.slots.recall(2, 3, ctx)).forEach(o.handle);
  assert.equal(F.perfName(await P.fetch(o.api)), D.PERFORMANCE_NAMES[1][3].trimEnd());
  list(S4.slots.recall(1, 4, ctx)).forEach(o.handle);
  assert.equal(F.fseqName(await S4.fetch(o.api)), D.FSEQ_NAMES[4].trimEnd());
  for (const obj of [V, P, S4]) { assert.ok(!obj.slots.writable(1) && obj.slots.names(1).length === (obj === S4 ? 90 : 128)); assert.equal(obj.nameField.get(obj.nameField.set(obj.init(), 'abc')), 'abc'); }
  const a = V.init(), b = F.setVoiceName(V.init(), 'Inix');
  assert.deepEqual(V.nameField.send(b, ctx, a), [F.change(ctx, [0x40, 0, 3], 120)]);
});

test('a performance that would stop the unit is never sent', () => {
  const mk = (...p) => { const d = P.init(); p.forEach(([c, m], i) => { d[F.part(i) + 4] = c; d[F.part(i) + 3] = m; }); return d; }, bad = mk([16, 127], [0, 15]), wrap = mk([16, 127], [5, 2]), fine = mk([0, 15], [16, 127]);
  assert.deepEqual([F.channelTotal(P.init()), F.channelTotal(bad), F.channelTotal(wrap), F.channelTotal(mk([16, 127], [5, 1]))], [4, 19, 17, 16]);
  assert.ok(F.stopsUnit(bad) && F.stopsUnit(wrap) && F.stopsUnit(fine) && !F.stopsUnit(mk([0, 15], [0, 15])) && !F.stopsUnit(mk([0, 5], [16, 127])));
  for (const at of [[0x10, 0, 0], [0x11, 0, 3]]) assert.ok(def.neverSend(Uint8Array.from(F.dumpMsg(ctx, at, bad))) && def.skipOnSend(Uint8Array.from(F.dumpMsg(ctx, at, bad))));
  let seed = 3; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let i = 0; i < 4000; i++) {
    const d = mk(...[0, 1, 2, 3].map(() => [[rnd(16), 16, 127][rnd(3)], rnd(3) ? rnd(16) : 127]));
    for (const m of [P.sendAll.build(d, ctx), P.slots.store(0, 1, ctx, d), P.toSyx(d, ctx)]) { assert.equal(def.neverSend(Uint8Array.from(m)), null); assert.ok(F.channelTotal(F.parseDump(m).data) <= 16); }
    if (F.channelTotal(d) <= 16) assert.deepEqual(F.safeChannels(d), d);
  }
  assert.deepEqual([def.gapAfter(P.sendAll.build(P.init(), ctx)), def.gapAfter(P.slots.store(0, 1, ctx, P.init()))], [290, 0]);
});

test('sequences: curves drawn, longer and shorter', () => {
  const d = Q.fseqInit(), c = by(S4, 'curve');
  assert.ok(Math.abs(Q.curveHz(Q.getFreq(d, 1, 0)) - 700) < 3);
  assert.equal(Q.hzCurve(Q.curveHz(12000)), 12000);
  Q.DRAWN.set(d, { curve: 3, kind: 'level', points: Array.from({ length: 128 }, (_, i) => 2 * i) });
  assert.ok(writeShown(d, c, 0, ctx));
  assert.deepEqual([Q.getLevel(d, 3, 0), Q.getLevel(d, 3, 127), d[F.FSEQ_HEAD + 127 * 50 + 20], Q.getLevel(d, 4, 5)], [0, 127, 0, 86]);
  const same = Uint8Array.from(d);
  Q.DRAWN.set(d, { curve: 9, kind: 'freq', points: Array.from({ length: 128 }, (_, i) => Q.freqHeight(Q.getFreq(d, 9, i))) });
  writeShown(d, c, 0, ctx);
  assert.deepEqual(d, same); // what is not moved stays exact
  writeParam(d, by(S4, 'len'), 2); assert.equal(Q.getLevel(d, 3, 383), 127); assert.equal(F.fseqBytes(d).length, 32 + 384 * 50);
  writeParam(d, by(S4, 'end'), 383); writeParam(d, by(S4, 'len'), 0); assert.equal(readParam(d, by(S4, 'end')), 127);
});

test('a DX7 voice comes over as the FS1R converts it, and goes back', () => {
  for (let a = 0; a < 32; a++) {
    const v = dxVoice(a + 1, a), d = fromDx(v), w = toDx(d), alg = D.ALGORITHMS[d[F.ALGORITHM]], tracks = D.DX_ALGORITHMS[a][1];
    assert.deepEqual([w.data[134], w.dropped], [a, []]);
    for (let n = 1; n <= 6; n++) for (const i of [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 20]) { if (i === 16 && !DX[a].carriers.includes(n) && v[opBase(n) + 16] > 96) continue; assert.equal(w.data[opBase(n) + i], v[opBase(n) + i], `algorithm ${a + 1} OP${n} ${i}`); }
    // the connections are the same ones
    const at = (o) => 6 - Number(tracks[o - 1]), pairs = (m) => m.map(([x, y]) => `${x}>${y}`).sort();
    assert.deepEqual(pairs(alg.mods.map(([x, y]) => [at(x), at(y)]).filter(([x, y]) => x > 0 && y > 0)), pairs(DX[a].mods), `algorithm ${a + 1}`);
  }
});

test('translation: whole to another FS1R, to and from the DX editors, from other sounds', async () => {
  const { default: dx7 } = await import('../js/devices/defs/yamaha-dx7.js'), voice7 = dx7.objects.find((o) => o.toCommon && o.key === 'voice') ?? dx7.objects.find((o) => o.toCommon);
  const o = open(), formants = Uint8Array.from(o.sim.mem.voices[1]), sines = Uint8Array.from(o.sim.mem.voices[3]);
  for (const d of [formants, sines]) assert.deepEqual(V.fromCommon(JSON.parse(JSON.stringify(V.toCommon(d))), null).data, d);
  assert.equal(V.toCommon(formants).extra.family, 'yamaha-fs1r');
  const to = voice7.fromCommon(V.toCommon(sines), voice7.init?.());
  assert.equal(to.data[134], 0); assert.ok(to.report.dropped.length);
  const v = dxVoice(9, 4), c = voice7.toCommon(v), got = V.fromCommon(c, null);
  assert.deepEqual(got.data.subarray(0x10), fromDx(v).subarray(0x10));
  assert.equal(voice7.fromCommon(V.toCommon(got.data), voice7.init?.()).data[134], 4);
  const other = V.fromCommon({ model: 1, kind: 'patch', name: 'Saw Bass', osc: [{ wave: 'saw', coarse: -12, fine: 5, level: 1 }, { wave: 'noise', level: 0.5 }], filter: { type: 'lpf', slope: 12, cutoff: 0.5, resonance: 0.3, envDepth: 0.5, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.1 } }, amp: { env: { attack: 0, decay: 0.3, sustain: 0.7, release: 0.2 } }, lfo: [{ wave: 'sine', rate: 0.5 }] }, null);
  assert.deepEqual([F.voiceName(other.data), other.data[F.op(0) + 4] & 7, other.data[0x54], other.data[F.op(1) + 0x16], other.data[F.op(1) + 0x2e] > 50, other.data[F.CATEGORY]], ['Saw Bass', 1, 2, 0, true, 5]);
  for (const p of V.params) { const x = shown(p, other.data); if (!x.hidden && !p.options) { const { min, max } = paramRange(x), n = readParam(other.data, p); assert.ok(n >= min && n <= max, `${p.key} ${n}`); } }
  const perf = Uint8Array.from(o.sim.mem.performances[1]);
  assert.deepEqual(P.fromCommon(JSON.parse(JSON.stringify(P.toCommon(perf))), null).data, perf);
  const made = P.fromCommon({ model: 1, kind: 'performance', name: 'Split', parts: [{ channel: 2, level: 1, low: 0, high: 59 }, { channel: 2, low: 60, high: 127 }], effects: { reverb: { type: 'Hall', level: 0.5 } } }, null);
  assert.deepEqual([made.data[F.part(0) + 0x10], made.data[F.part(1) + 0x0f], made.data[F.REVERB]], [59, 60, 1]);
});

test('files and dumps: every kind has a place', async () => {
  const o = open(), steps = fullDumpSteps(def), got = [];
  assert.equal(steps.length, 6 + 128 + 128 + 6);
  for (const s of steps) { const r = o.handle(s.bytes(ctx)); if (r.length) { assert.ok(s.accept(r[0]), s.label); got.push(r[0]); } else assert.ok(s.silentOk && s.optional, s.label); }
  assert.equal(got.length, 6 + 128 + 64 + 4);
  const items = def.libraryItems(got);
  assert.ok(items.every((x) => x.object)); assert.equal(items.filter((x) => x.object === 'voice' && x.bank === 0).length, 64);
  for (const x of items.filter((_, i) => i % 9 === 0)) { const obj = def.objects.find((y) => y.key === x.object); assert.equal(obj.fromSyx(x.msgs).length, obj.size); }
  for (const obj of def.objects) { const d = obj.init(); assert.deepEqual(obj.fromSyx([Uint8Array.from(obj.toSyx(d, ctx))]), d, obj.key); }
});
