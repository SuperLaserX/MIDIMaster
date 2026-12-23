// The AX60 editor against the unit's own OS in the emulator (tools/akai/ax60_machine.mjs): what its panel lights, stores
// and plays. Skipped without the ROMs (re/akai).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ax, * as A from '../js/devices/defs/akai-ax60.js';
import { encodeTape, decodeTape } from '../js/devices/defs/akai-ax73-tape.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const there = (p) => fs.existsSync(new URL(p, import.meta.url));
const skip = !(there('../tools/akai/ax60_machine.mjs') && there('../re/akai/ax60/Akai AX60 v1.2 EPROM Firmware.bin') && there('../re/akai/ax80mask/Akai AX80 main CPU mask ROM.bin'));
const ctx = { channel: 0 }, T = ax._test, [o, sp] = ax.objects;
/** A memory whose programs all differ; top: the highest value. */
function memory(top = 127, n = 0) {
  const m = T.blank();
  for (let i = 0; i < 64; i++) m.set(A.tidyProgram(Uint8Array.from({ length: 26 }, (_, k) => (i * 7 + k * 31 + n) % (top + 1))), i * 26);
  for (let i = 0; i < 8; i++) m.set([i * 3, i * 5 + 1, (i % 4) << 2 | (i >> 1) << 4, i & 7, i * 2, 24 + i], A.BANK + i * 6);
  return m;
}
async function unit(mem = null) {
  const { Ax60 } = await import('../tools/akai/ax60_machine.mjs');
  const ram = new Uint8Array(0x1000); if (mem) ram.set(mem);
  return new Ax60({ ram }).boot(1000);
}
const held = (m) => m.ram.slice(0, A.USED);
const send = (m, msgs) => { for (const b of msgs) m.midi(b, { after: Math.max(ax.minGap, ax.gapAfter(b)) }); };
const use = (mem) => { Object.assign(ax._unit, { mem: null, known: false, waiting: new Set(), live: true, g: null }); if (mem) T.setCopy(mem, true); };
const P = (k) => o.params.find((p) => p.key === k);
const LIGHT = {
  lfoDest: ['', 'LFO VCO', 'LFO VCF', 'LFO VCA'], lfoWave: ['LFO saw down', 'LFO saw up', 'LFO triangle', 'LFO square', 'LFO random'], octave: ["32'", "16'", "8'", "4'", "2'"], wave: ['saw', 'triangle', 'pulse', 'triangle + saw'],
  noise: ['', 'NOISE'], sampler: ['', 'SAMPLER'], polarity: ['EG +', 'EG -'], gate: ['', 'VCA GATE'], egPanel: ['VCA EG', 'VCF EG'], chorus: ['', 'CHORUS 1', 'CHORUS 2'],
};

test('AX60 OS: the panel lights what the editor names, for every value of every list; every slider moves its own setting', { skip }, async () => {
  const m = await unit();
  for (const [key, names] of Object.entries(LIGHT)) for (let v = 0; v < names.length; v++) {
    const d = A.initProgram(); writeParam(d, P(key), v); m.ram.set(d, 9 * 26); // straight into the memory: MIDI cannot carry all of them
    m.midi([0xc0, 9], { after: 60 }); assert.equal(m.digits(), '22');
    const on = m.lights().filter((x) => names.includes(x)); assert.deepEqual(on, names[v] ? [names[v]] : [], `${key} = ${v}`);
    assert.deepEqual(m.edit(), d);
  }
  const at = { reso: 'reso', cutoff: 'cutoff', balance: 'balance', vcoEg: 'pitchEnv', pwSpeed: 'pwm', width: 'pw', hpf: 'hpf', vcoMod: 'vcoMod', keyFollow: 'keyFollow', lfoDepth: 'lfoDepth', lfoSpeed: 'lfoRate', lfoDelay: 'lfoDelay' };
  const env = { egDepth: ['level', 'vcfEnv'], attack: ['a1', 'a2'], decay: ['d1', 'd2'], sustain: ['s1', 's2'], release: ['r1', 'r2'] };
  for (const which of [0, 1]) {
    m.press(which ? 'vcfEg' : 'vcaEg');
    for (const [slider, keys] of Object.entries({ ...env, ...(which ? {} : at) })) for (const v of [255, 3, 201]) {
      m.slide(slider, v); m.ms(120);
      const d = m.edit(), key = Array.isArray(keys) ? keys[which] : keys;
      assert.equal(readParam(d, P(key)), v, `${slider} sets ${key}`);
    }
  }
  for (const [button, key] of Object.entries({ octave: 'octave', wave: 'wave', noise: 'noise', sampler: 'sampler', polarity: 'polarity', gate: 'gate', lfoSelect: 'lfoDest', lfoWave: 'lfoWave', chorus: 'chorus' })) {
    const seen = new Set();
    for (let i = 0; i < P(key).options.length; i++) { m.press(button); seen.add(readParam(m.edit(), P(key))); }
    assert.equal(seen.size, P(key).options.length, `${button} goes through every ${key}`);
  }
});

