// Sequential Trigon-6 (js/devices/defs/dsi-trigon6.js, data dsi-trigon6-data.js generated from its Main OS 1.1.2, the
// alternative tunings through oberheim-ob6-tuning.js): every parameter owned once with its NRPN, the program / edit
// buffer / globals / tuning messages, the pitches' two bytes, what the OS does with what it receives (held to the OS in
// unicorn by tools/sequential/check_trigon6.mjs), the sequence steps, the name, the translators and demo unit; and,
// when the OS is in re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as T6 from '../js/devices/defs/dsi-trigon6.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { PROGRAM, KEPT, GLOBALS } from '../js/devices/defs/dsi-trigon6-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';
import { packMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);

test('Trigon-6 program: 905 parameters each with a place (named, kept with a name, the name, the sequence), one NRPN per byte', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  for (const [b, keys] of owners) if (keys.length > 1) assert.ok(keys.every((x) => /^s\d+(tie|n1|v1)$|^seqLength$/.test(x)) && b >= 137, `byte ${b}: ${keys}`);
  const byNrpn = new Map();
  for (const p of prog.params) if (p.nrpn != null) { assert.ok(!byNrpn.has(p.nrpn) || byNrpn.get(p.nrpn) === p.offset, `NRPN ${p.nrpn}`); byNrpn.set(p.nrpn, p.offset); }
  // the pitches' high bytes (38, 39) and Osc 3's reverse saw (107) belong to the pitch and saw controls
  const covered = new Set([...owners.keys(), ...KEPT.map((r) => r[0]), 38, 39, 107]);
  for (let b = 116; b < 136; b++) covered.add(b);
  for (let b = 0; b < T6.PARAM_COUNT; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  assert.equal(PROGRAM.length + KEPT.length + 3 + 20 + 768, T6.PARAM_COUNT);
  for (const r of KEPT) assert.ok(r[4] && r[5], `kept ${r[0]} has a name and a note`);
  assert.deepEqual(k('p0').options.map((o) => o[1]), ['-2', '-1', '0', '+1', '+2']);
  assert.deepEqual(k('p2').options[0][1], 'Lo', 'Osc 3 down to LFO rates');
  assert.equal(k('p50').options[13][1], 'Spring Reverb (SPR)');
  assert.equal(k('p49').options.length, 10, 'effect A: no reverbs');
  assert.equal(k('p96').options[6][1], 'CHD');
  assert.deepEqual(k('p24').options.map((o) => o[1]), ['Fixed Rate (FR)', 'Fixed Time (FT)', 'Fixed Rate A (FRA)', 'Fixed Time A (FTA)']);
  assert.deepEqual(k('p31').options.map((o) => o[1]), ['Off', 'Half', 'Full']);
  assert.deepEqual(k('p33').options.map((o) => o[1]), ['2-Pole', '4-Pole']);
  assert.equal(k('p67').options[0][1], 'Triangle');
  assert.deepEqual([k('p22').label, k('p22').nrpn], ['Noise', 22]);
  assert.deepEqual([k('p28').label, k('p28').max], ['Fdbk <> Drive', 254]);
  assert.deepEqual([k('p104').label, k('p104').nrpn, k('p104').control], ['Hold', 104, 'switch']);
  assert.deepEqual([k('p106').label, k('p106').nrpn, k('p106').control], ['Record', 106, 'switch']);
  assert.ok(k('p105').readOnly, 'stored, not acted on by the OS');
  assert.ok(k('p114').readOnly, 'the format: 1 after every load');
  assert.equal(k('p98').min, 30, 'BPM from 30');
  assert.deepEqual(k('p103').options.slice(1, 5).map((o) => o[1]), ['Qtr', '8th D', '8th', '8th S'], 'the OS\'s step lengths: 24, 18, 12 ticks');
  assert.equal(k('s1n1').nrpn, 137); assert.equal(k('s1tie').nrpn, 137); assert.equal(k('s1v1').nrpn, 201);
  assert.equal(k('s64v6').offset, 137 + 5 * 128 + 64 + 63);
  assert.equal(k('s64v6').nrpn, 904);
  const kept = new Map(KEPT.map((r) => [r[0], r]));
  for (const b of [37, 52, 65, 99, 115, 136]) assert.ok(kept.has(b), `${b} kept`);
  assert.equal(kept.get(65)[4], 'LFO Sync Restart');
  assert.equal(kept.get(65)[1], 65, 'NRPN 65 restarts the LFO');
});

