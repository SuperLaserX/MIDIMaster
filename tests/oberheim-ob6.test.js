// Oberheim OB-6 (js/devices/defs/oberheim-ob6.js, data oberheim-ob6-data.js generated from its Main OS 1.8.0, the
// alternative tunings in oberheim-ob6-tuning.js): every parameter owned once with its NRPN, the program / edit buffer /
// globals / tuning messages, what the OS does with what it receives (held to the OS in unicorn by
// tools/sequential/check_ob6.mjs), the sequence steps, the name, the translators and demo unit; and, when the OS is in
// re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as O from '../js/devices/defs/oberheim-ob6.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { PROGRAM, KEPT, GLOBALS } from '../js/devices/defs/oberheim-ob6-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';
import { packMS } from '../js/devices/defs/dsi-common.js';
import { STEP_PARAMS as P6_STEPS } from '../js/devices/defs/dsi-prophet6.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);

test('OB-6 program: 896 parameters each with a place (named, kept with a name, the name, the sequence), one NRPN per byte', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  for (const [b, keys] of owners) if (keys.length > 1) assert.ok(keys.every((x) => /^s\d+(tie|n1|v1)$|^seqLength$/.test(x)) && b >= 128, `byte ${b}: ${keys}`);
  const byNrpn = new Map();
  for (const p of prog.params) if (p.nrpn != null) { assert.ok(!byNrpn.has(p.nrpn) || byNrpn.get(p.nrpn) === p.offset, `NRPN ${p.nrpn}`); byNrpn.set(p.nrpn, p.offset); }
  const covered = new Set([...owners.keys(), ...KEPT.map((r) => r[0])]);
  for (let b = 107; b < 127; b++) covered.add(b);
  for (let b = 0; b < O.PARAM_COUNT; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  assert.equal(PROGRAM.length + KEPT.length + 20 + 768, O.PARAM_COUNT);
  for (const r of KEPT) assert.ok(r[4] && r[5], `kept ${r[0]} has a name and a note`);
  assert.equal(k('p0').options[24][1], 'C 2');
  assert.equal(k('p0').options.length, 61);
  assert.equal(k('p45').options[13][1], 'Spring Reverb (SPR)');
  assert.equal(k('p44').options.length, 10, 'effect A: no reverbs');
  assert.equal(k('p85').options[6][1], 'CHD');
  assert.deepEqual([k('p23').label, k('p23').max, k('p23').nrpn], ['Mode', 255, 49], 'the filter mode knob');
  assert.deepEqual([k('p26').label, k('p26').control, k('p26').nrpn], ['BP', 'switch', 50]);
  assert.deepEqual(k('p21').options.map((o) => o[1]), ['Off', 'Half', 'Full']);
  assert.deepEqual(k('p66').options.map((o) => o[1]), ['Off', 'PW 1', 'PW 2', 'PW 1 + 2']);
  assert.equal(k('p62').options[0][1], 'Sine');
  assert.deepEqual([k('p88').group, k('p88').label, k('p88').nrpn], ['X-Mod', 'Norm - BP', 150]);
  assert.deepEqual([k('p94').label, k('p94').nrpn], ['Hold', 165]);
  assert.deepEqual([k('p95').label, k('p95').nrpn, k('p95').control], ['Record', 172, 'switch']);
  assert.ok(k('p93').readOnly, 'stored, not acted on by the OS');
  assert.equal(k('p87').min, 30, 'BPM from 30');
  assert.equal(k('p87').nrpn, 167, 'the manual\'s BPM NRPN (the OS takes 164 too)');
  assert.deepEqual(k('p92').options.slice(1, 5).map((o) => o[1]), ['Qtr', '8th D', '8th', '8th S'], 'the OS\'s step lengths: 24, 18, 12 ticks');
  assert.equal(k('s1n1').nrpn, 256); assert.equal(k('s1tie').nrpn, 256);
  assert.equal(k('s64v6').offset, 128 + 5 * 128 + 64 + 63);
  const kept = new Map(KEPT.map((r) => [r[0], r]));
  for (const b of [24, 25, 30, 32, 33, 34, 47, 60, 96, 103, 104, 106, 127]) assert.ok(kept.has(b), `${b} kept`);
  assert.equal(kept.get(60)[4], 'LFO Sync Restart');
});

