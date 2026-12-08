// Sequential Circuits Six-Trak (js/devices/defs/sequential-six-trak.js): the program format against the v1.1 ROM's
// own tables (field widths at 0x38A2, the parameter -> field table at 0x387E), the SysEx messages of its receiver
// (0x1686) and sender (0x187E), the CCs of the parameter chart, the simulator, the dump and the translator.

import { test } from 'node:test';
import fs from 'node:fs';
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
    if (code < 0x80) { assert.deepEqual(fields.map((v, f) => (f === code ? 0 : v)), Array(27).fill(0), `parameter ${n} only in field ${code}`); assert.equal(fields[code], P(n).max); }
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

test('Six-Trak CCs: parameter n is CC n + 2, the value left-justified in 7 bits; F0 01 7E F7 first (the enable)', () => {
  const t = 5e12;
  assert.deepEqual(liveMessage(P(19), 127, { channel: 3 }, t), [[0xf0, 0x01, 0x7e, 0xf7], [0xb3, 21, 127]], 'the enable before the first CC');
  assert.deepEqual(liveMessage(P(2), 15, { channel: 0 }, t + 1), [0xb0, 4, 120], 'glide, 4 bits: 15 * 8');
  assert.deepEqual(liveMessage(P(35), 1, { channel: 0 }, t + 2), [0xb0, 37, 64], 'unison: 64');
  assert.deepEqual(liveMessage(P(28), 2, { channel: 0 }, t + 3), [0xb0, 30, 64], 'keyboard amount, 2 bits');
  assert.equal(liveMessage(P(0), 1, { channel: 0 }, t + 60000).length, 2, 'again after 30 s without edits');
  assert.equal(P(0).max, 48, 'the OS stops the oscillator frequency at 48');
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

test('Six-Trak OS (v1.1 ROM in the Z80 board model): stores, answers and takes CCs as the editor expects, when present',
  { skip: !fs.existsSync('re/sequential/six-trak/fw/sixtrak_v11.bin') }, async () => {
    const { SixTrak } = await import('../tools/sequential/sixtrak_board.mjs');
    const b = new SixTrak(fs.readFileSync('re/sequential/six-trak/fw/sixtrak_v11.bin'));
    b.run(8_000_000); b.settle(); b.takeSent();
    const d = initProgram();
    writeParam(d, P(19), 99); writeParam(d, P(35), 1); writeParam(d, P(28), 1);
    b.send(programFrame(d, 61)); b.settle({ quiet: 200000 });
    assert.deepEqual(Array.from(b.ramAt(0x4480 + 16 * 61, 16)), Array.from(d), 'stored in slot 61');
    b.send(requestFrame(61)); b.settle({ quiet: 300000 });
    assert.deepEqual(b.takeSent(), programFrame(d, 61), 'answered with the editor\'s message');
    b.send([0xb0, 21, 5]); b.settle({ quiet: 100000 });
    assert.notEqual(b.ramAt(0x4200 + 12, 1)[0], 5, 'a CC before the enable is ignored');
    b.send([...[0xf0, 0x01, 0x7e, 0xf7], 0xb0, 21, 5]); b.settle({ quiet: 100000 });
    assert.equal(b.ramAt(0x4200 + 12, 1)[0], 5, 'after F0 01 7E F7 the CC sets the cutoff');
  });

test('MAX: the Six-Trak\'s program with product 08; ROM presets 00-79 read only, user programs 80-99', async () => {
  const max = (await import('../js/devices/defs/sequential-max.js')).default;
  const o = max.objects[0], s = o.slots;
  assert.deepEqual(max.deviceIds, ['sequential-max']);
  assert.deepEqual(s.banks, [[0, 'ROM presets'], [1, 'User']]);
  assert.deepEqual([s.count(0), s.count(1), s.slotLabel(1, 0), s.writable(0), s.writable(1)], [80, 20, '80', false, true]);
  const d = initProgram();
  const f = s.store(1, 5, {}, d);
  assert.deepEqual(f.slice(0, 4), [0xf0, 0x01, 0x08, 85], 'user program 85 with the MAX\'s product byte');
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.deepEqual(o.sendParam(P(19), 100, d, { channel: 1 }), [0xb1, 21, 100], 'the MAX takes CCs without the enable');
  const sim = max.simulate();
  sim.handle(Uint8Array.from(programFrame(Uint8Array.from(d).fill(9), 3, 8)));
  assert.notDeepEqual(Array.from(sim.state.slots[3]), Array(16).fill(9), 'a ROM preset is not written');
  const steps = fullDumpSteps(max);
  assert.deepEqual([steps.length, steps[0].entry, steps[80].entry], [101, 'ROM presets', 'User programs']);
});

test('Six-Trak / MAX voices: MIDI mode, basic channel, a program per voice (the MIDI channels page)', () => {
  const v = def.objects[1];
  const Q = (k) => v.params.find((p) => p.key === k);
  const d = v.init();
  assert.deepEqual(v.sendParam(Q('mode'), 4, d, { channel: 0 }), [0xf0, 0x01, 0x7b, 0, 0xf7], 'Multi: 7B with the basic channel');
  assert.deepEqual(v.sendParam(Q('mode'), 0, d, { channel: 2 }), [0xb2, 125, 0], 'Omni: CC 125');
  assert.deepEqual(v.sendParam(Q('mode'), 3, d, { channel: 2 }), [0xb2, 127, 0], 'Poly: CC 127 (poly on: mode 3 on all three)');
  d[0] = 4;
  writeParam(d, Q('ch2'), 7);
  assert.equal(d[1], 5, 'voice 3 on channel 8: the basic channel is 6');
  assert.deepEqual(v.sendParam(Q('ch2'), 7, d, {}), [0xf0, 0x01, 0x7b, 5, 0xf7]);
  writeParam(d, Q('prog2'), 42);
  assert.deepEqual(v.sendParam(Q('prog2'), 42, d, {}), [0xc7, 42], 'a program change on voice 3\'s channel');
  assert.deepEqual(v.multi.columns.map((c) => c.role), ['patch', 'channel']);
  assert.ok(v.multi.columns.every((c) => c.params.every((l) => v.params.some((p) => p.section === 'v1' && p.label === l))));
  // in the Head Library: a performance of six parts, exact within the family, programs and channels from another
  const c = v.toCommon(d);
  assert.equal(c.kind, 'performance');
  assert.equal(c.keyMode, 'multi');
  assert.deepEqual(c.parts.map((p) => p.channel), [5, 6, 7, 8, 9, 10]);
  assert.deepEqual(Array.from(v.fromCommon(c, v.init()).data), Array.from(d));
  const r = v.fromCommon({ model: 1, kind: 'performance', keyMode: 'multi', parts: [{ channel: 2, program: 7 }, { channel: 3, program: 120 }] }, v.init());
  assert.deepEqual(Array.from(r.data.subarray(0, 4)), [4, 2, 7, 99], 'Multi mode, basic channel 3, programs clamped to 99');
});

test('MAX OS (MAX 5 ROM in the board model): stores 80-99, keeps the ROM presets, plays each voice\'s program, when present',
  { skip: !fs.existsSync('re/sequential/max/max5.bin') }, async () => {
    const { Max } = await import('../tools/sequential/sixtrak_board.mjs');
    const rom = fs.readFileSync('re/sequential/max/max5.bin');
    const b = new Max(rom);
    for (let k = 0; k < 400 && b.cr !== 0x95; k++) b.run(1_000_000);
    b.settle(); b.takeSent();
    const d = initProgram();
    writeParam(d, P(19), 77);
    b.send(programFrame(d, 93, 8)); b.settle({ quiet: 200000 });
    assert.deepEqual(Array.from(b.ramAt(0x4480 + 16 * 13, 16)), Array.from(d), 'program 93 at 0x4480 + 16 * 13');
    b.send(programFrame(d, 12, 8)); b.settle({ quiet: 200000 }); b.takeSent();
    b.send(requestFrame(12)); b.settle({ quiet: 300000 });
    assert.deepEqual(Array.from(decodeProgram(b.takeSent()).data), Array.from(rom.subarray(0x2baa + 16 * 12, 0x2baa + 16 * 13)), 'ROM preset 12 unchanged');
    b.send([0xf0, 0x01, 0x7b, 0x00, 0xf7, 0xc4, 93]); b.settle({ quiet: 200000 });
    assert.equal(b.ramAt(0x4200 + 0x20 * 4 + 12, 1)[0], 77, 'Multi mode: program 93 in voice 5 (channel 5)');
  });

test('Six-Trak sequencer memory: two sequences of tracks and two stacks, [time | track, key << 2 | track] events', async () => {
  const { parseTrak, buildTrak, trakEvents, keyOf, tickMsOf, bpmOf, MEMORY_BYTES, assignTracks } = await import('../js/devices/defs/sequential-trak-sequences.js');
  const { SIXTRAK_SEQUENCES: C } = await import('../js/devices/defs/sequential-six-trak.js');
  assert.equal(MEMORY_BYTES, 3388);
  // track 3 (bit 0 in b0's top bit, bits 1-2 in b1's low bits), key 25 (MIDI 60); a key up is key 0; 7F FC = 127
  // ticks; <time> FF ends
  assert.deepEqual(trakEvents([{ tick: 5, track: 3, note: 60, down: true }, { tick: 300, track: 3, note: 60, down: false }], 320),
    [5 | 0x80, (25 << 2) | 1, 0x7f, 0xfc, 0x7f, 0xfc, 41 | 0x80, 1, 20, 0xff]);
  const ev = [{ tick: 0, track: 0, note: 36, down: true }, { tick: 30, track: 0, note: 36, down: false }, { tick: 0, track: 5, note: 72, down: true }, { tick: 200, track: 5, note: 72, down: false }];
  const stack = [{ program: 7, volume: 15 }, { program: 0xff, volume: 15 }, { program: 8, volume: 12 }, { program: 9, volume: 9 }, { program: 0xff, volume: 15 }, { program: 0xff, volume: 3 }];
  const mem = buildTrak({ sequences: [{ events: ev, length: 240, speed: 352 }, { events: [{ tick: 10, track: 2, note: 50, down: true }] }], stacks: [[], stack] });
  // the header: sequence 1 from 0x4B00, sequence 2 where it ends; speeds; tracks with events get program 0, the rest FF
  const w = (o) => mem[o] | (mem[o + 1] << 8);
  assert.deepEqual([w(0), w(4), w(0x2a), w(0x2e)], [0x4b00, 352, w(2), 0x200]);
  assert.deepEqual(Array.from(mem.subarray(6, 12)), [0, 0xff, 0xff, 0xff, 0xff, 0]);
  assert.deepEqual(Array.from(mem.subarray(0x1e, 0x2a)), [7, 0xff, 8, 9, 0xff, 0xff, 15, 15, 12, 9, 15, 3], 'stack 2 at 0x4ADE');
  const p = parseTrak(mem);
  assert.deepEqual(p.sequences[0].events.map((e) => [e.tick, e.track, e.note, e.down]), [[0, 0, 36, true], [0, 5, 72, true], [30, 0, 36, false], [200, 5, 72, false]]);
  assert.equal(p.sequences[0].length, 240);
  assert.deepEqual(p.stacks[1], stack);
  assert.deepEqual(Array.from(buildTrak(p)), Array.from(mem), 'parse and build agree');
  assert.equal(keyOf(98), 51, 'folded into keys 1-62');
  assert.equal(tickMsOf(256).toFixed(3), '6.912', 'one tick a 6.912 ms interrupt at speed 256');
  assert.equal(Math.round(bpmOf(80)), 28);
  assert.equal(Math.round(bpmOf(1024)), 362);
  assert.equal(C.importSpeed(120), 352);
  // a MIDI file's chord on one channel spreads over the one-voice tracks
  const a = assignTracks([{ tick: 0, note: 60, on: true, channel: 0 }, { tick: 0, note: 64, on: true, channel: 0 }, { tick: 10, note: 60, on: false, channel: 0 }, { tick: 10, note: 64, on: false, channel: 0 }]);
  assert.deepEqual(a.events.map((e) => e.track), [0, 1, 0, 1]);
  assert.equal(def.pages[0].key, 'sequences');
  assert.equal(C.isReply(C.frameOf(mem)), true);
});

test('Six-Trak OS plays a sequence the editor built (voices at its ticks) when present',
  { skip: !fs.existsSync('re/sequential/six-trak/fw/sixtrak_v11.bin') }, async () => {
    const { SixTrak } = await import('../tools/sequential/sixtrak_board.mjs');
    const { buildTrak, tickMsOf } = await import('../js/devices/defs/sequential-trak-sequences.js');
    const { SIXTRAK_SEQUENCES: C } = await import('../js/devices/defs/sequential-six-trak.js');
    let press = null;
    const b = new SixTrak(fs.readFileSync('re/sequential/six-trak/fw/sixtrak_v11.bin'), { byteT: 2000, ports: { 0x0a: (x) => (press && ((x.outs.get(0x0f) ?? 0) >> 4) === press[0] ? 1 << press[1] : 0) } });
    for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
    b.settle({ quiet: 400000 });
    const ev = [{ tick: 0, track: 2, note: 60, down: true }, { tick: 40, track: 2, note: 60, down: false }, { tick: 60, track: 2, note: 67, down: true }, { tick: 90, track: 2, note: 67, down: false }];
    const mem = buildTrak({ sequences: [{ events: ev, length: 120, speed: 512 }, { events: [] }], stacks: [] });
    b.send(C.frameOf(mem)); b.settle({ quiet: 400000 });
    for (let k = 0; k < 60; k++) b.run(1_000_000);
    b.settle({ quiet: 400000 });
    assert.ok(Array.from(mem).every((x, i) => b.mem[i < 60 ? 0x4ac0 + i : 0x4b00 + i - 60] === x), 'kept after the restart');
    const seen = [];
    const write = b.write.bind(b);
    b.write = (a, v) => { if (a === 0x40c2 && b.mem[a] !== v) seen.push([b.cpu.cycles, v]); write(a, v); };
    press = [3, 0]; b.run(400000); press = null;
    const T = 4000 * tickMsOf(512);
    b.run(Math.round(110 * T));
    assert.deepEqual(seen.slice(0, 4).map(([, v]) => v), [0x80 | 25, 25, 0x80 | 32, 32], 'voice 3: key 25 down, up, key 32 down, up (then the loop)');
    const ticks = seen.map(([c]) => (c - seen[0][0]) / T);
    [0, 40, 60, 90].forEach((t, i) => assert.ok(Math.abs(ticks[i] - t) <= 2, `event ${i} at ${ticks[i].toFixed(1)} (want ${t})`));
  });

test('MAX sequencer memory: the Six-Trak format in its RAM (0x45C0 blocks, the ring split at 0x4800 -> 0x8000)', async () => {
  const { parseTrak, buildTrak, MAX_LAYOUT, memoryBytes, ringBytes } = await import('../js/devices/defs/sequential-trak-sequences.js');
  const { MAX_SEQUENCES: C, MAX_SPEEDS } = await import('../js/devices/defs/sequential-six-trak.js');
  const max = (await import('../js/devices/defs/sequential-max.js')).default;
  assert.equal(memoryBytes(MAX_LAYOUT), 2624);
  assert.equal(ringBytes(MAX_LAYOUT) / 2, 1294);
  // 300 events on track 1: past 0x47FF the events go on at 0x8000
  const ev = [];
  for (let i = 0; i < 150; i++) ev.push({ tick: i * 4, track: 0, note: 60, down: true }, { tick: i * 4 + 2, track: 0, note: 60, down: false });
  const mem = buildTrak({ sequences: [{ events: ev, length: 600, speed: 0x200 }, { events: [{ tick: 5, track: 4, note: 70, down: true }] }], stacks: [] }, MAX_LAYOUT);
  const w = (o) => mem[o] | (mem[o + 1] << 8);
  assert.equal(w(0), 0x45e4, 'sequence 1 from 0x45E4');
  assert.ok(w(2) > 0x8000 && w(2) === w(0x12), 'sequence 1 ends past the split, sequence 2 starts there');
  assert.deepEqual([mem[0x47fe - 0x45c0], mem[0x47ff - 0x45c0]], [2 | 0x00, 0], 'the last event of the first piece (0x47FE): a key up 2 ticks on');
  const p = parseTrak(mem, MAX_LAYOUT);
  assert.equal(p.sequences[0].events.length, 300);
  assert.deepEqual(p.stacks, []);
  assert.deepEqual(Array.from(buildTrak(p, MAX_LAYOUT)), Array.from(mem), 'parse and build agree');
  assert.equal(C.isReply(C.frameOf(mem)), true);
  assert.deepEqual([MAX_SPEEDS[0], MAX_SPEEDS.at(-1)], [64, 1024]);
  assert.match(C.speedText(0x200), /^29 on the MAX/);
  assert.ok(max.pages.some((pg) => pg.key === 'sequences'), 'the MAX has the Sequences page');
  // the demo the MAX 5 ROM copies in at a cold start (0x0119: 0x30AA -> 0x45C0, then 0x8000)
  const romPath = 're/sequential/max/max5.bin';
  if (fs.existsSync(romPath)) {
    const rom = fs.readFileSync(romPath);
    const demo = new Uint8Array(2624);
    demo.set(rom.subarray(0x30aa, 0x30aa + 0x3c0));
    const d = C.parse(demo);
    assert.deepEqual(d.sequences.map((s) => [s.valid, s.ended, s.events.length, s.length]), [[true, true, 385, 384], [true, true, 13, 490]]);
    assert.equal(d.sequences[0].end, d.sequences[1].start);
  }
});
