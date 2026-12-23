// Akai AX60 (js/devices/defs/akai-ax60.js): program and split bytes, messages, what MIDI can carry, the copy of the memory, tape
// recordings and the translator. tests/akai-ax60-emu.test.js checks the same against the OS itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ax, * as A from '../js/devices/defs/akai-ax60.js';
import ax73 from '../js/devices/defs/akai-ax73.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const ctx = { channel: 2 }, T = ax._test, U = ax._unit, [o, sp] = ax.objects;
const P = (k) => o.params.find((p) => p.key === k);
const valuesOf = (p) => (p.options ? p.options.map((x) => x[0]) : Array.from({ length: paramRange(p).max - paramRange(p).min + 1 }, (_, i) => paramRange(p).min + i));
const low = () => { const m = T.blank(); for (let i = 0; i < 64; i++) m[i * 26 + 7] = i; return m; };
const fresh = (mem = null, known = true) => { Object.assign(U, { mem: null, known: false, waiting: new Set(), live: false, g: null }); if (mem) T.setCopy(mem, known); };

test('AX60 program and split: every parameter keeps every value and moves no other; together they cover every bit the unit uses', () => {
  for (const [ob, tidy, used] of [[o, A.tidyProgram, [255, 247, ...Array(22).fill(255), 3, 0]], [sp, A.tidySplit, [63, 63, 0x3c, 7, 15, 127]]]) {
    const touched = new Uint8Array(ob.size);
    for (const p of ob.params.filter((x) => !x.readOnly)) for (const v of valuesOf(p)) {
      const s = ob.init(), d = s.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); assert.deepEqual(tidy(d), d, `${p.key} = ${v}`);
      d.forEach((x, i) => { touched[i] |= x ^ s[i]; });
      for (const q of ob.params) if (q !== p && !q.readOnly) assert.equal(readParam(d, q), readParam(s, q), `${p.key} moves ${q.key}`);
    }
    // the split point is a list of the 61 keys, so not every bit of it
    ob.params === o.params ? assert.deepEqual([...touched], used) : assert.deepEqual([...touched].slice(0, 5), used.slice(0, 5));
  }
  assert.ok(generatorOf(o)); assert.equal(A.label(0), '11'); assert.equal(A.label(63), '88'); assert.equal(sp.name(Uint8Array.of(63, 8, 0, 1, 0, 36)), '21 | 88');
});

test('AX60 messages: 0-127 only, whole programs and splits, never longer than the memory; AX73 messages are told apart', () => {
  const m = low(), all = A.memoryMsg(m), one = A.memoryMsg(m.slice(0, 26));
  assert.equal(all.length, 1715); assert.equal(one.length, 29);
  for (const bad of [new Uint8Array(25), new Uint8Array(A.USED + 6), new Uint8Array(0), Uint8Array.of(...Array(25).fill(0), 128)]) assert.throws(() => A.memoryMsg(bad));
  assert.ok(ax.recognise(all) && ax.recognise(one)); assert.match(ax.describe(all), /11-88 and 8 splits/);
  const other = A.memoryMsg(m.slice(0, 52)), akai73 = ax73.objects[0].toSyx(ax73.objects[0].init());
  assert.ok(ax.recognise(other) && !ax73.recognise(other)); assert.ok(ax73.recognise(akai73) && !ax.recognise(akai73));
  const items = ax.libraryItems([all]); assert.equal(items.length, 72); assert.equal(items[63].label, 'Program 88'); assert.equal(items[64].object, 'split');
  assert.match(ax.sendQuestion([all]), /11-88 and the splits/);
});

test('AX60 beyond MIDI: the nearest sound goes out, the page says so, and the copy keeps the exact one', () => {
  const d = A.initProgram(); writeParam(d, P('cutoff'), 220); writeParam(d, P('polarity'), 1); writeParam(d, P('gate'), 1);
  const s = A.forMidi(d); assert.ok(A.fits(s) && !A.fits(d)); assert.equal(readParam(s, P('cutoff')), 127); assert.equal(readParam(s, P('s1')), 127); assert.equal(readParam(s, P('gate')), 0);
  fresh(low()); U.live = true;
  assert.match(o.warning({ data: { program: d } }), /EG Polarity.*Cut Off Freq.*VCA Gate/); assert.equal(o.warning({ data: { program: A.initProgram() } }), null);
  assert.deepEqual(o.sendAll.build(d, ctx), [A.memoryMsg(s), [0xc2, 0], A.memoryMsg(low().slice(0, 26))]);
  assert.match(o.slots.storeQuestion(0, 4, ctx, d), /copy as program 15.*Nothing is sent/); assert.deepEqual(o.slots.store(0, 4, ctx, d), []);
  assert.deepEqual(T.programAt(4), d); assert.deepEqual([...U.waiting], ['p4']);
  // nothing behind it is within reach now; before it is
  assert.deepEqual(o.slots.store(0, 9, ctx, A.initProgram()), []); assert.equal(o.slots.store(0, 3, ctx, A.initProgram()).length, 2); assert.deepEqual(sp.slots.store(0, 0, ctx, sp.init()), []);
  // back within reach: what waited before it goes along
  const [m, pc] = o.slots.store(0, 4, ctx, A.initProgram()); assert.equal(m.length, 5 * 26 + 3); assert.deepEqual(pc, [0xc2, 4]); assert.deepEqual([...U.waiting].sort(), ['p9', 's0']);
  assert.equal(sp.slots.store(0, 1, ctx, sp.init())[0].length, A.BANK + 12 + 3); assert.equal(U.waiting.size, 0);
  // program 11 with a value MIDI cannot put back
  o.slots.store(0, 0, ctx, d); assert.match(o.sendAll.question(d, ctx), /overwrites program 11/); assert.equal(o.sendParam(P('reso'), 3, A.initProgram(), ctx).length, 2);
  fresh();
});

