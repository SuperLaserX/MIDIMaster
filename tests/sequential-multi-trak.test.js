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