test('Trigon-6 pitches: 0-1400 cents in two bytes (3 + 38, 4 + 39), one NRPN with the whole value', () => {
  const d = T6.initProgram();
  assert.deepEqual([d[3], d[38], T6.pitchOf(d, 3)], [188, 2, 700]);
  const p = k('p3');
  assert.deepEqual([p.min, p.max, p.format(700), p.format(1400), p.format(0)], [0, 1400, '0', '+700 cents', '-700 cents']);
  assert.equal(p.parse('-50'), 650);
  p.set(d, 1307);
  assert.deepEqual([d[3], d[38]], [1307 & 255, 5]);
  assert.deepEqual(p.send(1307, { channel: 1 }), [[0xb1, 0x63, 0], [0xb1, 0x62, 3], [0xb1, 0x06, 10], [0xb1, 0x26, 27]]);
  // a received pitch past 1400 becomes 700 (0x9D0D0440), the high byte with it
  const over = Object.assign(T6.initProgram(), { 4: 0xff, 39: 7 });
  T6.clampProgram(over);
  assert.deepEqual([over[4], over[39]], [188, 2]);
});

test('Trigon-6 Osc 3 saw: one control for the button\'s off / sawtooth / reverse sawtooth (7 and 107)', () => {
  const d = T6.initProgram();
  const saw = k('p7');
  assert.deepEqual(saw.options.map((o) => o[1]), ['Off', 'Sawtooth', 'Reverse Sawtooth']);
  saw.set(d, 2);
  assert.deepEqual([d[7], d[107], saw.get(d)], [1, 1, 2]);
  saw.set(d, 0);
  assert.deepEqual([d[7], d[107]], [0, 0]);
  assert.deepEqual(saw.send(1, { channel: 0 }).map((m) => m[2]), [0, 7, 0, 1, 0, 107, 0, 0]);
});

test('Trigon-6 messages: program 1178 bytes, edit buffer 1176, globals 24 bytes or 48 nibbles; ID 39', () => {
  const d = T6.initProgram();
  assert.equal(T6.nameOf(d), 'Basic Program');
  const f = T6.programFrame(d, 4, 99);
  assert.equal(f.length, 1178);
  assert.deepEqual(f.slice(0, 4), [0xf0, 0x01, 0x39, 0x02]);
  assert.ok(T6.isProgram(f));
  const back = T6.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog, back.data[114]], [4, 99, 1]);
  assert.equal(T6.editFrame(d).length, 1176);
  const g = Array.from({ length: 24 }, (_, i) => i % 3);
  const bytes = [0xf0, 1, 0x39, 0x0f, ...g, 0xf7], nibbles = [0xf0, 1, 0x39, 0x0f, ...g.flatMap((x) => [x & 15, x >> 4]), 0xf7];
  assert.ok(T6.isGlobals(bytes) && T6.isGlobals(nibbles));
  assert.deepEqual(Array.from(T6.decodeGlobals(bytes)), g);
  assert.deepEqual(Array.from(T6.decodeGlobals(nibbles)), g);
  assert.match(def.describe(f), /Trigon-6 program 499 Basic Program/);
  assert.ok(!T6.isProgram([0xf0, 1, 0x2e, 0x02, ...f.slice(4)]), 'an OB-6 program is not a Trigon-6 one');
  assert.ok(def.isRequest(T6.requestProgram(0, 0)) && def.isRequest(T6.requestEdit()) && def.isRequest(T6.requestGlobals()));
});

test('Trigon-6 receive: values over the maximum become defaults, BPM under 30 becomes 120; a program loads with 114 = 1', () => {
  const d = T6.initProgram();
  d[45] = 200; d[98] = 10; d[0] = 9; d[114] = 0; d[900] = 77; d[1000] = 9;
  T6.clampProgram(d);
  assert.deepEqual([d[45], d[98], d[0], d[114], d[900], d[1000]], [T6._test.RANGE.get(45).def, 120, 2, 0, 77, 9], 'bytes 905-1023 are not parameters: kept');
  const edit = T6.decodeProgram([0xf0, 1, 0x39, 0x03, ...packMS(d), 0xf7]).data;
  assert.equal(edit[114], 0, 'an edit buffer dump is only clamped (0x9D0DECC8)');
  const program = T6.decodeProgram(T6.programFrame(d, 1, 2)).data;
  assert.equal(program[114], 1, 'a program dump is stored and loaded: 114 = 1 (0x9D0CB480)');
  assert.equal(T6.loadProgram(Object.assign(T6.initProgram(), { 114: 0 }))[114], 1);
});

