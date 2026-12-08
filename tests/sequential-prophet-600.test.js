// Sequential Circuits Prophet-600 (js/devices/defs/sequential-prophet-600.js): the 16-byte program against the
// original Z80 ROM's widths (0x1FE8) and GliGli's z80Patch_t, the SysEx messages of its receiver (0x0DCD) and sender
// (0x0E48), the factory programs, the simulator, the dump and the translator; the OS itself in the board model when
// the ROM is present.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { WIDTHS, PARAMS, PROGRAM_SIZE, programFrame, decodeProgram, requestFrame, initProgram, getField, isProgram, isSequence, dataFrame, SEQUENCE_BYTES } from '../js/devices/defs/sequential-prophet-600.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { parseSequences, buildSequences, keyOf, SEQUENCES, TICK_MS } from '../js/devices/defs/sequential-prophet-600.js';
import { notesOf, sequenceToSmf, smfToEvents } from '../js/devices/defs/sequential-sequences-view.js';
import { smfNotes } from '../js/core/midi/smf.js';

const obj = def.objects[0];
const P = (k) => obj.params.find((p) => p.key === k);
const ROM = 're/sequential/prophet-600/fw/p600.bin';
// 0x1FE8: the knob widths in the order the packer at 0x1835 reads the edit buffer 0x2028
const ROM_WIDTHS = [7, 4, 4, 7, 5, 6, 6, 7, 6, 7, 6, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 7];

test('Prophet-600 program: 22 knobs of the ROM\'s widths then 16 switches, LSB first, 128 bits in 16 bytes', () => {
  assert.deepEqual(WIDTHS.slice(0, 22), ROM_WIDTHS);
  if (fs.existsSync(ROM)) assert.deepEqual(Array.from(fs.readFileSync(ROM).subarray(0x1fe8, 0x1fe8 + 22)), ROM_WIDTHS, 'the table in the ROM');
  assert.equal(WIDTHS.reduce((a, b) => a + b), 128);
  assert.equal(PROGRAM_SIZE, 16);
  assert.equal(PARAMS.length, 38);
  const d = new Uint8Array(16);
  writeParam(d, P('pwA'), 1);
  assert.equal(d[0], 0x01, 'Osc A pulse width: byte 0 bits 0-6');
  d.fill(0); writeParam(d, P('pmodFilEnv'), 15);
  assert.deepEqual([d[0], d[1]], [0x80, 0x07], 'the next field starts at bit 7');
  d.fill(0); writeParam(d, P('pulseA'), 1);
  assert.equal(d[14], 0x01, 'the switches: byte 14 (0x2085) bit 0 first');
  d.fill(0); writeParam(d, P('unison'), 1);
  assert.equal(d[15], 0x80, 'unison: byte 15 (0x2086) bit 7');
  d.fill(0); writeParam(d, P('lfoShape'), 1);
  assert.equal(d[14], 0x10, 'LFO shape: 0x2085 bit 4 (the LFO code at 0x0988: set is the triangle)');
  assert.deepEqual(P('lfoShape').options, [[0, 'Square'], [1, 'Triangle']]);
  assert.equal(P('freqA').max, 63, 'the panel stores up to 63 (the OS plays up to 48)');
});

test('Prophet-600 messages: request F0 01 00 pp F7; program F0 01 02 pp + 32 nibbles low first + F7; the sequencer memory', () => {
  assert.deepEqual(requestFrame(42), [0xf0, 0x01, 0x00, 42, 0xf7]);
  const d = initProgram();
  d[0] = 0xa5;
  const f = programFrame(d, 42);
  assert.equal(f.length, 37);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x01, 0x02, 42, 0x05, 0x0a]);
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.equal(SEQUENCE_BYTES, 1548);
  assert.ok(isSequence(dataFrame(0x7f, new Uint8Array(SEQUENCE_BYTES))));
  assert.match(def.describe(f), /program 42/);
  assert.match(def.describe(requestFrame(0x7f)), /sequencer memory/);
});

test('Prophet-600 factory programs (the SCI set): 100 programs that decode within the widths', { skip: !fs.existsSync('re/sequential/prophet-600/fw/Prophet600OriginalFactoryPatches.syx') }, () => {
  const b = fs.readFileSync('re/sequential/prophet-600/fw/Prophet600OriginalFactoryPatches.syx');
  const msgs = [];
  let s = -1;
  for (let i = 0; i < b.length; i++) { if (b[i] === 0xf0) s = i; if (b[i] === 0xf7 && s >= 0) { msgs.push([...b.subarray(s, i + 1)]); s = -1; } }
  assert.equal(msgs.length, 100);
  assert.ok(msgs.every(isProgram));
  assert.deepEqual(msgs.map((m) => m[3]), Array.from({ length: 100 }, (_, i) => i));
  for (const m of msgs) { const d = decodeProgram(m).data; assert.deepEqual(Array.from(programFrame(d, m[3])), m); }
});

