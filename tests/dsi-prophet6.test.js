// Sequential Prophet-6 (js/devices/defs/dsi-prophet6.js, data dsi-prophet6-data.js generated from its Main OS 1.7.5):
// every parameter owned once with its NRPN, the program / edit buffer / globals messages, the OS's clamp and format
// upgrades on what it receives (held to the OS in unicorn by tools/sequential/check_p6.mjs), the sequence steps, the
// name, the translator and demo unit; and, when the OS is in re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P from '../js/devices/defs/dsi-prophet6.js';
import { PROGRAM, KEPT, GLOBALS } from '../js/devices/defs/dsi-prophet6-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';
import { packMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const k = (key) => prog.params.find((p) => p.key === key);

test('Prophet-6 program: 896 parameters each with a place (named, kept with a name, the name, the sequence), one NRPN per byte', () => {
  // bytes shared only by bit fields of the sequence: lane 1's tie (bit 7) with its note (bits 0-6), the length (lane 1's
  // velocity bits 7) with those velocities (bits 0-6)
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  for (const [b, keys] of owners) if (keys.length > 1) assert.ok(keys.every((x) => /^s\d+(tie|n1|v1)$|^seqLength$/.test(x)) && b >= 128, `byte ${b}: ${keys}`);
  const byNrpn = new Map();
  for (const p of prog.params) if (p.nrpn != null) { assert.ok(!byNrpn.has(p.nrpn) || byNrpn.get(p.nrpn) === p.offset, `NRPN ${p.nrpn}`); byNrpn.set(p.nrpn, p.offset); }
  const covered = new Set([...owners.keys(), ...KEPT.map((r) => r[0])]);
  for (let b = 107; b < 127; b++) covered.add(b);
  for (let b = 0; b < P.PARAM_COUNT; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  assert.equal(PROGRAM.length + KEPT.length + 20 + 768, P.PARAM_COUNT);
  for (const r of KEPT) assert.ok(r[4] && r[5], `kept ${r[0]} has a name and a note`);
  assert.equal(k('p0').options[24][1], 'C 2');
  assert.equal(k('p45').options[13][1], 'Spring Reverb (SPR)');
  assert.equal(k('p85').options[6][1], 'CHD');
  assert.equal(k('p87').min, 30, 'BPM from 30');
  assert.equal(k('p87').nrpn, 167, 'the manual\'s BPM NRPN (the OS takes 164 too)');
  assert.deepEqual(k('p92').options.slice(1, 5).map((o) => o[1]), ['Qtr', '8th D', '8th', '8th S'], 'the OS\'s step lengths: 24, 18, 12 ticks');
  assert.equal(k('p94').label, 'Record'); assert.equal(k('p94').nrpn, 172); assert.equal(k('p94').control, 'switch');
  assert.ok(k('p93').readOnly && k('p95').readOnly && k('p96').readOnly, 'stored, not acted on by the OS');
  assert.equal(k('s1n1').nrpn, 256); assert.equal(k('s1tie').nrpn, 256);
  assert.equal(k('s64v6').offset, 128 + 5 * 128 + 64 + 63); assert.equal(k('s64v6').nrpn, 128 + 5 * 128 + 64 + 63 + 128);
});

test('Prophet-6 messages: program 1178 bytes, edit buffer 1176, globals 25 bytes or 50 nibbles; always format 6', () => {
  const d = P.initProgram();
  assert.equal(P.nameOf(d), 'Basic Program');
  d[105] = 3;
  const f = P.programFrame(d, 4, 99);
  assert.equal(f.length, 1178);
  assert.ok(P.isProgram(f));
  const back = P.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog, back.data[105]], [4, 99, 6]);
  assert.equal(P.editFrame(d).length, 1176);
  const g = Array.from({ length: 25 }, (_, i) => i % 3);
  const bytes = [0xf0, 1, 0x2d, 0x0f, ...g, 0xf7], nibbles = [0xf0, 1, 0x2d, 0x0f, ...g.flatMap((x) => [x & 15, x >> 4]), 0xf7];
  assert.ok(P.isGlobals(bytes) && P.isGlobals(nibbles));
  assert.deepEqual(Array.from(P.decodeGlobals(bytes)), g);
  assert.deepEqual(Array.from(P.decodeGlobals(nibbles)), g);
  assert.match(def.describe(f), /Prophet-6 program 499 Basic Program/);
});

