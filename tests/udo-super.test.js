// UDO Super 6, Super Gemini, Super 8 (udo-super-*.js) against the MIDI tables of the owner's manuals (Super 6: 1.4 of 2024; Super Gemini / Super 8: 1.0).
// There is no program of the units here: these tests prove the documents, not the units.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import s6 from '../js/devices/defs/udo-super-6.js';
import gemini from '../js/devices/defs/udo-super-gemini.js';
import s8 from '../js/devices/defs/udo-super-8.js';
import { readWave, writeWave, nrpnMessages } from '../js/devices/defs/udo-super-data.js';
import { wavetableHook } from '../js/core/wavetable/hook.js';

/** The control changes of the manuals below 120: number, or number:values of its options. */
const S6 = '0 1 3 4 5 6 7 11 12 13 14 16:0,21,43,64,85,107 17 18 19 20:0,43,85 21 22 23:0,43,85 24:0,43,85 25 26 27:0,43,85 28 29:0,21,43,64,85,107 30:0,21,43,64,85,107 31:0,21,43,64,85,107 32 33 34:0,21,43,64,85,107 35 36:0,43,85 37 38 40:0,43,85 41:0,43,85 43:0,43,85 44:0,43,85 45 46 47 48:0,43,85 49:0,43,85 50:0,43,85 51:0,43,85 52 53 54 55 56 57 58 59:0,64 60:0,43,85 61:0,43,85 62 63 64:0,64 67:0,26,51,77,102 69:0,64 70 71 72 73 74 75 76 77 78:0,26,51,77,102 79:0,26,51,77,102 80:0,64 81:0,64 82:0,32,64,96 83:0,26,51,77,102 84:0,64 85:0,26,51,77,102 86:0,64 87:0,64 91 92 93:0,32,64,96 94 95 98 99 100 101';
const GEM = '0 1 2 3 4 5 6 7 9 10 11 12 13 14 16:0,21,43,64,85,107 17 18 19 20:0,43,85 21 22 23:0,43,85 24:0,43,85 25 26 27:0,43,85 28 29:0,21,43,64,85,107 30:0,21,43,64,85,107 31:0,21,43,64,85,107 32 33 34 35 36:0,43,85 37 38 41:0,43,85 42 43:0,43,85 44:0,43,85 45 46 47 48:0,43,85 49:0,43,85 50:0,43,85 51:0,43,85 52 53 54 55 56 57 58 59:64 60:0,43,85 61:0,43,85 62 63 64:0,64 65:0,43,85 67:0,26,51,77,102 69:0,64 70 71 72 73 74 75 76 77 78:0,32,64,96 79:1,2,3,4 80:0,64 81:0,64 82:0,32,64,96 83:0,26,51,77,102 84:0,64 85:0,26,51,77,102 86:0,64 87:0,64 91 92 93:0,32,64,96 94 95 98 99 100 101 104:0,43,85 105:0,21,43,64,85,107 106:0,21,43,64,85,107 107:0,16,32,48,64,70,96,102 108 109 110 111';
/** Not settings: bank, data entry, sequence, manual mode, parameter numbers; CC 9: the MOD AMOUNT encoder, whose meaning depends on the panel. */
const OTHER = new Set([0, 6, 9, 14, 38, 59, 98, 99, 100, 101]);
const obj = (d, k) => d.objects.find((o) => o.key === k), P = (o, k) => o.params.find((p) => p.key === k), get = (o, d, k) => { const p = P(o, k); return p.get ? p.get(d) : d[p.offset]; }, set = (o, d, k, v) => { const p = P(o, k); if (p.set) p.set(d, v); else d[p.offset] = v; };
const feed = (o, d, msgs, ctx) => msgs.reduce((x, m) => o.receive(m, x, ctx) ?? x, d);

test('every control change of the manuals is a setting, with the values of the manual', () => {
  for (const [def, text] of [[s6, S6], [gemini, GEM], [s8, GEM]]) {
    const t = def._test, rows = new Map([...t.patch.rows, ...(t.perf?.rows ?? []), ...t.ctl.rows].map((r) => [r.cc, r])), want = text.split(' ').map((s) => s.split(':')).filter(([n]) => !OTHER.has(Number(n)));
    assert.deepEqual([...rows.keys()].sort((a, b) => a - b), want.map(([n]) => Number(n)));
    for (const [n, v] of want) assert.equal(rows.get(Number(n)).options?.map(([o]) => o).join(), v, `CC ${n}`);
  }
});

