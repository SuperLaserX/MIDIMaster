// Dave Smith Instruments Evolver (js/devices/defs/dsi-evolver.js): every byte of the 192-byte program named once,
// the SysEx parameter / step / main messages (two nibbles, low first), the dumps and their sizes, names stored with
// the program, the 16-bit waveshapes, the translator; and every byte of the 1024 factory programs of the OS package
// inside the editor's value lists and ranges (when re/sequential/evolver/fw has them).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as E from '../js/devices/defs/dsi-evolver.js';
import { unpackMS } from '../js/devices/defs/dsi-common.js';

const FW = 're/sequential/evolver/fw';
const prog = def.objects.find((o) => o.key === 'program');

test('Evolver program: the 128 parameters and 64 steps each own one byte; the name after them', () => {
  const seen = new Set();
  for (const p of E.PARAMS) { assert.ok(!seen.has(p.offset), p.key); seen.add(p.offset); assert.ok(p.options || p.max != null, p.key); }
  assert.equal(seen.size, 192);
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 192 }, (_, i) => i));
  const k = (key) => E.PARAMS.find((p) => p.key === key);
  assert.equal(k('keyMode').options.length, 24);
  assert.equal(k('osc3Shape').options[0][1], '1 Sine', 'waveshape 1 = the VS ROM wave 32');
  assert.equal(k('osc3Shape').options[94][1], '95 Silence');
  assert.equal(k('osc3Shape').options[96][1], '97 User 1');
  assert.equal(k('seq1s1').options.at(-1)[1], 'Off');
  assert.equal(k('seq2s1').options.at(-1)[1], 'Reset');
  assert.equal(k('seq1Dest').options.length, 76);
  assert.equal(k('osc1Glide').format(150), 'F51');
  assert.equal(k('osc1Glide').format(200), 'Off');
  assert.equal(k('osc1Freq').options[60][1], 'C3', 'C3 is middle C on the display');
});

test('Evolver messages: parameter, step and main changes; requests; dumps of 228 / 226 / 24 / 38 / 300 bytes', () => {
  assert.deepEqual(E.paramMsg(16, 0xa4), [0xf0, 1, 0x20, 1, 0x01, 16, 0x4, 0xa, 0xf7]);
  assert.deepEqual(E.stepMsg(17, 101), [0xf0, 1, 0x20, 1, 0x08, 17, 5, 6, 0xf7]);
  assert.deepEqual(E.mainMsg(14, 3), [0xf0, 1, 0x20, 1, 0x09, 14, 3, 0, 0xf7]);
  assert.deepEqual(prog.sendParam(E.PARAMS.find((p) => p.key === 'seq2s3'), 7), E.stepMsg(18, 7));
  const d = E.initProgram();
  E.setName(d, 'Wobble Bass');
  const f = E.programFrame(d, 3, 127);
  assert.equal(f.length, 228); assert.equal(E.editFrame(d).length, 226);
  const r = E.decodeProgram(f);
  assert.deepEqual([r.bank, r.prog], [3, 127]);
  assert.deepEqual(r.data.subarray(0, 192), d.subarray(0, 192));
  const n = E.nameFrame(d, 3, 127);
  assert.equal(n.length, 24); assert.equal(E.nameOfMsg(n), 'Wobble Bass');
  const stored = prog.slots.store(3, 127, {}, d);
  assert.deepEqual(stored, [f, n], 'Store sends the program and its name');
  const sim = def.simulate();
  const [m] = sim.handle(E.requestMain());
  assert.equal(m.length, 38);
  assert.equal(E.decodeMain(m)[2], 100);
  const w = Int16Array.from({ length: 128 }, (_, i) => (i * 517 - 30000) | 0);
  const wf = E.waveFrame(100, w);
  assert.equal(wf.length, 300);
  assert.deepEqual(E.decodeWave(wf), { n: 100, samples: w });
});

test('Evolver translator: the whole program in the family; a voice through the common model', () => {
  const d = E.initProgram();
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Basic Program');
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(E.PROGRAM_SIZE)).data, d);
  const r = prog.fromCommon({ ...c, extra: undefined }, E.initProgram());
  assert.ok(r.report.mapped.includes('cutoff'));
});

const factory = ['Evolver_Programs_All_3-0.syx', 'Key_Programs_1.01.syx'].filter((f) => fs.existsSync(`${FW}/${f}`));
test('Evolver factory programs: every byte of all 1024 inside the editor\'s lists and ranges (when re/ has them)', { skip: !factory.length && 'no factory programs in re/' }, () => {
  let n = 0, named = 0;
  for (const f of factory) {
    const msgs = [];
    const b = fs.readFileSync(`${FW}/${f}`);
    for (let i = 0, s = -1; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { msgs.push(b.subarray(s, i + 1)); s = -1; } }
    for (const m of msgs) {
      if (E.isName(m)) { named++; continue; }
      assert.ok(E.isProgram(m), `${f}: a ${m.length}-byte message`);
      const d = E.decodeProgram(m).data;
      assert.deepEqual(d.subarray(0, 192), unpackMS(m.subarray(7, -1), 192));
      for (const p of E.PARAMS) {
        const v = p.get(d);
        const ok = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max;
        assert.ok(ok, `${f} program ${m[5] + 1}-${m[6] + 1}: ${p.key} = ${v}`);
      }
      n++;
    }
  }
  assert.equal(n, 1024);
  assert.equal(named, factory.includes('Key_Programs_1.01.syx') ? 512 : 0);
});
