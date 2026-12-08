// Sequential Circuits Six-Trak (js/devices/defs/sequential-six-trak.js): the program format against the v1.1 ROM's
// own tables (field widths at 0x38A2, the parameter -> field table at 0x387E), the SysEx messages of its receiver
// (0x1686) and sender (0x187E), the CCs of the parameter chart, the simulator, the dump and the translator.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, { WIDTHS, PARAMS, PROGRAM_SIZE, programFrame, decodeProgram, requestFrame, liveMessage, initProgram, getField, setField, _test } from '../js/devices/defs/sequential-six-trak.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { Emitter } from '../js/core/emitter.js';

const obj = def.objects[0];
const P = (n) => obj.params.find((p) => p.key === `p${n}`);

// the ROM: 0x38A2 (count 27, then the widths) and 0x387E (parameter 0-35 -> field / flag)
const ROM_WIDTHS = [27, 6, 5, 4, 4, 4, 4, 4, 4, 6, 4, 5, 5, 7, 6, 4, 4, 4, 4, 4, 6, 4, 4, 4, 4, 4, 6, 6];
const ROM_MAP = [0x00, 0x01, 0x02, 0xc2, 0x03, 0x88, 0x04, 0x05, 0x06, 0x07, 0x81, 0x82, 0x84, 0x08, 0xc4, 0x09, 0x0a, 0xc1, 0x0b, 0x0c, 0x0d, 0x0e,
  0x90, 0x0f, 0x10, 0x11, 0x12, 0xc8, 0xf0, 0x13, 0x15, 0x16, 0x17, 0x18, 0x14, 0xa0];
// the chart's widths by parameter number
const CHART = [6, 5, 4, 1, 4, 1, 4, 4, 4, 4, 1, 1, 1, 6, 1, 4, 5, 1, 5, 7, 6, 4, 1, 4, 4, 4, 4, 1, 2, 6, 4, 4, 4, 4, 4, 1];

test('Six-Trak program: 27 fields of the ROM\'s widths, 126 bits in 16 bytes; every parameter where the ROM puts it', () => {
  assert.deepEqual(WIDTHS, ROM_WIDTHS.slice(1));
  assert.equal(WIDTHS.reduce((a, b) => a + b), 126);
  assert.equal(PROGRAM_SIZE, 16);
  assert.equal(PARAMS.length, 36);
  PARAMS.forEach((p, n) => assert.equal(p.bits, CHART[n], `parameter ${n} width (chart)`));
  // each parameter changes exactly the bits the ROM's table gives it
  for (const [n, code] of ROM_MAP.entries()) {
    const d = new Uint8Array(16);
    writeParam(d, P(n), P(n).max ?? 1);
    const fields = WIDTHS.map((_, f) => getField(d, f));
    if (code < 0x80) assert.deepEqual(fields.map((v, f) => (f === code ? 0 : v)), Array(27).fill(0), `parameter ${n} only in field ${code}`) || assert.equal(fields[code], (1 << WIDTHS[code]) - 1);
    else if (code === 0xf0) assert.equal(fields[26], 0x20, 'keyboard amount 2 in field 26 bits 4-5');
    else assert.equal(fields[code & 0x40 ? 26 : 25], code & 0x3f, `parameter ${n} flag`);
  }
  // LSB first: field 0 bit 0 is byte 0 bit 0; field 1 starts at bit 6
  const d = new Uint8Array(16);
  setField(d, 1, 1);
  assert.deepEqual(Array.from(d.slice(0, 2)), [0x40, 0]);
});

test('Six-Trak messages: request F0 01 00 pp F7; program F0 01 05 pp + 32 nibbles low first + F7', () => {
  assert.deepEqual(requestFrame(42), [0xf0, 0x01, 0x00, 42, 0xf7]);
  const d = initProgram();
  const f = programFrame(d, 42);
  assert.equal(f.length, 37);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x01, 0x05, 42, d[0] & 15, d[0] >> 4]);
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.equal(decodeProgram([0xf0, 0x01, 0x08, 3, ...Array(32).fill(1), 0xf7]).pp, 3, 'the receiver takes 08 as 05');
  assert.match(def.describe(f), /program 42/);
});

test('Six-Trak CCs: parameter n is CC n + 2, the value left-justified in 7 bits', () => {
  assert.deepEqual(liveMessage(P(19), 127, { channel: 3 }), [0xb3, 21, 127], 'cutoff, 7 bits');
  assert.deepEqual(liveMessage(P(2), 15, { channel: 0 }), [0xb0, 4, 120], 'glide, 4 bits: 15 * 8');
  assert.deepEqual(liveMessage(P(35), 1, { channel: 0 }), [0xb0, 37, 64], 'unison: 64');
  assert.deepEqual(liveMessage(P(28), 2, { channel: 0 }), [0xb0, 30, 64], 'keyboard amount, 2 bits');
});

test('Six-Trak memory: Edit reads a program, Store writes it; the complete dump is 100 programs and the sequencer', async () => {
  const sim = _test.simulate();
  const g = new Emitter();
  Object.assign(g, { def, objectData: {}, connected: true, get ctx() { return { channel: 0 }; },
    client: { s: { timeout: 1000 }, request: async (b, o) => { const hit = (sim.handle(Uint8Array.from(b)) || []).find((x) => o.match(null, x)); if (!hit) throw new Error('no reply'); return { raw: hit }; } } });
  const api = objectApi(g, obj);
  const d = await obj.slots.fetch(api, 0, 17);
  assert.deepEqual(Array.from(d), Array.from(sim.state.slots[17]));
  writeParam(d, P(19), 5);
  sim.handle(Uint8Array.from(obj.slots.store(0, 99, {}, d)));
  assert.equal(readParam(sim.state.slots[99], P(19)), 5);
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 101);
  assert.equal(steps[0].entry, 'Programs');
  const r = sim.handle(Uint8Array.from(steps[5].bytes()));
  assert.ok(steps[5].accept(r[0]) && !steps[6].accept(r[0]));
  assert.equal(def.libraryItems(r)[0].label, 'Program 05');
  const seq = sim.handle(Uint8Array.from(steps[100].bytes()));
  assert.ok(steps[100].accept(seq[0]));
});

test('Six-Trak translator: exact within the family; waves, filter and envelopes from another synth', () => {
  const d = initProgram();
  writeParam(d, P(20), 40);
  const c = obj.toCommon(d);
  assert.deepEqual(Array.from(obj.fromCommon(c, initProgram()).data), Array.from(d));
  const r = obj.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', pulseWidth: 0.25 }, { wave: 'noise', level: 0.5 }], filter: { type: 'lpf', cutoff: 0.5, envDepth: -0.5 },
    voice: { mode: 'unison' }, effects: { reverb: { level: 0.5 } } }, initProgram());
  assert.equal(readParam(r.data, P(12)), 1);
  assert.equal(readParam(r.data, P(10)), 0);
  assert.equal(readParam(r.data, P(22)), 1, 'negative envelope depth: invert on');
  assert.equal(readParam(r.data, P(35)), 1);
  assert.ok(r.report.dropped.some((x) => /effects/.test(x)));
});