test('a slider goes as an NRPN of 14 bits, a switch as its control change', () => {
  const o = obj(s6, 'patch'), d = o.init(); set(o, d, 'cutoff', 16383); set(o, d, 'wave1', 107);
  assert.deepEqual(o.sendParam(P(o, 'cutoff'), 0, d, { channel: 2 }), [[0xb2, 99, 8], [0xb2, 98, 74], [0xb2, 6, 127], [0xb2, 38, 127]]);
  assert.deepEqual(o.sendParam(P(o, 'wave1'), 0, d, { channel: 2 }), [[0xb2, 29, 107]]);
  const p = P(o, 'tune2'); assert.equal(p.format(8192), '0.0 %'); assert.equal(p.format(0), '-100.0 %'); assert.equal(p.parse('+100 %'), 16383); assert.equal(P(o, 'cutoff').parse('50 %'), 8192);
});

test('the whole send, taken by the page and by the demo unit, gives the same settings', () => {
  for (const def of [s6, gemini, s8]) for (const o of def.objects.filter((x) => x.sendAll)) {
    const d = o.init(); for (const p of o.params) set(o, d, p.key, p.options ? p.options.at(-1)[0] : 1234); const ctx = { channel: 3 }, msgs = o.sendAll.build(d, ctx);
    assert.deepEqual([...feed(o, o.init(), msgs, ctx)], [...d], o.key); assert.equal(feed(o, d, msgs, ctx), d); assert.equal(o.sendAll.memory, false);
    const sim = def.simulate({ channel: 3 }); for (const m of msgs) assert.deepEqual(sim.handle(m), []); assert.ok(sim.state.parts.some((x) => Buffer.from(x.data).equals(Buffer.from(d)))); assert.deepEqual(sim.state.other.filter((m) => ![6, 38, 98, 99].includes(m[1])), []);
  }
});

test('the panel in 7 bits: ends and middle, options by range, no loss of a finer value', () => {
  const o = obj(s6, 'patch'), ctx = { channel: 0 }; let d = o.init();
  for (const [v, x] of [[0, 0], [64, 8192], [127, 16383]]) { d = feed(o, d, [[0xb0, 74, v]], ctx); assert.equal(get(o, d, 'cutoff'), x); }
  set(o, d, 'cutoff', (50 << 7) | 33); assert.equal(o.receive([0xb0, 74, 50], d, ctx), null);
  d = feed(o, d, [[0xb0, 29, 30]], ctx); assert.equal(get(o, d, 'wave1'), 21); assert.equal(o.receive([0xb1, 29, 64], d, ctx), null);
  assert.equal(feed(o, d, [[0xb0, 101, 0], [0xb0, 100, 1], [0xb0, 6, 3]], ctx), d); // a tuning message is not a setting
});

test('two layers: the lower one on the next channel, the common settings on the first', () => {
  for (const def of [gemini, s8]) {
    const [u, l, p] = ['upper', 'lower', 'performance'].map((k) => obj(def, k)), ch = (o, c) => [...new Set(o.sendAll.build(o.init(), { channel: c }).map((m) => m[0]))];
    assert.deepEqual([ch(u, 4), ch(l, 4), ch(p, 4), ch(l, 15)], [[0xb4], [0xb5], [0xb4], [0xb0]]);
    assert.equal(u.receive([0xb5, 29, 0], u.init(), { channel: 4 }), null); assert.ok(l.receive([0xb5, 29, 0], l.init(), { channel: 4 }));
    assert.deepEqual(p.params.map((x) => x.key), ['tempo', 'extclock', 'modlayer', 'portalayer', 'layertune', 'perftune']);
  }
});