test('AX60 without a copy: only program 11 is written, nothing goes out until chosen; a file\'s copy is not taken for the unit\'s', async () => {
  fresh(); const d = A.initProgram();
  assert.equal(o.sendParam(P('cutoff'), 5, d, ctx), null); assert.equal(o.slots.count(0), 1); assert.ok(!o.slots.writable(1)); assert.deepEqual(o.slots.recall(1, 0, ctx), [0xc2, 1]);
  await assert.rejects(() => o.slots.fetch(null, 1, 3), /cannot send/); assert.ok(!sp.slots.writable(0));
  assert.deepEqual(o.slots.store(0, 0, ctx, d), [A.memoryMsg(d), [0xc2, 0]]);
  o.target.set('on'); assert.equal(o.sendParam(P('cutoff'), 5, d, ctx).length, 2); assert.deepEqual(o.sendParam(P('level'), 44, d, ctx), [0xb2, 7, 44]); assert.equal(o.sendParam(P('level'), 200, d, ctx).length, 2); assert.equal(o.sendParam(P('egPanel'), 1, d, ctx), null);
  fresh(low(), false); assert.deepEqual(o.slots.store(0, 5, ctx, d), []); assert.match(o.slots.storeQuestion(0, 5, ctx, d), /comes from a file/);
  fresh();
});

test('AX60 tape: recordings saved here are read back, all and half; half a recording keeps the rest', () => {
  const m = low(); m[7] = 250; m[A.BANK + 5] = 44; fresh(m);
  const all = T.recordingIn(T.wavOf(T.tapeOf('all'))); assert.equal(all.bad, 0); assert.deepEqual(all.data.slice(0, A.USED), m);
  const half = T.recordingIn(T.wavOf(T.tapeOf('1'))); assert.deepEqual(half.data, m.slice(832, 1664));
  U.waiting = new Set(['p3', 'p40', 's1']); T.takeHalf(half.data.map((v, i) => (i % 26 === 7 ? 99 : v)), 1);
  assert.equal(U.mem[33 * 26 + 7], 99); assert.equal(U.mem[7], 250); assert.equal(U.mem[A.BANK + 5], 44); assert.deepEqual([...U.waiting], ['p3', 's1']); assert.ok(U.known);
  assert.equal(T.recordingIn(T.wavOf(T.tapeOf('all').slice(0, 300))), null);
  fresh();
});

test('AX60 simulator and restore: an edit is heard, program 11 stays; the copy survives', async () => {
  fresh(); const sim = ax.simulate(), st = sim.state; st.channel = 2; const first = st.mem.slice(0, 26), d = A.initProgram(); d[7] = 12;
  for (const m of o.sendParam(P('cutoff'), 12, d, ctx)) sim.handle(m);
  assert.equal(st.edit[7], 12); assert.deepEqual(st.mem.slice(0, 26), first);
  const saved = {}; U.g = { host: { device: { update: (x) => Object.assign(saved, x) } }, emit() {} }; const m = low(); T.setCopy(m, true); o.slots.store(0, 6, ctx, Uint8Array.from(d, (v, i) => (i === 7 ? 200 : v)));
  await ax.restore({ host: { device: { value: saved } } }); assert.equal(U.mem[6 * 26 + 7], 200); assert.ok(U.known && !U.live); assert.deepEqual([...U.waiting], ['p6']);
  fresh();
});

test('AX60 translator: a program comes back byte for byte; another synth\'s sound keeps its main settings, 0-255', () => {
  const d = A.tidyProgram(Uint8Array.from({ length: 26 }, (_, k) => (k * 47 + 30) & 255)); writeParam(d, P('wave'), 2); writeParam(d, P('noise'), 1); writeParam(d, P('gate'), 0); writeParam(d, P('polarity'), 1); writeParam(d, P('lfoDest'), 2); writeParam(d, P('lfoWave'), 3); writeParam(d, P('chorus'), 1);
  assert.deepEqual(o.fromCommon(o.toCommon(d), A.initProgram()).data, d);
  const c = o.toCommon(d); delete c.extra;
  const back = o.fromCommon(c, A.initProgram()).data;
  for (const k of ['octave', 'wave', 'noise', 'pw', 'cutoff', 'reso', 'keyFollow', 'vcfEnv', 'polarity', 'level', 'lfoDest', 'lfoWave', 'lfoDepth', 'lfoRate', 'a1', 'd1', 's1', 'r1', 'a2', 's2', 'balance', 'chorus']) assert.equal(readParam(back, P(k)), readParam(d, P(k)), k);
  // a split preset
  const s = Uint8Array.of(9, 33, 0x18, 5, 6, 40); assert.deepEqual(sp.fromCommon(sp.toCommon(s), sp.init()).data, s);
  const q = sp.toCommon(s); delete q.extra; assert.equal(q.parts[0].low, 64); assert.equal(q.parts[1].high, 63);
  const got = sp.fromCommon(q, sp.init()); assert.deepEqual([...got.data].slice(2), [0x1c, 5, 6, 40]); assert.deepEqual(A.tidySplit(got.data), got.data);
});