test('Prophet-6 receive: values over the maximum become defaults, BPM under 30 becomes 120, old formats upgraded', () => {
  const d = P.initProgram();
  d[45] = 200; d[87] = 10; d[105] = 5; d[88] = 1;
  P.clampProgram(d);
  assert.deepEqual([d[45], d[87]], [P._test.RANGE.get(45).def, 120]);
  d[45] = 7; P.upgradeProgram(d);
  assert.deepEqual([d[45], d[88], d[105]], [11, 0, 6], 'format 5: effect B types from 6 move up 4 (four effects added), Hold off');
  const o = P.initProgram();
  Object.assign(o, { 105: 0, 61: 1, 59: 40, 56: 3, 57: 6, 45: 7, 30: 200, 20: 50, 24: 100 });
  P.upgradeProgram(o);
  assert.deepEqual([o[59], o[56], o[57], o[45], o[30], o[24]], [28, 4, 8, 12, 163, 82], 'format 0, as the OS loads it (p6_emu.py)');
  const edit = P.editFrame(o);
  const raw = Uint8Array.from([0xf0, 1, 0x2d, 0x03, ...packMS(Object.assign(P.initProgram(), { 105: 2, 45: 6 })), 0xf7]);
  assert.equal(P.decodeProgram(raw).data[45], 11, 'a received format 2 program: +1, then +4');
  assert.equal(edit.length, 1176);
});

test('Prophet-6 sequence: as its OS plays it (bit 7: lane 1\'s tie and steps in use; rests, chords, unison, the 63 / 64 cycle)', () => {
  const d = P.initProgram();
  assert.equal(P.sequenceLength(d), 7, 'the OS\'s default sequence');
  // 255 in lane 1's notes is a tie (bit 7), not a rest: C, E held three steps, C, G held two (run in unicorn: check_p6.mjs)
  assert.deepEqual(P.playback(d, { cycles: 1 }), [['on', 60, 127], ['off'], ['on', 64, 127], ['off'], ['on', 60, 127], ['off'], ['on', 67, 127], ['off']]);
  assert.equal(k('s3tie').get(d), 1);
  assert.equal(k('s3tie').options[1][1], 'Tie');
  // a rest: lane 1's velocity 0 in a step in use
  k('s5v1').set(d, 0);
  assert.equal(d[P.velocityAt(0, 4)], 128);
  assert.equal(k('s5v1').format(0), 'Rest');
  assert.deepEqual(P.readSequence(d).steps[4], { used: true, tie: false, notes: [] });
  // a chord in lanes 2-6: 128 + velocity, 0 for none, as the recorder writes them
  k('s1n2').set(d, 64); k('s1v2').set(d, 90);
  assert.equal(d[P.velocityAt(1, 0)], 218);
  k('s1v3').set(d, 0); assert.equal(d[P.velocityAt(2, 0)], 0);
  assert.deepEqual(P.readSequence(d).steps[0].notes, [[60, 127], [64, 90]]);
  d[84] = 1; assert.deepEqual(P.readSequence(d).steps[0].notes, [[60, 127]], 'Unison: lane 1 only'); d[84] = 0;
  // the note keeps the tie bit, the tie keeps the note
  k('s3n1').set(d, 62); assert.equal(d[P.noteAt(0, 2)], 128 + 62);
  k('s3tie').set(d, 0); assert.equal(d[P.noteAt(0, 2)], 62);
  // the length: lane 1's velocity bits 7, sent as 64 NRPNs
  const len = prog.params.find((p) => p.key === 'seqLength');
  len.set(d, 10);
  assert.equal(P.sequenceLength(d), 10);
  assert.equal(d[P.velocityAt(0, 9)], 128, 'a new step in use is a rest');
  assert.equal(len.send(10, { channel: 0 }, d).length, 64 * 4);
  len.set(d, 63);
  assert.equal(P.readSequence(d).cycle, 64, 'the OS steps a 63-step sequence through 64');
  // the transposing key, within 0-120
  assert.deepEqual(P.playback(P.initProgram(), { key: 120, cycles: 1 })[0], ['on', 120, 127]);
  // NRPN: the whole byte
  k('s8v1').set(d, 100);
  const msgs = prog.sendParam(k('s8v1'), 100, d, { channel: 0 });
  const n = P.velocityAt(0, 7) + 128;
  assert.deepEqual(msgs.slice(0, 4), [[0xb0, 0x63, n >> 7], [0xb0, 0x62, n & 0x7f], [0xb0, 0x06, 228 >> 7], [0xb0, 0x26, 228 & 0x7f]]);
  assert.deepEqual(P.seqPlay(true, { channel: 2 }), [[0xb2, 0x63, 8], [0xb2, 0x62, 64], [0xb2, 0x06, 0], [0xb2, 0x26, 1]], 'Seq Play/Stop: NRPN 1088');
});

