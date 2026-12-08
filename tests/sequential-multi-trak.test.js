// Sequential Circuits Multi-Trak (js/devices/defs/sequential-multi-trak.js): the 19-byte program against the 2.2 ROM's
// tables (widths at 0x3B4D, the parameter map at 0x3BC6), its SysEx encoding (low nibble, high nibble shifted right by
// one), the dumps, the Voices page, the simulator and the translator; the OS itself in the board model when present.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { WIDTHS, PARAMS, PROGRAM_SIZE, programFrame, decodeProgram, requestFrame, initProgram, getField, setField, isBlock } from '../js/devices/defs/sequential-multi-trak.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = def.objects[0];
const P = (n) => obj.params.find((p) => p.key === `p${n}`);
const ROM_WIDTHS = [6, 5, 4, 4, 5, 5, 4, 5, 6, 4, 4, 5, 5, 7, 6, 4, 4, 5, 5, 4, 5, 6, 4, 4, 5, 5, 4, 5, 7, 6];
const ROM_MAP = [0x00, 0x01, 0x42, 0x81, 0x82, 0x84, 0x08, 0x44, 0x02, 0x0c, 0x0a, 0x0b, 0x41, 0x41, 0x03, 0x88, 0x04, 0x05, 0x06, 0x07,
  0x0d, 0x0e, 0x48, 0x15, 0x10, 0x90, 0x11, 0x12, 0x13, 0x14, 0x70, 0x16, 0x0f, 0x09, 0xa0, 0x17, 0x18, 0x19, 0x1a, 0x1b];

test('Multi-Trak program: 30 fields of the ROM\'s widths, MSB first, in 19 bytes; the 40 parameters where the ROM\'s map puts them', () => {
  assert.deepEqual(WIDTHS, ROM_WIDTHS);
  assert.equal(PROGRAM_SIZE, 19);
  assert.equal(PARAMS.length, 40);
  assert.deepEqual(PARAMS.map((p) => p.address).slice(0, 3), ['A0', 'A1', 'A2']);
  for (const [n, code] of ROM_MAP.entries()) {
    const d = new Uint8Array(19);
    const p = P(n);
    writeParam(d, p, p.max ?? (p.options ? p.options[p.options.length - 1][0] : 1));
    const f = WIDTHS.map((_, k) => getField(d, k));
    if (n === 12) { assert.equal(f[29] & 1, 0, 'B2 triangle on: the bit off'); continue; }
    if (code < 0x40) assert.equal(f[code], p.max, `parameter ${p.address}`);
    else if (code === 0x70) assert.equal(f[29], 0x20, 'D0 keyboard full: field 29 bits 4-5');
    else assert.equal(f[code & 0x80 ? 28 : 29], code & 0x3f, `parameter ${p.address} switch`);
  }
  const d = new Uint8Array(19);
  setField(d, 0, 1);
  assert.equal(d[0], 0x04, 'MSB first: field 0 is bits 7-2 of byte 0');
  assert.equal(P(0).max, 48);
});

test('Multi-Trak messages: F0 01 09 pp, each byte as the low nibble and the high nibble shifted right by one', () => {
  assert.deepEqual(requestFrame(42), [0xf0, 0x01, 0x00, 42, 0xf7]);
  const d = initProgram();
  d[0] = 0xa5;
  const f = programFrame(d, 42);
  assert.equal(f.length, 43);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x01, 0x09, 42, 0x05, 0x50]);
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.match(def.describe(f), /program 42/);
});

test('Multi-Trak: no live edits; Send writes program 99 and selects it; the dumps and the Voices page', () => {
  assert.equal(obj.notLive, true);
  const out = obj.sendAll.build(initProgram(), { channel: 2 });
  assert.deepEqual([out[0].slice(0, 4), out[1]], [[0xf0, 0x01, 0x09, 99], [0xc2, 99]]);
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 102);
  const sim = def.simulate();
  const r = sim.handle(Uint8Array.from(steps[100].bytes()));
  assert.ok(steps[100].accept(r[0]) && isBlock(r[0], 0x78));
  assert.ok(steps[101].accept(sim.handle(Uint8Array.from(steps[101].bytes()))[0]));
  const v = def.objects[1];
  assert.deepEqual(v.params.find((p) => p.key === 'mode').options.map(([x]) => x), [1, 3, 4], 'the Multi-Trak\'s omni is mode 1 (0 is MIDI off)');
});

