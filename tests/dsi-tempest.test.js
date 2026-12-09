// Dave Smith Instruments Tempest (js/devices/defs/dsi-tempest.js, data dsi-tempest-data.js generated from its Main OS
// 1.5.0.2): the sound's 127 parameters and name, the bit-stream and its packing (with the OS export's odd last group,
// from a message its export produced in unicorn), the sample control, the translator; and, when the OS is in re/, the
// data held to the OS's parameter table. tools/sequential/check_tempest.mjs runs both directions through the OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as T from '../js/devices/defs/dsi-tempest.js';
import { SOUND, SAMPLES } from '../js/devices/defs/dsi-tempest-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const sound = def.objects.find((o) => o.key === 'sound');
const k = (key) => sound.params.find((p) => p.key === key);

// the default sound named ABCDEFGHIJKLMNOPQRST, as the OS's own export (0x9D040C74) sends it
const OS_EXPORT = 'f001286000241900104906000204143500205006060000000001783c1000400a007c01007801000070787f21400000400100507c0001000000000000714800000040080700027f000000000000007f000000000029003f007c01600f28007f007803401f0a007e0070070000000000001805000000000000000000004000000000004161511058341e114965531259743e21516904140a7400210069f7';

test('Tempest sound: 127 parameters in a 128-byte bit-stream, every one placed once', () => {
  assert.deepEqual(SOUND.map((r) => r[0]), Array.from({ length: 127 }, (_, p) => p));
  const bits = SOUND.reduce((n, r) => n + r[1], 0);
  assert.ok(bits <= 110 * 8, `${bits} bits before the name`);
  assert.equal(T.SOUND_SIZE, 147);
  const owned = new Set();
  for (const p of sound.params) for (let b = p.offset; b < p.offset + p.size; b++) { assert.ok(!owned.has(b), `byte ${b}`); owned.add(b); }
  for (let b = 0; b < 127; b++) assert.ok(owned.has(b), `byte ${b} has a control`);
  assert.equal(k('p0').options[36][1], 'C3');
  assert.equal(k('p50').options.length, 58);
  assert.equal(k('p92').options.length, 23);
});

test('Tempest bit-stream and messages round-trip', () => {
  let seed = 3;
  const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * (n + 1)); };
  for (let i = 0; i < 40; i++) {
    const d = T.initSound();
    for (const [p, , , , , max] of SOUND) d[p] = rnd(max);
    for (let c = 0; c < 20; c++) d[127 + c] = 32 + rnd(94);
    const f = T.soundFrame(d);
    assert.equal(f.length, 157);
    assert.ok(T.isSound(f));
    assert.deepEqual(T.decodeSound(Uint8Array.from(f)), d);
  }
});

test('Tempest: a sound exported by the OS reads back whole (its last group\'s top bits at 2 and 3)', () => {
  const raw = Uint8Array.from(Buffer.from(OS_EXPORT, 'hex'));
  assert.ok(T.isSound(raw));
  const d = T.decodeSound(raw);
  assert.equal(T.nameOf(d), 'ABCDEFGHIJKLMNOPQRST');
  const want = T.initSound(); T.setName(want, 'ABCDEFGHIJKLMNOPQRST');
  assert.deepEqual(d, want);
  assert.deepEqual(T.soundFrame(d).slice(0, 4 + 8 * 18), Array.from(raw.subarray(0, 4 + 8 * 18)), 'the editor packs the first 18 groups as the OS does');
  assert.equal(sound.receive(raw)[127], 65);
  assert.match(def.describe(raw), /Tempest sound ABCDEFGHIJKLMNOPQRST/);
});

test('Tempest sample control: bank x 128 + index over the 464 samples', () => {
  const p = k('p14');
  assert.equal(p.options.length, 464);
  assert.equal(SAMPLES[463], '464. VS 95');
  const d = T.initSound();
  p.set(d, 300);
  assert.deepEqual([d[14], d[15]], [300 & 127, 2]);
  assert.equal(p.get(d), 300);
});

test('Tempest translator and demo unit', () => {
  const d = T.initSound();
  const c = sound.toCommon(d);
  assert.deepEqual(sound.fromCommon(c, new Uint8Array(T.SOUND_SIZE)).data, d);
  assert.ok(sound.fromCommon({ ...c, extra: undefined }, d).report.mapped.includes('cutoff'));
  const sim = def.simulate();
  const e = T.initSound(); T.setName(e, 'Kick 2');
  sim.handle(T.soundFrame(e));
  assert.equal(T.nameOf(sim.state.sound), 'Kick 2');
});

const OS = 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx';
test('Tempest data against its OS table (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Tempest OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const rec = (p) => [0, 4, 8].map((o) => u.readUInt32LE(0x736ec + 20 * p + o));
  for (const [p, bits, , , def0, max] of SOUND) assert.deepEqual([bits, max, def0], [rec(p)[0] & 15, rec(p)[1], rec(p)[2]], `parameter ${p}`);
  for (let i = 0; i < 20; i++) assert.deepEqual(rec(127 + i).slice(0, 2), [7, 127], `name character ${i}`);
  assert.equal(rec(156)[1] + 1, SAMPLES.length);
});
