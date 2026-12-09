// Sequential Circuits Prophet-T8 (js/devices/defs/sequential-prophet-t8.js): the 32-byte program of Sequential's
// MIDI-9 bit map, its SysEx (the Z80 parser 0x1525), the slots, the translators, the temperament (F0 01 07); the
// Z8000 disassembler and Z8002 core written for its Final processor (tools/sequential/z8000_dis.mjs, z8000_emu.mjs);
// the 3.6 MAIN and Final code in the board model when the ROMs are in re/ (the whole check: tools/sequential/check_t8.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { PARAMS, SPREAD, PROGRAM_SIZE, initProgram, programFrame, requestFrame, decodeProgram, isProgram, progName, _test,
  TEMP_PARAMS, TEMPERAMENT_SIZE, PITCH_CLASSES, temperamentFrame, isTemperament, decodeTemperament, temperamentFromCents } from '../js/devices/defs/sequential-prophet-t8.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { decode, format, follow } from '../tools/sequential/z8000_dis.mjs';
import { Z8002 } from '../tools/sequential/z8000_emu.mjs';

const P = (k) => PARAMS.find((p) => p.key === k);

test('Prophet-T8 program: every bit owned once, the unused ones as MIDI-9 marks them', () => {
  const own = Array.from({ length: PROGRAM_SIZE }, () => new Array(8).fill(null));
  const claim = (b, i, k) => { assert.equal(own[b][i], null, `${k} and ${own[b][i]} at ${b}.${i}`); own[b][i] = k; };
  for (const [b, key, , , w] of _test.KNOBS) for (let i = 0; i < w; i++) claim(b, i, key);
  for (const [b, key] of _test.SWITCHES) claim(b, 7, key);
  for (const [k, bytes] of Object.entries(SPREAD)) for (const b of bytes) claim(b, 6, k);
  const free = []; own.forEach((bits, b) => bits.forEach((o, i) => { if (!o) free.push(`${b.toString(16)}.${i}`); }));
  assert.deepEqual(free, ['4.6', '6.5', '10.5', '12.5', '13.5', '13.6', '19.5', '1b.5', '1c.5', '1d.5', '1e.5', '1f.5']);
  // the spread values: most significant bit first
  const d = new Uint8Array(PROGRAM_SIZE);
  P('splitKey').set(d, 0b10000001); P('progVolume').set(d, 0b1001); P('link').set(d, 0b100001);
  assert.deepEqual([0x01, 0x12, 0x15, 0x18, 0x19, 0x1f].map((b) => (d[b] >> 6) & 1), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual([0x02, 0x16, 0x1b].map((b) => (d[b] >> 6) & 1), [0, 0, 0]);
  assert.equal(P('splitKey').options[27][1], 'C3', 'key 27 = MIDI note 60 (the OS: note - 33)');
  assert.equal(P('prAmt').format(64), '0', 'a bipolar knob shows 0 at the centre the OS uses');
});

test('Prophet-T8 messages: F0 01 00 pp asks, F0 01 03 pp + 64 nibbles (low first) answers and stores; L11-R88', () => {
  assert.deepEqual(requestFrame(70), [0xf0, 0x01, 0x00, 70, 0xf7]);
  const d = initProgram(); d[3] = 0xa5;
  const f = programFrame(d, 9);
  assert.equal(f.length, 69);
  assert.deepEqual(f.slice(4 + 6, 4 + 8), [0x5, 0xa], 'byte 3 0xA5 as 5, A');
  assert.ok(isProgram(f));
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.deepEqual([progName(0), progName(7), progName(63), progName(64), progName(127)], ['L11', 'L18', 'L88', 'R11', 'R88']);
  const obj = def.objects[0];
  assert.deepEqual([obj.slots.slotLabel(0, 9), obj.slots.slotLabel(1, 63)], ['L22', 'R88']);
  assert.deepEqual(obj.sendAll.build(d, { channel: 2 })[1], [0xc2, 127]);
});

test('Prophet-T8 translator: exact within the family, the main sections from another synth', () => {
  const d = initProgram(); P('cutoff').set(d, 90); P('sync').set(d, 1);
  const c = _test.toCommon(d);
  assert.equal(c.filter.cutoff, 0.709);
  assert.deepEqual(Array.from(_test.fromCommon(c, new Uint8Array(PROGRAM_SIZE)).data), Array.from(d));
  const r = _test.fromCommon({ ...c, extra: undefined }, new Uint8Array(PROGRAM_SIZE));
  assert.equal(P('cutoff').get(r.data), 90);
  assert.equal(P('sawA').get(r.data), 1);
});

const MAIN = 're/sequential/prophet-t8/fw/t8main36.bin', FINAL = 're/sequential/prophet-t8/fw/t8final36.bin';
test('Prophet-T8 OS (3.6 MAIN in the board model): stores, answers, and expands a program change, when present',
  { skip: !fs.existsSync(MAIN) || !fs.existsSync(FINAL) }, async () => {
    const { T8Board } = await import('../tools/sequential/t8_board.mjs');
    const b = new T8Board(fs.readFileSync(MAIN), { final: fs.readFileSync(FINAL) });
    b.boot(30_000_000);
    const d = initProgram(); P('cutoff').set(d, 0x55); P('prAmt').set(d, 64);
    b.send(programFrame(d, 70)); b.settle(); b.run(6_000_000);
    assert.deepEqual(Array.from(b.mem.slice(0x4000 + 32 * 6, 0x4000 + 32 * 7)), Array.from(d), 'R17 at 0x40C0');
    b.takeSent();
    b.send(requestFrame(70)); b.settle(); b.run(2_000_000); b.settle();
    const s = b.takeSent();
    assert.deepEqual(s.slice(s.indexOf(0xf0)), programFrame(d, 70));
    b.mem[0x6086] |= 1; // MIDI program changes on (RECORD + 1)
    b.send([0xc0, 70]); b.settle(); b.run(6_000_000);
    assert.equal((b.mem[0xe080 + 0x1c] << 8) | b.mem[0xe080 + 0x1d], 0x55 << 7, 'the cutoff word');
    assert.equal((b.mem[0xe080 + 0x0a] << 8) | b.mem[0xe080 + 0x0b], 0, 'the pressure amount at its centre');
  });

test('Prophet-T8 temperament: F0 01 07 nn + 4 nibbles (least significant first), C-B, signed 1/128 semitones', () => {
  assert.deepEqual(temperamentFrame(9, -54), [0xf0, 0x01, 0x07, 9, 0xa, 0xc, 0xf, 0xf, 0xf7], '-54 = FFCA');
  assert.deepEqual(decodeTemperament(temperamentFrame(3, 1000)), { n: 3, value: 1000 });
  assert.ok(isTemperament(temperamentFrame(11, 0)) && !isTemperament(temperamentFrame(12, 0)), 'entries 0-11 only');
  assert.deepEqual(TEMP_PARAMS.map((p) => p.label), PITCH_CLASSES);
  const obj = def.objects.find((o) => o.key === 'temperament');
  const d = obj.init();
  assert.equal(d.length, TEMPERAMENT_SIZE);
  writeParam(d, TEMP_PARAMS[1], -128); writeParam(d, TEMP_PARAMS[11], 16383);
  assert.deepEqual(Array.from(d.slice(2, 4)), [0x80, 0xff], 'low byte first, as the Z80 stores it at 0xE5A2');
  assert.equal(readParam(d, TEMP_PARAMS[1]), -128);
  assert.equal(writeParam(d, TEMP_PARAMS[0], 99999) && readParam(d, TEMP_PARAMS[0]), 16383, 'held to the range');
  assert.equal(TEMP_PARAMS[0].format(-64), '-50.0 cents');
  assert.deepEqual(TEMP_PARAMS[1].send(-128), temperamentFrame(1, -128));
  const frames = obj.sendAll.build(d);
  assert.equal(frames.length, 12);
  assert.deepEqual(Array.from(obj.fromSyx(frames)), Array.from(d));
  assert.deepEqual(Array.from(obj.fromSyx(sysexSplit(obj.toSyx(d)))), Array.from(d));
  // presets: cents to 1/128 semitones
  let set = null; obj.actions.find((a) => a.label === 'Just (C)').run({ setData: (x) => { set = x; } });
  assert.equal(readParam(set, TEMP_PARAMS[4]), Math.round(-13.69 * 1.28), 'E of just intonation');
  assert.deepEqual(Array.from(temperamentFromCents(new Array(12).fill(0))), new Array(24).fill(0));
  // the Head Library: recognised, one item for the temperament's messages
  assert.ok(def.recognise(frames[0]));
  const items = def.libraryItems([programFrame(initProgram(), 4), ...frames]);
  assert.deepEqual(items.map((i) => i.object), ['program', 'temperament']);
  assert.deepEqual(Array.from(items[1].data), Array.from(d));
  assert.match(def.describe(frames[1]), /temperament C# -128/);
});

test('Prophet-T8 temperament translator: exact within the family, a micro tuning\'s octave from C3 otherwise', () => {
  const d = temperamentFromCents([0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73]);
  const c = _test.temperamentToCommon(d);
  assert.equal(c.kind, 'tuning');
  assert.equal(c.cents.length, 128);
  assert.ok(Math.abs(c.cents[64] - (6400 + (readParam(d, TEMP_PARAMS[4]) * 100) / 128)) < 0.01, 'E4: 6400 cents and its entry');
  assert.deepEqual(Array.from(_test.temperamentFromCommon(c).data), Array.from(d));
  const other = _test.temperamentFromCommon({ ...c, extra: undefined });
  assert.deepEqual(Array.from(other.data), Array.from(d), 'from the cents alone: the same steps');
  assert.ok(other.report.approximated.length);
  const none = _test.temperamentFromCommon({ kind: 'tuning' });
  assert.deepEqual(Array.from(none.data), new Array(24).fill(0));
  assert.ok(def.objects.find((o) => o.key === 'temperament').patchKinds.includes('microtuning'), 'a DX7II micro tuning loads into it');
});

test('Z8000 disassembler: the manual\'s encodings on the Final processor\'s own instructions', () => {
  const at = (pc, words) => { const m = new Map(words.map((w, i) => [pc + 2 * i, w])); const ins = decode((a) => m.get(a) ?? 0, pc); return [format(ins), ins.len]; };
  assert.deepEqual(at(6, [0x210f, 0xcf00]), ['LD R15,#0xCF00', 4]);
  assert.deepEqual(at(0xe, [0x7d2d]), ['LDCTL PSAP,R2', 2]);
  assert.deepEqual(at(0x18, [0x0db5, 0x0000]), ['LD @R11,#0x0000', 4]);
  assert.deepEqual(at(0x1c, [0xa9b1]), ['INC R11,#2', 2]);
  assert.deepEqual(at(0x1e, [0xfa84]), ['DJNZ R10,0x0018', 2]);
  assert.deepEqual(at(0x30, [0x5c01, 0x000e, 0xc000]), ['LDM R0,0xC000,#15', 6]);
  assert.deepEqual(at(0x6e, [0xbbb1, 0x00a0]), ['LDIR @R10,@R11,R0', 4]);
  assert.deepEqual(at(0x72, [0x650d, 0xc054]), ['SET 0xC054,#13', 4]);
  assert.deepEqual(at(0x92, [0x3b06, 0x0006]), ['OUT 0x0006,R0', 4]);
  assert.deepEqual(at(0xb6, [0x7c06]), ['EI NVI', 2]);
  assert.deepEqual(at(0xce, [0xe806]), ['JR 0x00DC', 2]);
  assert.deepEqual(at(0x18a, [0xaca2]), ['EXB RH2,RL2', 2]);
  assert.deepEqual(at(0x19a, [0xb331, 0x0002]), ['SLL R3,#2', 4]);
  assert.deepEqual(at(0x1a0, [0x6132, 0xc5a0]), ['LD R2,0xC5A0(R3)', 4]);
  assert.deepEqual(at(0x244, [0xb349, 0xffff]), ['SRA R4,#1', 4]);
  assert.deepEqual(at(0x462, [0x5952, 0x152c]), ['MULT RR2,0x152C(R5)', 4]);
  assert.deepEqual(at(0x466, [0xb32d, 0x0001]), ['SLAL RR2,#1', 4]);
  assert.deepEqual(at(0x46a, [0x1602, 0x0000, 0x8000]), ['ADDL RR2,#0x00008000', 6]);
  assert.deepEqual(at(0xb5c, [0x1fa0]), ['CALL @R10', 2]);
  assert.deepEqual(at(0xbee, [0x7b00]), ['IRET', 2]);
  assert.deepEqual(at(0xe1a, [0x1ce9, 0x0805]), ['LDM @R14,R8,#6', 4]);
  assert.deepEqual(at(0xa36, [0x7b0a]), ['MBIT', 2]);
  assert.deepEqual(at(0x9d0, [0x9e08]), ['RET', 2]);
});

test('Z8002 core: arithmetic, flags, loops and the stack', () => {
  // LD R1,#5; LD R3,#-7; MULT RR2,R1 (R3 * R1); EXB RH4,RL4 with R4 = 0x1234; DJNZ to count R5 to 0; CALL / RET; LDIR
  const prog = [0x2101, 0x0005, 0x2103, 0xfff9, 0x9912, 0x2104, 0x1234, 0xacc4, 0x2105, 0x0003, 0x2106, 0x0000,
    0xa960, 0xf582, 0x210f, 0xcf00, 0x5f00, 0x0040, 0x7a00];
  const mem = new Uint8Array(0x10000);
  prog.forEach((w, i) => { mem[2 * i] = w >> 8; mem[2 * i + 1] = w & 0xff; });
  [0x2107, 0x0042, 0x9e08].forEach((w, i) => { mem[0x40 + 2 * i] = w >> 8; mem[0x41 + 2 * i] = w & 0xff; }); // LD R7,#0x42; RET
  const cpu = new Z8002({ read8: (a) => mem[a], write8: (a, v) => { mem[a] = v; }, input: () => 0, output: () => {} });
  cpu.pc = 0; cpu.fcw = 0x4000;
  for (let k = 0; k < 40 && !cpu.halted; k++) cpu.step();
  assert.equal((cpu.r[2] << 16 | cpu.r[3]) | 0, -35, 'MULT: the low half times the source, a 32-bit product');
  assert.equal(cpu.r[4], 0x3412, 'EXB swaps the bytes');
  assert.deepEqual([cpu.r[5], cpu.r[6]], [0, 3], 'DJNZ ran the INC three times');
  assert.equal(cpu.r[7], 0x42, 'CALL / RET');
  assert.equal(cpu.r[15], 0xcf00, 'the stack back where it was');
  assert.ok(cpu.halted);
});

test('Prophet-T8 Final processor (Z8002): its code disassembles whole; the temperament reaches the voices, when present',
  { skip: !fs.existsSync(MAIN) || !fs.existsSync(FINAL) }, async () => {
    const img = fs.readFileSync(FINAL);
    const rd = (a) => (img[a] << 8) | img[a + 1];
    const entries = [rd(4)]; for (let k = 4; k <= 0x18; k += 4) entries.push(rd(0x1e00 + k + 2)); // reset, the traps, NMI, NVI (PSAP 0x1E00)
    const { seen } = follow(rd, entries, { inRange: (a) => a < 0x2000 });
    assert.ok(seen.size > 1100 && [...seen.values()].every((i) => i.op !== 'BAD'), 'every reached word decodes');
    assert.equal(format(seen.get(0x1a0)), 'LD R2,0xC5A0(R3)', 'the temperament read');
    const { T8Board } = await import('../tools/sequential/t8_board.mjs');
    const b = new T8Board(fs.readFileSync(MAIN), { final: img });
    b.boot(30_000_000);
    assert.equal(b.mem[0xe054] & 0x20, 0, 'the Final processor took the power-up tune request');
    b.send(temperamentFrame(0, -54)); b.settle();
    assert.deepEqual([b.mem[0xe5a0], b.mem[0xe5a1]], [0xca, 0xff]);
    b.send([0x90, 60, 100]); b.settle({ quiet: 60000 }); b.run(500_000);
    const v = [...Array(8).keys()].find((k) => (b.word(0xc236 + 0x40 * k) >> 8) === (0x80 | 27));
    assert.ok(v != null, 'C3 (key 27) started a voice');
    assert.equal(b.word(0xc204 + 0x40 * v), 0xffca, 'its oscillator A word: the C entry');
  });

/** The messages of a byte string. */
function sysexSplit(bytes) {
  const out = []; let cur = null;
  for (const x of bytes) { if (x === 0xf0) cur = [x]; else if (cur) { cur.push(x); if (x === 0xf7) { out.push(cur); cur = null; } } }
  return out;
}