test('AX60 OS: a sound is heard through program 11, which is put back; the level by its controller; values over 127 end a message', { skip }, async () => {
  const mem = memory(), m = await unit(mem); use(mem);
  const d = mem.slice(26 * 9, 26 * 10);
  for (let v = 0; v < 25; v++) { d[7] = v * 5; send(m, o.sendParam(P('cutoff'), d[7], d, ctx)); }
  m.ms(60); assert.deepEqual(m.edit(), A.forMidi(d)); assert.deepEqual(held(m), mem, 'the memory is as it was');
  send(m, [o.sendParam(P('level'), 77, d, ctx)]); d[18] = 77; m.ms(40); assert.deepEqual(m.edit(), A.forMidi(d));
  send(m, [o.slots.recall(0, 12, ctx)]); m.ms(60); assert.equal(m.digits(), '25'); assert.deepEqual(m.edit(), mem.slice(26 * 12, 26 * 13));
  // out of MIDI's reach
  m.midi([0xf0, 0x47, 1, 2, 200, 3, 0xf7]); assert.deepEqual([...m.ram.slice(0, 4)], [1, 2, mem[2], mem[3]]);
  use(); d[7] = 255; d[0] |= 128; d[1] |= 128; send(m, o.sendAll.build(d, ctx)); m.ms(60); assert.deepEqual(m.edit(), A.forMidi(d)); assert.deepEqual(m.ram.slice(0, 26), A.forMidi(d));
  // MEMORY PROTECT is in the hardware
  const p = await unit(mem); p.protect = true; send(p, o.sendAll.build(A.initProgram(), ctx)); p.ms(60); assert.deepEqual(p.edit(), mem.slice(0, 26));
});

test('AX60 OS: a store and the whole memory arrive at full MIDI speed, with six notes held and the arpeggio running', { skip }, async () => {
  const mem = memory();
  for (const busy of [() => {}, (m) => { for (const k of [48, 52, 55, 60, 64, 67]) m.midi([0x90, k, 100], { after: 2 }); }, (m) => { m.press('arp'); for (let k = 10; k < 16; k++) m.key(k); m.slide('arpSpeed', 255); }]) {
    const m = await unit(mem); use(mem); busy(m);
    const d = A.initProgram(), msgs = o.slots.store(0, 63, ctx, d), want = mem.slice(); want.set(d, 63 * 26);
    assert.equal(msgs[0].length, 1667); send(m, msgs); m.ms(80);
    assert.deepEqual(held(m), want); assert.deepEqual(m.edit(), d); assert.deepEqual(ax._unit.mem, want, 'the copy follows'); assert.equal(ax._unit.waiting.size, 0);
    const other = memory(127, 40); m.midi(A.memoryMsg(other), { after: 80 }); assert.deepEqual(held(m), other);
  }
});

