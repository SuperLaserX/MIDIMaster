// Sequential Circuits Prophet-T8 (js/devices/defs/sequential-prophet-t8.js): the 32-byte program of Sequential's
// MIDI-9 bit map, its SysEx (the Z80 parser 0x1525), the slots, the translator; the 3.6 MAIN OS in the board model
// when the ROMs are in re/ (the whole check: tools/sequential/check_t8.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { PARAMS, SPREAD, PROGRAM_SIZE, initProgram, programFrame, requestFrame, decodeProgram, isProgram, progName, _test } from '../js/devices/defs/sequential-prophet-t8.js';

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