test('OB-6 messages: program 1178 bytes, edit buffer 1176, globals 25 bytes or 50 nibbles; 105 always 0', () => {
  const d = O.initProgram();
  assert.equal(O.nameOf(d), 'Basic Program');
  d[105] = 3;
  const f = O.programFrame(d, 4, 99);
  assert.equal(f.length, 1178);
  assert.deepEqual(f.slice(0, 4), [0xf0, 0x01, 0x2e, 0x02]);
  assert.ok(O.isProgram(f));
  const back = O.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog, back.data[105]], [4, 99, 0]);
  assert.equal(O.editFrame(d).length, 1176);
  const g = Array.from({ length: 25 }, (_, i) => i % 3);
  const bytes = [0xf0, 1, 0x2e, 0x0f, ...g, 0xf7], nibbles = [0xf0, 1, 0x2e, 0x0f, ...g.flatMap((x) => [x & 15, x >> 4]), 0xf7];
  assert.ok(O.isGlobals(bytes) && O.isGlobals(nibbles));
  assert.deepEqual(Array.from(O.decodeGlobals(bytes)), g);
  assert.deepEqual(Array.from(O.decodeGlobals(nibbles)), g);
  assert.match(def.describe(f), /OB-6 program 499 Basic Program/);
  assert.ok(!O.isProgram([0xf0, 1, 0x2d, 0x02, ...f.slice(4)]), 'a Prophet-6 program is not an OB-6 one');
  assert.ok(def.isRequest(O.requestProgram(0, 0)) && def.isRequest(O.requestEdit()) && def.isRequest(O.requestGlobals()));
});

test('OB-6 receive: values over the maximum become defaults, BPM under 30 becomes 120; a program loads with Hold off, an edit buffer keeps it', () => {
  const d = O.initProgram();
  d[45] = 200; d[87] = 10; d[23] = 255; d[94] = 1; d[900] = 77;
  O.clampProgram(d);
  assert.deepEqual([d[45], d[87], d[23], d[900]], [O._test.RANGE.get(45).def, 120, 255, 77], 'bytes 896-1023 are not parameters: kept');
  const edit = O.decodeProgram([0xf0, 1, 0x2e, 0x03, ...packMS(d), 0xf7]).data;
  assert.equal(edit[94], 1, 'an edit buffer dump is only clamped (0x9D0BB3EC)');
  const program = O.decodeProgram(O.programFrame(d, 1, 2)).data;
  assert.deepEqual([program[94], program[105]], [0, 0], 'a program dump is stored and loaded: Hold off (0x9D0A9EA8)');
  assert.deepEqual(O.loadProgram(Object.assign(O.initProgram(), { 94: 1, 105: 7 })).slice(94, 106).filter((_, i) => i === 0 || i === 11), Uint8Array.from([0, 0]));
});

test('OB-6 sequence: the Prophet-6\'s sequencer (bit 7: lane 1\'s tie and steps in use; rests, chords, unison)', () => {
  const d = O.initProgram();
  assert.equal(O.sequenceLength(d), 7, 'the OS\'s default sequence');
  assert.deepEqual(O.playback(d, { cycles: 1 }), [['on', 60, 127], ['off'], ['on', 64, 127], ['off'], ['on', 60, 127], ['off'], ['on', 67, 127], ['off']]);
  k('s5v1').set(d, 0);
  assert.equal(d[O.velocityAt(0, 4)], 128, 'a rest keeps the step in use');
  k('s1n2').set(d, 64); k('s1v2').set(d, 90);
  assert.deepEqual(O.readSequence(d).steps[0].notes, [[60, 127], [64, 90]]);
  d[84] = 1; assert.deepEqual(O.readSequence(d).steps[0].notes, [[60, 127]], 'Unison: lane 1 only'); d[84] = 0;
  const len = prog.params.find((p) => p.key === 'seqLength');
  len.set(d, 10);
  assert.equal(O.sequenceLength(d), 10);
  assert.equal(len.send(10, { channel: 0 }, d).length, 64 * 4);
  assert.match(len.help, /OB-6/);
  assert.notEqual(k('s1n1'), P6_STEPS[1], 'the step parameters are the OB-6\'s own copies');
  assert.deepEqual(O.seqPlay(true, { channel: 2 }), [[0xb2, 0x63, 8], [0xb2, 0x62, 64], [0xb2, 0x06, 0], [0xb2, 0x26, 1]], 'Seq Play/Stop: NRPN 1088');
});

test('OB-6 dynamic controls: synced LFO rate, effect parameter names, ring mod tracking', () => {
  const d = O.initProgram();
  const lfo = k('p59');
  assert.deepEqual(lfo.dynamic(d), {});
  d[61] = 1;
  assert.equal(lfo.dynamic(d).format(154), '8 (154)');
  d[44] = 7;
  assert.equal(k('p52').dynamic(d).label, 'Parameter 2 (Pitch Tracking)');
  assert.equal(k('p52').dynamic(d).format(3), 'On');
  d[45] = 13;
  assert.equal(k('p51').dynamic(d).label, 'Parameter 1 (Decay)');
});