test('AX60 OS: a split stored here is what SET recalls: programs, voices, unison, wheel, both channels, the split point', { skip }, async () => {
  const mem = memory(), m = await unit(mem); use(mem);
  for (let i = 0; i < 8; i++) {
    const d = Uint8Array.of(i * 7 % 64, 63 - i, ((i & 3) << 2) | ((3 - (i & 3)) << 4), 1 | ((i & 3) << 1), (i * 5) % 16, 30 + i);
    send(m, sp.slots.store(0, i, ctx, d)); m.press('set', i, 'set'); m.ms(80);
    const g = (k) => readParam(d, sp.params.find((p) => p.key === k)), L = m.lights();
    assert.equal(m.number(), g('upper')); assert.equal(m.number(true), g('lower')); assert.equal(m.digits(), A.label(g(L.includes('LOWER') ? 'lower' : 'upper')));
    for (const [k, l] of [['unisonU', 'UNISON UPPER'], ['unisonL', 'UNISON LOWER'], ['wheelU', 'WHEEL UPPER'], ['wheelL', 'WHEEL LOWER']]) assert.equal(L.includes(l), !!g(k), `${k} of ${i}`);
    assert.deepEqual(L.filter((x) => /^\d-\d$/.test(x)), [sp.params.find((p) => p.key === 'mode').options[g('mode')][1]]);
    assert.ok(L.includes('UPPER') !== L.includes('LOWER'));
    m.midi([0xc0 | g('channel'), 5]); assert.equal(m.number(), 5); assert.equal(m.number(true), g('lower'));
    m.midi([0xc0 | g('channelL'), 6]); assert.equal(m.number(true), 6); assert.equal(m.number(), 5);
    assert.deepEqual([...m.ram.slice(0x800, 0x807)].slice(5, 6), [30 + i]);
  }
  // which side a key plays: the split point itself is the first key of the upper side
  const d = Uint8Array.of(0, 1, 0, 1 | 2 << 1, 0, 36); send(m, sp.slots.store(0, 0, ctx, d)); m.press('set', 0, 'set'); m.ms(50); m.sent.length = 0;
  m.key(36 - 12); m.key(36 - 13); m.ms(40);
  const on = []; for (let i = 0; i < m.sent.length; i++) if ((m.sent[i] & 0xf0) === 0x90) on.push([m.sent[i] & 15, m.sent[i + 1]]);
  assert.deepEqual(on.slice(0, 2), [[0, 60], [1, 59]]);
});

test('AX60 OS: Auto Tune starts from its MIDI message', { skip }, async () => {
  const m = await unit(memory()); m.cpu.rxByte(0xf6); m.ms(60); assert.equal(m.ram[0x811], 0x80);
});

test('AX60 OS: its tape recordings open here, and ours load and verify there', { skip }, async () => {
  const mem = memory(255), m = await unit(mem);
  const record = (key) => {
    m.press('tape', 8 + 5); m.tape.length = 0; const from = m.cpu.cycles; m.press(key);
    const e = m.tape, secs = key === 10 ? 60 : 38; m.ms(secs * 1000);
    const x = new Float32Array(Math.ceil((m.cpu.cycles - from) / 4e6 * 44100)); let k = 0;
    for (let i = 0; i < x.length; i++) { while (k + 1 < e.length && e[k + 1][0] <= from + i / 44100 * 4e6) k++; x[i] = e[k]?.[1] ? 0.5 : -0.5; }
    m.press('tape'); return decodeTape(x, 44100, [A.TAPE_ALL, A.TAPE_HALF]);
  };
  const [all] = record(8 + 2); assert.equal(all.bad, 0); assert.equal(all.data.length, 1720); assert.deepEqual(all.data.slice(0, A.USED), held(m));
  const [two] = record(8 + 4); assert.equal(two.bad, 0); assert.deepEqual(two.data, held(m).slice(832, 1664));
  // and back, 0-255
  const u = await unit(), want = memory(255, 9); use(want); assert.ok(!A.fits(want));
  const DONE = '{31}{f3}', w = encodeTape(T.tapeOf('all'));
  const play = (key) => { u.press('tape', key); u.press(8 + 2); const t0 = u.cpu.cycles; u.tapeIn = (c) => (w[Math.floor((c - t0) / 4e6 * 44100)] ?? 0) > 0; u.ms(w.length / 44.1 + 500); u.tapeIn = null; let t = u.digits(); for (let i = 0; i < 40 && !t.trim(); i++) { u.ms(50); t = u.digits(); } u.press('tape'); return t; };
  assert.equal(play(8 + 7), DONE); assert.deepEqual(held(u), want); assert.equal(play(8 + 6), DONE, 'verified');
  u.ram[700] ^= 1; assert.equal(play(8 + 6), '{79}{50}', 'a difference is reported');
});