test('Multi-Trak translator: exact within the family; velocity parameters kept; the main sections from another synth', () => {
  const d = initProgram();
  writeParam(d, P(31), 9);
  assert.deepEqual(Array.from(obj.fromCommon(obj.toCommon(d), initProgram()).data), Array.from(d));
  const r = obj.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', pulseWidth: 0.5 }, { wave: 'noise', level: 0.5 }], filter: { cutoff: 0.5, env: { attack: 1 } } }, initProgram());
  assert.equal(readParam(r.data, P(5)), 1);
  assert.equal(readParam(r.data, P(9)), 16, 'noise half');
  assert.equal(readParam(r.data, P(26)), 31, 'attack: 5 bits');
});

test('Multi-Trak OS (2.2 ROM in the board model): stores, answers and plays the editor\'s programs, when present',
  { skip: !fs.existsSync('re/sequential/multi-trak/multitrak22.bin') }, async () => {
    const { MultiTrak } = await import('../tools/sequential/sixtrak_board.mjs');
    const b = new MultiTrak(fs.readFileSync('re/sequential/multi-trak/multitrak22.bin'));
    for (let k = 0; k < 400 && b.cr !== 0x95; k++) b.run(1_000_000);
    b.settle(); b.mem[0x4cfc] = 1; b.takeSent();
    const d = initProgram();
    writeParam(d, P(20), 99); writeParam(d, P(26), 21); writeParam(d, P(13), 1);
    b.send(programFrame(d, 61)); b.settle({ quiet: 200000 });
    assert.deepEqual(Array.from(b.ramAt(0x4500 + 19 * 61, 19)), Array.from(d));
    b.send(requestFrame(61)); b.settle({ quiet: 300000 });
    assert.deepEqual(b.takeSent(), programFrame(d, 61));
    b.send([0xc0, 61]); b.settle({ quiet: 150000 });
    assert.deepEqual(Array.from(b.ramAt(0x4200, 30)), WIDTHS.map((_, f) => getField(d, f)), 'the program in voice 1 as the editor\'s fields');
  });

