// Akai AX73 and VX90 (js/devices/defs/akai-ax73.js): the program bytes, messages, sending through program 00, the copy of
// the programs, tape recordings and the translator. tests/akai-ax73-emu.test.js checks the same against the OS itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ax, * as A from '../js/devices/defs/akai-ax73.js';
import vx from '../js/devices/defs/akai-vx90.js';
import { encodeTape, decodeTape } from '../js/devices/defs/akai-ax73-tape.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { parseWav } from '../js/core/wav.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const ctx = { channel: 2 };
const obj = (def) => def.objects[0];
const valuesOf = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: paramRange(p).max - paramRange(p).min + 1 }, (_, i) => paramRange(p).min + i));
const fresh = (def, known = false) => { Object.assign(def._unit, { programs: null, known: false, live: false, g: null }); if (known) def._test.setCopy(bank(), true); return def; };
const bank = () => { const w = new Uint8Array(A.BANK); for (let i = 0; i < 100; i++) { const d = A.initProgram(); d[8] = i; [...`PROG ${i}`.padEnd(12)].forEach((c, k) => { d[40 + k] = c.charCodeAt(0); }); w.set(d, i * A.SIZE); } return w; };

test('AX73 program: every parameter keeps every value, moves no other, and they cover all 40 bytes; the name', () => {
  for (const def of [ax, vx]) {
    const o = obj(def), touched = new Set();
    for (const p of o.params) for (const v of valuesOf(p)) {
      const s = o.init(), d = s.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
      assert.deepEqual(A.tidyProgram(d), d, `${p.key} = ${v} is a value the unit keeps`);
      d.forEach((x, i) => { if (x !== s[i]) touched.add(i); });
      for (const q of o.params) if (q !== p) assert.equal(readParam(d, q), readParam(s, q), `${p.key} moves ${q.key}`);
    }
    assert.deepEqual([...touched].sort((a, b) => a - b), Array.from({ length: def === vx ? 38 : 40 }, (_, i) => i));
    assert.ok(generatorOf(o));
  }
  const d = A.initProgram(); obj(ax).nameField.set(d, 'BRASS 2'); assert.equal(obj(ax).name(d), 'BRASS 2'); assert.equal(d[51], 32);
  assert.equal(A.keyLabel(48), '3C'); assert.equal(A.keyLabel(127), '9G');
});

test('AX73 messages: whole programs only; other Akai messages are left alone; a longer one than the AX73 takes is not sent', () => {
  const b = bank();
  const one = A.memoryMsg(b.slice(0, 52)), all = A.memoryMsg(b);
  assert.equal(one.length, 55); assert.equal(all.length, 5203); assert.throws(() => A.memoryMsg(new Uint8Array(A.BANK + 52))); assert.throws(() => A.memoryMsg(b.slice(0, 50)));
  assert.ok(ax.recognise(one) && ax.recognise(all));
  assert.ok(!ax.recognise([0xf0, 0x47, 0, 1, 0x48, ...Array(49).fill(127), 0xf7]) && !ax.recognise([0xf0, 0x47, ...Array(60).fill(0), 0xf7]) && !ax.recognise([0xf0, 0x41, ...one.slice(2)]));
  assert.match(ax.describe(one), /program 00 PROG 0/); assert.match(vx.describe(all), /programs 00-99/);
  assert.equal(ax.libraryItems([all]).length, 100); assert.equal(ax.libraryItems([all])[99].name, 'PROG 99');
  assert.match(ax.skipOnSend(all), /tape/); assert.equal(vx.skipOnSend(all), null); assert.equal(ax.skipOnSend(A.memoryMsg(b.slice(0, 7 * 52))), null); assert.ok(ax.skipOnSend(A.memoryMsg(b.slice(0, 8 * 52))));
  assert.match(vx.sendQuestion([all]), /00-99/); assert.equal(ax.sendQuestion([all]), null); assert.match(ax.sendQuestion([one]), /program 00/);
  assert.ok(ax.gapAfter(one) >= 38 && ax.gapAfter(A.memoryMsg(b.slice(0, 7 * 52))) >= 250);
});

test('AX73 live: nothing goes out until chosen; program 00 is put back only when it is known; the level by its controller', () => {
  const o = obj(ax), d = A.initProgram(), cut = o.params.find((p) => p.key === 'cutoff'), level = o.params.find((p) => p.key === 'level');
  fresh(ax);
  assert.equal(o.sendParam(cut, 5, d, ctx), null); assert.equal(o.nameField.send(d, ctx), null); assert.match(o.sendAll.question(d, ctx), /overwrites program 00/);
  o.target.set('on'); assert.equal(o.target.value(), 'on');
  assert.deepEqual(o.sendParam(cut, 5, d, ctx), [A.memoryMsg(d), [0xc2, 0]]);
  assert.deepEqual(o.sendParam(level, 44, d, ctx), [0xb2, 7, 44]);
  fresh(ax, true); o.target.set('on');
  assert.deepEqual(o.sendParam(cut, 5, d, ctx), [A.memoryMsg(d), [0xc2, 0], A.memoryMsg(bank().slice(0, 52))]); assert.equal(o.sendAll.question(d, ctx), null);
  fresh(ax);
});