test('OB-6 globals: 25 with the OS\'s texts; NRPNs from its table, sent LSB first', () => {
  assert.equal(glob.params.length, 25);
  assert.equal(glob.params[2].options[17][1], 'MPE');
  assert.equal(glob.params[9].options[3][1], 'Poly Chain (PLY)');
  assert.equal(glob.params[14].options[0][1], 'Normal (NOR)');
  assert.equal(glob.params[19].label, 'Arp Beat Sync');
  assert.equal(glob.params[19].nrpn, 1036);
  assert.ok(glob.params[18].readOnly, 'set by a poly-chaining OB-6, not by the editor');
  assert.equal(glob.sendParam(glob.params[18], 1, new Uint8Array(25), {}), null);
  assert.deepEqual(glob.sendParam(glob.params[2], 5, new Uint8Array(25), { channel: 3 }), [[0xb3, 0x63, 8], [0xb3, 0x62, 2], [0xb3, 0x26, 5], [0xb3, 0x06, 0]], 'MIDI Channel: CC 38 before CC 6');
  assert.deepEqual(GLOBALS.map((r) => r[0]), Array.from({ length: 25 }, (_, i) => i));
});

test('OB-6 alternative tunings: MTS bulk dumps into slots 1-16, keys as note + cents', () => {
  const t = T.tuningInit();
  assert.equal(T.TUNING_SIZE, 401);
  assert.equal(t[0], 1);
  assert.equal(T.tuningName(t), 'Equal Tempered');
  const f = T.tuningFrame(t);
  assert.equal(f.length, 408);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x7e, 0x00, 0x08, 0x01, 1]);
  assert.ok(T.isTuning(f) && def.recognise(f) && def.isOwn(f));
  assert.deepEqual(Array.from(T.decodeTuning(f).data), Array.from(t));
  const key60 = tune.params.find((p) => p.key === 'k60');
  assert.equal(key60.format(key60.get(t)), 'C4 +0.00');
  assert.equal(key60.parse('C4 +50', key60.get(t)), (60 << 14) + 8192);
  assert.equal(key60.parse('+25', 61 << 14), (61 << 14) + 4096, 'cents from the shown note');
  assert.equal(key60.parse('61 -50', 0), (60 << 14) + 8192);
  assert.equal(key60.parse('nonsense', 0), null);
  const just = T.tuningFromTemperament([0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73], t, 'Just');
  assert.equal(tune.params.find((p) => p.key === 'k64').format(T.keyPitch(just, 64)), 'D#4 +86.31');
  const c = tune.toCommon(just);
  assert.equal(c.kind, 'tuning');
  assert.equal(c.cents[64], 6386.31);
  assert.deepEqual(Array.from(tune.fromCommon(c, Object.assign(T.tuningInit(), { 0: 9 })).data.slice(1)), Array.from(just.slice(1)), 'same family: exact');
  assert.equal(tune.fromCommon(c, Object.assign(T.tuningInit(), { 0: 9 })).data[0], 9, 'the slot stays the target\'s');
  const fromCents = tune.fromCommon({ kind: 'tuning', cents: c.cents }, T.tuningInit()).data;
  for (let n = 0; n < 128; n++) assert.ok(Math.abs(T.keyPitch(fromCents, n) - T.keyPitch(just, n)) <= 1, `key ${n} from cents`);
  assert.ok(tune.fromCommon({ kind: 'tuning' }, T.tuningInit()).report.dropped.length);
  assert.equal(def.describe(f), 'OB-6 alternative tuning 1 Equal Tempered');
  const items = def.libraryItems([f, O.programFrame(O.initProgram(), 0, 1)]);
  assert.deepEqual(items.map((i) => i.object), ['tuning', 'program']);
});

test('OB-6 translator and demo unit', () => {
  const d = O.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(O.PROGRAM_SIZE)).data, d);
  const r = prog.fromCommon({ ...c, extra: undefined, filter: { ...c.filter, type: 'hpf', slope: 24 } }, d);
  assert.ok(r.report.mapped.includes('cutoff'));
  assert.equal(r.data[23], 255, 'high-pass: the mode knob up');
  assert.ok(r.report.approximated.some((x) => /12 dB/.test(x)));
  const bp = prog.fromCommon({ kind: 'patch', filter: { type: 'bpf', cutoff: 0.5 } }, d).data;
  assert.deepEqual([bp[26], bp[19]], [1, 128]);
  const sim = def.simulate();
  const e = O.initProgram(); O.setName(e, 'Brass 1');
  sim.handle(O.programFrame(e, 2, 5));
  const back = sim.handle(O.requestProgram(2, 5))[0];
  assert.equal(O.nameOf(O.decodeProgram(back).data), 'Brass 1');
  const tf = T.tuningFrame(Object.assign(T.tuningInit(), { 0: 4 }));
  sim.handle(tf);
  assert.equal(sim.state.globals[14], 4, 'a tuning selects its slot');
  assert.ok(def.identity(O._test.identityReply(0)));
  assert.equal(def.describeIdentity(O._test.identityReply(0)), 'OB-6 (main OS 1.8.0)');
});

const OS = 're/sequential/ob6/fw/OB6_Main_1.8.0.syx';
test('OB-6 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no OB-6 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const R = 0x9d0b5070 - 0x9d000000, N = 0x9d0bcfd4 - 0x9d000000, GR = 0x9d0b4fe4 - 0x9d000000, GN = 0x9d0bcf7c - 0x9d000000;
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
});