test('Prophet-600: no live edits; Send writes program 99 and selects it; slots, the dump, the simulator', () => {
  assert.equal(obj.notLive, true);
  const out = obj.sendAll.build(initProgram(), { channel: 2 });
  assert.deepEqual([out[0].slice(0, 4), out[1]], [[0xf0, 0x01, 0x02, 99], [0xc2, 99]]);
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 101);
  const sim = def.simulate();
  const d = initProgram();
  writeParam(d, P('cutoff'), 77);
  sim.handle(Uint8Array.from(programFrame(d, 33)));
  const r = sim.handle(Uint8Array.from(steps[33].bytes()));
  assert.ok(steps[33].accept(r[0]));
  assert.equal(readParam(decodeProgram(r[0]).data, P('cutoff')), 77);
  assert.ok(steps[100].accept(sim.handle(Uint8Array.from(steps[100].bytes()))[0]));
  assert.equal(obj.slots.store(0, 12, {}, d).length, 37);
  assert.deepEqual(obj.slots.recall(0, 12, { channel: 1 }), [0xc1, 12]);
});

test('Prophet-600 translator: exact within the family; oscillators, mixer, filter, envelopes from another synth', () => {
  const d = initProgram();
  writeParam(d, P('mixer'), 40); writeParam(d, P('fineB'), 9); writeParam(d, P('syncA'), 1);
  assert.deepEqual(Array.from(obj.fromCommon(obj.toCommon(d), initProgram()).data), Array.from(d));
  const r = obj.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', pulseWidth: 0.5, level: 1 }, { wave: 'saw', level: 1 }, { wave: 'noise', level: 0.5 }],
    filter: { cutoff: 0.5, keyTrack: 0.5, env: { attack: 1 } }, voice: { mode: 'unison' } }, initProgram());
  const g = (k) => readParam(r.data, P(k));
  assert.deepEqual([g('pulseA'), g('sawA'), g('sawB'), g('pulseB')], [1, 0, 1, 0]);
  assert.equal(g('mixer'), 32, 'equal levels: the middle of the mixer');
  assert.deepEqual([g('trackHalf'), g('trackFull')], [1, 0]);
  assert.equal(g('filAtk'), 15);
  assert.equal(g('unison'), 1);
  assert.ok(r.report.dropped.some((x) => /noise/.test(x)));
});

test('Prophet-600 OS (original ROM in the Z80 board model): stores, answers and plays the editor\'s programs, when present',
  { skip: !fs.existsSync(ROM) }, async () => {
    const { Prophet600 } = await import('../tools/sequential/sixtrak_board.mjs');
    const b = new Prophet600(fs.readFileSync(ROM));
    for (let k = 0; k < 400 && b.timerAt === Infinity; k++) b.run(1_000_000);
    b.settle(); b.takeSent();
    const d = initProgram();
    writeParam(d, P('cutoff'), 99); writeParam(d, P('ampAtk'), 11); writeParam(d, P('unison'), 1); writeParam(d, P('freqB'), 60);
    b.send(programFrame(d, 61)); b.settle({ quiet: 200000 });
    assert.deepEqual(Array.from(b.ramAt(0x31c0 + 16 * 61, 16)), Array.from(d));
    b.send(requestFrame(61)); b.settle({ quiet: 300000 });
    assert.deepEqual(b.takeSent(), programFrame(d, 61));
    b.send([0xc0, 61]); b.settle({ quiet: 200000 });
    assert.deepEqual(Array.from(b.ramAt(0x2028, 22), (x) => x & 0x7f), WIDTHS.slice(0, 22).map((_, f) => getField(d, f)), 'the knobs in the edit buffer');
    assert.deepEqual(Array.from(b.ramAt(0x2085, 2)), [d[14], d[15]], 'the switches');
  });