test('Play: programs, sequences, tuning', () => {
  const o = obj(s6, 'play'), d = o.init(), ctx = { channel: 1 }, go = (k, v) => { set(o, d, k, v); return P(o, k).send(v, ctx, d); };
  assert.deepEqual(go('program', 128), [[0xc1, 127]]); assert.equal(P(o, 'program').options[9][1], '9: A2-1'); assert.equal(P(o, 'program').options[128][1], '128: H2-8');
  go('bank', 3); assert.deepEqual(go('program', 1), [[0xb1, 0, 2], [0xc1, 0]]); assert.deepEqual(go('seq', 16), [[0xb1, 14, 15]]); assert.deepEqual(go('seq', 0), []);
  assert.deepEqual(go('bend', 12), [[0xb1, 101, 0], [0xb1, 100, 0], [0xb1, 6, 12]]); assert.deepEqual([0, 12, 24].map((v) => go('coarse', v)[2][2]), [0, 64, 127]); assert.deepEqual(go('fine', 8192), [[0xb1, 101, 0], [0xb1, 100, 1], [0xb1, 6, 64], [0xb1, 38, 0]]);
  assert.equal(o.receive([0xc1, 7], d, ctx)[P(o, 'program').offset], 8);
});

test('waveform files: 4096 samples of 16 bits, nothing above harmonic 512', () => {
  const hook = wavetableHook(s6), file = hook.files[0], saw = Float32Array.from({ length: 4096 }, (_, i) => i / 2048 - 1), out = new Uint8Array(file.write({ name: 'w1_saw', frameLength: 4096, frames: [saw] }));
  assert.equal(out.length, 8192); const x = readWave(out), power = (h) => { let a = 0, b = 0; for (let i = 0; i < 4096; i++) { a += x[i] * Math.cos(2 * Math.PI * h * i / 4096); b += x[i] * Math.sin(2 * Math.PI * h * i / 4096); } return Math.hypot(a, b) / 2048; };
  assert.ok(power(100) > 1e-3 && power(500) > 1e-4 && power(600) < 5e-5 && power(1500) < 5e-5); assert.ok(Math.max(...x.map(Math.abs)) > 0.99);
  const v = Float32Array.from({ length: 4096 }, (_, i) => ((i * 37) % 65535 - 32767) / 32767); assert.deepEqual([...writeWave(readWave(writeWave(v)))].length, 8192); assert.throws(() => readWave(new Uint8Array(100)), /8192/);
  assert.deepEqual(file.read(out.buffer, 'w3_saw.ws6').map((t) => [t.name, t.frameLength, t.frames.length]), [['w3_saw', 4096, 1]]);
});

test('sounds go to other models and back', () => {
  const a = obj(s6, 'patch'), b = obj(gemini, 'lower'), c = obj(s8, 'upper'), d = a.init();
  set(a, d, 'cutoff', 5001); set(a, d, 'lfowave', 64); set(a, d, 'voice', 51); set(a, d, 'mode2', 43); set(a, d, 'tune2', 8192 + 5734);
  assert.deepEqual([...a.fromCommon(a.toCommon(d)).data], [...d]);
  const g = b.fromCommon(a.toCommon(d)); assert.equal(get(b, g.data, 'cutoff'), 5001); assert.equal(get(b, g.data, 'lfowave'), 21); assert.equal(get(b, g.data, 'voice'), 0); assert.equal(get(b, g.data, 'mode2'), 0); assert.equal(get(b, g.data, 'tune2'), 8192 + 8191); assert.ok(g.report.approximated.length >= 3);
  assert.deepEqual([...c.fromCommon(b.toCommon(g.data)).data], [...g.data]);
  const plain = { ...a.toCommon(d), extra: undefined }, r = a.fromCommon(plain).data; assert.ok(Math.abs(get(a, r, 'cutoff') - 5001) < 20); assert.equal(get(a, r, 'voice'), 51); assert.equal(get(a, r, 'wave1'), get(a, d, 'wave1'));
});

test('no page says that the unit can be read', () => {
  for (const def of [s6, gemini, s8]) { assert.ok(def.fromDocs && def.noSysex); assert.ok(def.objects.every((o) => o.toSyx === null)); assert.equal(def.unitSetup.filter((x) => x.required).length, 2); }
  assert.deepEqual(nrpnMessages(0, 3, 8192), [[0xb0, 99, 8], [0xb0, 98, 3], [0xb0, 6, 64], [0xb0, 38, 0]]);
});