test('Trigon-6 sequence: the Prophet-6\'s sequencer nine parameters on (bit 7: lane 1\'s tie and steps in use; rests, chords, unison)', () => {
  const d = T6.initProgram();
  assert.equal(T6.sequenceLength(d), 7, 'the OS\'s default sequence');
  assert.deepEqual(T6.playback(d, { cycles: 1 }), [['on', 60, 127], ['off'], ['on', 64, 127], ['off'], ['on', 60, 127], ['off'], ['on', 67, 127], ['off']]);
  k('s5v1').set(d, 0);
  assert.equal(d[T6.velocityAt(0, 4)], 128, 'a rest keeps the step in use');
  k('s1n2').set(d, 64); k('s1v2').set(d, 90);
  assert.deepEqual(T6.readSequence(d).steps[0].notes, [[60, 127], [64, 90]]);
  d[95] = 1; assert.deepEqual(T6.readSequence(d).steps[0].notes, [[60, 127]], 'Unison: lane 1 only'); d[95] = 0;
  const len = prog.params.find((p) => p.key === 'seqLength');
  len.set(d, 10);
  assert.equal(T6.sequenceLength(d), 10);
  assert.equal(len.send(10, { channel: 0 }, d).length, 64 * 4);
  assert.match(len.help, /Trigon-6/);
  assert.deepEqual(T6.seqPlay(true, { channel: 2 }), [[0xb2, 0x63, 8], [0xb2, 0x62, 64], [0xb2, 0x06, 0], [0xb2, 0x26, 1]], 'Seq Play/Stop: NRPN 1088');
});

test('Trigon-6 dynamic controls: synced LFO rate, effect parameter names, ring mod tracking', () => {
  const d = T6.initProgram();
  const lfo = k('p64');
  assert.deepEqual(lfo.dynamic(d), {});
  d[66] = 1;
  assert.equal(lfo.dynamic(d).format(154), '8 (154)');
  d[49] = 7;
  assert.equal(k('p57').dynamic(d).label, 'Parameter 2 (Pitch Tracking)');
  assert.equal(k('p57').dynamic(d).format(3), 'On');
  d[50] = 13;
  assert.equal(k('p56').dynamic(d).label, 'Parameter 1 (Decay)');
});

test('Trigon-6 globals: 24 with the OS\'s texts (MPE among them); NRPNs from its table, sent LSB first', () => {
  assert.equal(glob.params.length, 24);
  assert.equal(glob.params[2].options[17][1], 'MPE');
  assert.equal(glob.params[2].options[0][1], 'All');
  assert.equal(glob.params[9].options[3][1], 'Poly Chain (PLY)');
  assert.equal(glob.params[14].options[0][1], 'Normal (NOR)');
  assert.equal(glob.params[19].label, 'Arp Beat Sync');
  assert.equal(glob.params[19].nrpn, 1036);
  assert.equal(glob.params[0].nrpn, 1025, 'Transpose: NRPN 1025 (Master Tune is 1024)');
  assert.deepEqual(glob.params[20].options.slice(0, 2).map((o) => o[1]), ['1', '2'], 'MPE bend ranges 1-96');
  assert.equal(glob.params[22].options[5][1], 'Pulse Width All (PUA)');
  assert.ok(glob.params[18].readOnly, 'set by a poly-chaining Trigon-6, not by the editor');
  assert.equal(glob.sendParam(glob.params[18], 1, new Uint8Array(24), {}), null);
  assert.deepEqual(glob.sendParam(glob.params[2], 5, new Uint8Array(24), { channel: 3 }), [[0xb3, 0x63, 8], [0xb3, 0x62, 2], [0xb3, 0x26, 5], [0xb3, 0x06, 0]], 'MIDI Channel: CC 38 before CC 6');
  assert.deepEqual(GLOBALS.map((r) => r[0]), Array.from({ length: 24 }, (_, i) => i));
});

test('Trigon-6 alternative tunings: MTS bulk dumps into slots 1-16 (the OB-6\'s receiver), own family in the Head Library', () => {
  const t = T.tuningInit();
  const f = T.tuningFrame(t);
  assert.ok(def.recognise(f) && def.isOwn(f));
  assert.match(tune.params[0].help, /Trigon-6/);
  const just = T.tuningFromTemperament([0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73], t, 'Just');
  const c = tune.toCommon(just);
  assert.equal(c.kind, 'tuning');
  assert.equal(c.extra.family, 'sequential-trigon6-tuning');
  assert.deepEqual(Array.from(tune.fromCommon(c, Object.assign(T.tuningInit(), { 0: 9 })).data.slice(1)), Array.from(just.slice(1)), 'same family: exact');
  assert.equal(tune.fromCommon(c, Object.assign(T.tuningInit(), { 0: 9 })).data[0], 9, 'the slot stays the target\'s');
  const fromCents = tune.fromCommon({ kind: 'tuning', cents: c.cents }, T.tuningInit()).data;
  for (let n = 0; n < 128; n++) assert.ok(Math.abs(T.keyPitch(fromCents, n) - T.keyPitch(just, n)) <= 1, `key ${n} from cents`);
  assert.equal(def.describe(f), 'Trigon-6 alternative tuning 1 Equal Tempered');
  const items = def.libraryItems([f, T6.programFrame(T6.initProgram(), 0, 1)]);
  assert.deepEqual(items.map((i) => i.object), ['tuning', 'program']);
});