test('Multi-Trak sequences: four in one block with a moving gap; [0xC0 | key, voice | level << 3 | long, duration] events and 1-2 byte times', async () => {
  const S = await import('../js/devices/defs/sequential-multi-trak-sequences.js');
  const { MULTITRAK_SEQUENCES: C } = await import('../js/devices/defs/sequential-multi-trak.js');
  const hx = (s) => Uint8Array.from(s.split(' '), (x) => parseInt(x, 16));
  // recordings made in the emulated OS (tools/sequential/check_multitrak_seq.mjs): four notes 24 clocks apart; a note
  // held 300 clocks (a long duration); two notes 288 clocks apart (a two-byte time)
  for (const [bytes, notes, length] of [
    ['00 00 80 00 80 00 80 00 80 00 80 00 00 d9 50 0c 18 dd 50 0c 18 e0 50 0c 18 e5 50 0c 30 8f', '0:60/12 24:64/12 48:67/12 72:72/12', 120],
    ['00 00 80 00 80 00 80 00 80 00 80 00 00 cd d0 2c 01 50 01 8f', '0:48/300', 336],
    ['00 00 80 00 80 00 80 00 80 00 80 00 00 cf 50 02 20 01 d1 50 02 18 8f', '0:50/2 288:52/2', 312],
  ]) {
    const d = S.decodeSequence(hx(bytes));
    assert.equal(d.notes.map((n) => `${n.start}:${n.note}/${n.dur}`).join(' '), notes);
    assert.equal(d.length, length);
    assert.deepEqual(S.encodeSequence({ tracks: d.tracks, notes: d.notes, length: d.length }), Array.from(hx(bytes)), 'encoded back byte for byte');
  }
  const v = S.decodeSequence(hx('00 00 80 00 80 00 80 00 80 00 80 00 00 d9 20 05 0c da 78 05 24 8f'));
  assert.deepEqual(v.notes.map((n) => [n.level, n.voice]), [[4, 0], [15, 0]], 'velocity 20 and 127 as the table at 0x3880 keeps them');
  assert.deepEqual([S.LEVEL_OF[20], S.LEVEL_OF[127], S.VELOCITY_OF[15]], [4, 15, 127]);
  // the empty memory as a cold start leaves it: four empty sequences, the gap after the first
  const empty = C.empty();
  const w = (a) => empty[a - S.BASE] | (empty[a - S.BASE + 1] << 8);
  assert.deepEqual([0x4e20, 0x4e22, 0x4e24, 0x4e26, 0x4e28, 0x4e2a, 0x4e2c, 0x4e2e].map(w), [0x4e60, 0x67d6, 0x67e4, 0x67f2, 0x6800, 0x4e6e, 0x67d6, 0x1968]);
  assert.deepEqual(Array.from(empty.subarray(0x4e60 - S.BASE, 0x4e6e - S.BASE)), [0x80, 0, 0x80, 0, 0x80, 0, 0x80, 0, 0x80, 0, 0x80, 0, 0, 0x90]);
  // a built memory reads back; a selected sequence in the middle (the gap after it) reads the same
  const ev = (tick, track, note, dur, velocity) => [{ tick, track, note, down: true, velocity }, { tick: tick + dur, track, note, down: false }];
  const seqs = [{ events: [...ev(0, 0, 48, 20, 100), ...ev(24, 2, 64, 400, 30)], length: 720, tracks: [{ program: 5, volume: 15 }, { program: 0xff }, { program: 7, volume: 9 }] },
    { events: ev(6, 5, 84, 3, 127), length: 48 }, { events: [] }, { events: ev(0, 1, 40, 96, 64), length: 96 }];
  const mem = C.build({ sequences: seqs });
  const p = C.parse(mem);
  assert.deepEqual(p.sequences.map((s) => s.notes.length), [2, 1, 0, 1]);
  assert.deepEqual(p.sequences[0].notes.map((n) => [n.note, n.voice, n.dur, n.level]), [[48, 0, 20, 10], [64, 2, 400, 4]]);
  assert.deepEqual(p.sequences[0].tracks.slice(0, 3).map((t) => [t.program, t.volume]), [[5, 15], [0xff, 0], [7, 9]]);
  assert.deepEqual(Array.from(C.build(p)), Array.from(mem), 'parse and build agree');
  assert.equal(C.isReply(C.frameOf(mem)), true);
  assert.ok(def.pages.some((pg) => pg.key === 'sequences'));
});

test('Multi-Trak stacks and splits: ten records of six [volume, program]; a split\'s lower voices and key in the high nibbles', async () => {
  const { STACK_PARAMS } = await import('../js/devices/defs/sequential-multi-trak-stacks.js');
  const P = (k) => STACK_PARAMS.find((p) => p.key === k);
  const d = new Uint8Array(120);
  P('s3v0vol').set(d, 15); P('s3v0prog').set(d, 5); P('s3v1vol').set(d, 9); P('s3v1prog').set(d, 5); P('s3v2vol').set(d, 12); P('s3v2prog').set(d, 7);
  P('s3lower').set(d, 2); P('s3key').set(d, 25);
  // the record the emulated OS took as a split with voices 1-2 below C3 (tools/sequential/check_multitrak_seq.mjs notes)
  assert.deepEqual(Array.from(d.subarray(36, 42)), [0x20 | 15, 5, (9 << 4) | 9, 5, (1 << 4) | 12, 7]);
  assert.deepEqual(['s3v1vol', 's3v2vol', 's3lower', 's3key'].map((k) => P(k).get(d)), [9, 12, 2, 25]);
  assert.equal(STACK_PARAMS.length, 140);
  assert.ok(def.objects.some((o) => o.key === 'stacks'));
});