test('Prophet-600 sequencer memory: two sequences of [time, key] events in the ring, starts / ends / speeds in front', () => {
  const ev = [{ tick: 0, note: 60, down: true }, { tick: 100, note: 60, down: false }, { tick: 100, note: 64, down: true }, { tick: 700, note: 64, down: false }];
  const mem = buildSequences([{ events: ev, length: 800 }, { events: [{ tick: 9, note: 36, down: true }, { tick: 30, note: 36, down: false }], speed: 0x180 }]);
  assert.equal(mem.length, 1548);
  // header: starts 0x2200 / 0x220E, ends after each end event, speeds
  assert.deepEqual(Array.from(mem.subarray(0, 12)), [0x00, 0x22, 0x0e, 0x22, 0x0e, 0x22, 0x14, 0x22, 0x00, 0x01, 0x80, 0x01]);
  // events from 0x2200: key down 60 - 35 = 25 | 0x80 at time 0; 600 ticks as 255 (0x41) 255 (0x41) 90; the end 0x42
  assert.deepEqual(Array.from(mem.subarray(12, 26)), [0, 0x99, 100, 25, 0, 0x80 | 29, 255, 0x41, 255, 0x41, 90, 29, 100, 0x42]);
  const [a, b] = parseSequences(mem);
  assert.deepEqual(a.events.map((e) => [e.tick, e.note, e.down]), ev.map((e) => [e.tick, e.note, e.down]));
  assert.equal(a.length, 800);
  assert.equal(a.fillers, 2);
  assert.deepEqual(b.events.map((e) => [e.tick, e.note]), [[0, 36], [21, 36]], 'the first event plays at once: leading silence is dropped');
  assert.equal(b.speed, 0x180);
  assert.deepEqual([keyOf(35), keyOf(98), keyOf(99), keyOf(20)], [0, 63, 52, 9], 'MIDI notes fold into the 64 keys by octaves');
  assert.throws(() => buildSequences([{ events: Array.from({ length: 800 }, (_, i) => ({ tick: i, note: 60, down: !(i & 1) })) }, { events: [] }]), /768/);
});

test('Prophet-600 Sequences page helpers: notes, MIDI file export and import at 5 ms a tick', () => {
  const seq = parseSequences(buildSequences([{ events: [{ tick: 0, note: 60, down: true }, { tick: 200, note: 60, down: false }, { tick: 300, note: 67, down: true }], length: 400 }, { events: [] }]))[0];
  assert.deepEqual(notesOf(seq.events, seq.length), [{ start: 0, end: 200, note: 60 }, { start: 300, end: 400, note: 67 }], 'a key still down lasts to the end');
  const smf = sequenceToSmf(seq, SEQUENCES);
  const notes = smfNotes(smf);
  assert.deepEqual(notes.map((n) => [n.time, n.note, n.on]), [[0, 60, true], [1, 60, false], [1.5, 67, true]], 'ticks of 5 ms');
  const back = smfToEvents(smf, SEQUENCES);
  assert.deepEqual(back.events.map((e) => [e.tick, e.note, e.down]), seq.events.map((e) => [e.tick, e.note, e.down]));
  assert.equal(TICK_MS, 5);
  assert.equal(def.pages[0].key, 'sequences');
});

test('Prophet-600 OS plays a sequence built by the editor (MIDI out at the editor\'s times), when present', { skip: !fs.existsSync(ROM) }, async () => {
  const { Prophet600 } = await import('../tools/sequential/sixtrak_board.mjs');
  let press = 0;
  const b = new Prophet600(fs.readFileSync(ROM), { ports: { 0x0a: (x) => ((x.outs.get(8) & 15) === 2 ? press : 0) }, byteT: 2000 });
  const log = [];
  const w = b.write.bind(b);
  b.write = (a, v) => { if (a === 0x6001) log.push([b.cpu.cycles, v]); w(a, v); };
  for (let k = 0; k < 400 && b.timerAt === Infinity; k++) b.run(1_000_000);
  b.settle();
  const ev = [{ tick: 0, note: 60, down: true }, { tick: 60, note: 60, down: false }, { tick: 100, note: 72, down: true }, { tick: 150, note: 72, down: false }];
  b.send(dataFrame(0x7f, buildSequences([{ events: ev, length: 200 }, { events: [] }]))); b.settle({ quiet: 400000 });
  log.length = 0;
  const t0 = b.cpu.cycles;
  press = 1; b.run(200000); press = 0;
  b.run(180 * 20000);
  const heard = [];
  for (let i = 0; i + 2 < log.length; i++) if ((log[i][1] & 0xe0) === 0x80) { heard.push([Math.round((log[i][0] - t0) / 20000), log[i + 1][1], (log[i][1] & 0xf0) === 0x90]); i += 2; }
  assert.deepEqual(heard.map((x) => [x[1], x[2]]), ev.map((e) => [e.note, e.down]));
  heard.forEach((x, i) => assert.ok(Math.abs(x[0] - heard[0][0] - ev[i].tick) <= 3, `event ${i} at tick ${x[0] - heard[0][0]} (want ${ev[i].tick})`));
});