test('AX73 slots: without a copy only program 00 is written; with one 00-06 on the AX73 and all on the VX90', async () => {
  const d = A.initProgram();
  for (const [def, most] of [[ax, 7], [vx, 100]]) {
    const s = obj(def).slots;
    fresh(def);
    assert.equal(s.count(0), 1); assert.equal(s.count(1), 99); assert.equal(s.slotLabel(1, 0), '01'); assert.ok(!s.writable(1)); assert.equal(s.names(1)[0], null);
    await assert.rejects(async () => s.fetch(null, 1, 3), /cannot send/);
    assert.deepEqual(s.store(0, 0, ctx, d), [A.memoryMsg(d), [0xc2, 0]]); assert.match(s.storeQuestion(0, 0), /cannot be read back/);
    fresh(def, true);
    assert.equal(s.count(0), most); assert.equal(s.banks().length, most === 100 ? 1 : 2); assert.deepEqual(s.recall(0, 6, ctx), [0xc2, 6]);
    const [m, pc] = s.store(0, most - 1, ctx, d);
    const want = bank().slice(0, most * 52); want.set(d, (most - 1) * 52);
    assert.deepEqual(m, A.memoryMsg(want)); assert.deepEqual(pc, [0xc2, most - 1]); assert.equal(s.names(0)[most - 1], 'INIT');
    assert.equal((await s.fetch(null, 0, 2))[8], 2); if (most < 100) { assert.equal((await s.fetch(null, 1, 0))[8], 7); assert.deepEqual(s.recall(1, 0, ctx), [0xc2, 7]); }
    fresh(def);
  }
});

test('AX73 tape: a recording saved here is read back, all programs and one bank, also slow, quiet, upside down or cut short', () => {
  const b = bank();
  for (const data of [b, b.slice(0, 520)]) {
    const w = parseWav(ax._test.wavOf(data).buffer ?? ax._test.wavOf(data));
    const got = decodeTape(w.channels[0], w.sampleRate); assert.equal(got.length, 1); assert.equal(got[0].bad, 0); assert.deepEqual(got[0].data, data);
  }
  const x = encodeTape(b.slice(0, 520));
  assert.deepEqual(decodeTape(x.map((v) => -0.1 * v), 44100)[0].data, b.slice(0, 520));
  assert.deepEqual(decodeTape(x, 43000)[0].data, b.slice(0, 520));
  assert.equal(decodeTape(x.slice(0, x.length >> 1), 44100).filter((r) => !r.bad).length, 0);
  assert.equal(decodeTape(new Float32Array(44100), 44100).length, 0);
});

test('AX73 simulator: an edit is heard and program 00 stays; restore keeps the copy', async () => {
  const sim = fresh(ax).simulate(), st = sim.state, o = obj(ax); st.channel = 2;
  const first = st.mem.slice(0, 52), d = A.initProgram(); d[8] = 12;
  for (const m of o.sendParam(o.params[8], 12, d, ctx)) sim.handle(m);
  assert.equal(st.edit[8], 12); assert.deepEqual(st.mem.slice(0, 52), first);
  const saved = {}; ax._unit.g = { host: { device: { update: (x) => Object.assign(saved, x) } }, emit() {} }; ax._test.setCopy(bank(), true);
  await ax.restore({ host: { device: { value: saved } } }); assert.deepEqual(ax._unit.programs, bank()); assert.ok(ax._unit.known && !ax._unit.live);
  fresh(ax);
});

test('AX73 translator: a program comes back byte for byte; another synth\'s sound keeps its main settings', () => {
  const o = obj(ax), b = bank();
  const d = b.slice(52 * 4, 52 * 5); d[1] = 2; d[2] = 33; d[13] = 70; d[26] = 2; d[29] = 40;
  assert.deepEqual(o.fromCommon(o.toCommon(d), A.initProgram()).data, d);
  const c = o.toCommon(d); delete c.extra;
  const back = o.fromCommon(c, A.initProgram());
  for (const k of ['octave', 'wave', 'pw', 'cutoff', 'reso', 'vcfEnv', 'vcfVelo', 'level', 'lfoDest', 'lfoDepth', 'a1', 'd1', 's1', 'r1', 'bend']) { const p = o.params.find((q) => q.key === k); assert.equal(readParam(back.data, p), readParam(d, p), k); }
  assert.equal(o.name(back.data), 'PROG 4'); assert.deepEqual(A.tidyProgram(back.data), back.data);
});