test('Prophet-6 dynamic controls: synced LFO rate, effect parameter names, ring mod tracking', () => {
  const d = P.initProgram();
  const lfo = k('p59');
  assert.deepEqual(lfo.dynamic(d), {});
  d[61] = 1;
  assert.equal(lfo.dynamic(d).format(154), '8 (154)');
  d[44] = 7;
  assert.equal(k('p52').dynamic(d).label, 'Parameter 2 (Pitch Tracking)');
  assert.equal(k('p52').dynamic(d).format(3), 'On');
  d[44] = 0;
  assert.equal(k('p50').dynamic(d).label, 'Parameter 1');
});

test('Prophet-6 globals: 25 with the OS\'s texts; NRPNs from its table', () => {
  assert.equal(glob.params.length, 25);
  assert.equal(glob.params[2].options[17][1], 'MPE');
  assert.equal(glob.params[19].label, 'Arp Beat Sync');
  assert.equal(glob.params[19].nrpn, 1036);
  assert.equal(glob.params[18].label, 'Poly Chain Slave');
  assert.deepEqual(glob.params[18].options, [[0, 'Off'], [1, 'On']]);
  assert.ok(glob.params[18].readOnly, 'set by a poly-chaining Prophet-6, not by the editor');
  assert.equal(glob.sendParam(glob.params[18], 1, new Uint8Array(25), {}), null);
  assert.deepEqual(GLOBALS.map((r) => r[0]), Array.from({ length: 25 }, (_, i) => i));
});

test('Prophet-6 translator and demo unit', () => {
  const d = P.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(P.PROGRAM_SIZE)).data, d);
  const r = prog.fromCommon({ ...c, extra: undefined }, d);
  assert.ok(r.report.mapped.includes('cutoff'));
  const sim = def.simulate();
  const e = P.initProgram(); P.setName(e, 'Brass 1');
  sim.handle(P.programFrame(e, 2, 5));
  const back = sim.handle(P.requestProgram(2, 5))[0];
  assert.equal(P.nameOf(P.decodeProgram(back).data), 'Brass 1');
  assert.ok(def.identity(P._test.identityReply(0)));
  assert.equal(def.describeIdentity(P._test.identityReply(0)), 'Prophet-6 (main OS 1.7.5)');
});

const OS = 're/sequential/prophet6/fw/P6_Main_1.7.5.syx';
test('Prophet-6 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Prophet-6 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const range = (p) => [u.readUInt16LE(0x84578 + 4 * p), u.readUInt16LE(0x84578 + 4 * p + 2)];
  for (const [p, n, , , def0, max] of PROGRAM) {
    assert.deepEqual([max, def0], range(p), `parameter ${p}`);
    if (n != null) assert.equal(u.readUInt16LE(0x8ca14 + 2 * n), p, `NRPN ${n}`);
  }
  for (const [g, n, , , def0, max] of GLOBALS) {
    assert.deepEqual([max, def0], [u.readUInt16LE(0x844ec + 4 * g), u.readUInt16LE(0x844ec + 4 * g + 2)], `global ${g}`);
    if (n != null) assert.equal(u.readUInt16LE(0x8c9bc + 2 * (n - 1024)), g, `global NRPN ${n}`);
  }
});