test('Trigon-6 translator and demo unit', () => {
  const d = T6.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(T6.PROGRAM_SIZE)).data, d);
  assert.deepEqual(c.osc.map((o) => o.on !== false && o.wave), ['saw', false, false], 'the Basic Program: Osc 1 sawtooth');
  assert.deepEqual([c.filter.slope, c.filter.type], [24, 'lpf']);
  const sem = prog.fromCommon({ ...c, extra: undefined }, new Uint8Array(T6.PROGRAM_SIZE)).data;
  for (const b of [5, 17, 29, 30, 36, 40, 41, 47]) assert.equal(sem[b], d[b], `semantic byte ${b}`);
  const r = prog.fromCommon({ kind: 'patch', osc: [{ wave: 'square' }, { wave: 'saw', coarse: 7, fine: 10 }, { wave: 'saw-down', coarse: -12 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5 } }, d);
  assert.deepEqual([r.data[11], r.data[14], r.data[6], r.data[1], T6.pitchOf(r.data, 3), r.data[7], r.data[107], r.data[2]], [1, 127, 1, 3, 210, 1, 1, 2], 'square; a fifth and 10 cents up: an octave up, 490 cents down; reverse saw an octave down');
  assert.equal(r.data[33], 0, '12 dB: 2-pole');
  assert.ok(r.report.approximated.some((x) => /low-pass/.test(x)));
  const sim = def.simulate();
  const e = T6.initProgram(); T6.setName(e, 'Brass 1');
  sim.handle(T6.programFrame(e, 2, 5));
  const back = sim.handle(T6.requestProgram(2, 5))[0];
  assert.equal(T6.nameOf(T6.decodeProgram(back).data), 'Brass 1');
  sim.handle(T.tuningFrame(Object.assign(T.tuningInit(), { 0: 4 })));
  assert.equal(sim.state.globals[14], 4, 'a tuning selects its slot');
  assert.ok(def.identity(T6._test.identityReply(0)));
  assert.equal(def.describeIdentity(T6._test.identityReply(0)), 'Trigon-6 (main OS 1.1.2)');
  assert.equal(prog.slots.count, 100);
  assert.ok(prog.slots.writable(4) && !prog.slots.writable(5));
  assert.equal(def.fullDump.length, 1001);
});

const OS = 're/sequential/trigon6/fw/Trigon6_OS_Main_1.1.2/Trigon6_Main_1.1.2.syx';
test('Trigon-6 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Trigon-6 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const R = 0x9d0d324c - 0x9d000000, N = 0x9d0df294 - 0x9d000000, GR = 0x9d0d31c0 - 0x9d000000, GN = 0x9d0df23c - 0x9d000000;
  const range = (p) => [u.readUInt16LE(R + 4 * p), u.readUInt16LE(R + 4 * p + 2)];
  for (const [p, n, , , def0, max] of PROGRAM) {
    assert.deepEqual([max, def0], range(p), `parameter ${p}`);
    if (n != null) assert.equal(u.readUInt16LE(N + 2 * n), p, `NRPN ${n}`);
  }
  for (const [p, , max, def0] of KEPT) assert.deepEqual([max, def0], range(p), `kept ${p}`);
  for (const [g, n, , , def0, max] of GLOBALS) {
    assert.deepEqual([max, def0], [u.readUInt16LE(GR + 4 * g), u.readUInt16LE(GR + 4 * g + 2)], `global ${g}`);
    if (n != null) assert.equal(u.readUInt16LE(GN + 2 * (n - 1024)), g, `global NRPN ${n}`);
  }
  // the editor's Basic Program is the OS's (0x9D0D0050), the pitches in two bytes
  const d = T6.initProgram();
  for (let p = 0; p < T6.PARAM_COUNT; p++) if (p !== 3 && p !== 4 && p !== 38 && p !== 39) assert.equal(d[p], range(p)[1], `default ${p}`);
  assert.equal(T6.pitchOf(d, 3), range(3)[1]);
});
