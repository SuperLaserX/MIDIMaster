// Sequential Take 5 (js/devices/defs/seq-take5.js, data seq-take5-data.js generated from its Main OS 2.1.0.2, the
// alternative tunings through oberheim-ob6-tuning.js): every parameter owned once with its NRPN, the program / edit buffer /
// globals / tuning messages, the 16-bit values' two bytes, what the OS does with what it receives (held to the OS in unicorn
// by tools/sequential/check_take5.mjs), the sequence, the name, the translators and the demo unit; and, when the OS is in
// re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as T5 from '../js/devices/defs/seq-take5.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { PROGRAM, KEPT, GLOBALS, LISTS, PROGRAM_MENU } from '../js/devices/defs/seq-take5-data.js';
import { packMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);
const SYX = 're/sequential/take5/fw/Take 5 Main OS 2.1.0.2 and Panel OS 1.1.2/Take5_Main_v2.1.0.2.syx';

test('Take 5 program: 954 parameters each with a place (named, kept with a name, a high byte, the name, the sequence), one NRPN per byte', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  // the rest / tie bytes hold eight steps each
  for (const [b, keys] of owners) if (keys.length > 1) assert.ok(b >= 233 && b < 313 && keys.every((x) => /^s\d+[rt]\d$/.test(x)), `byte ${b}: ${keys}`);
  const byNrpn = new Map();
  for (const p of prog.params) if (p.nrpn != null) { assert.ok(!byNrpn.has(p.nrpn) || byNrpn.get(p.nrpn) === p.offset, `NRPN ${p.nrpn}`); byNrpn.set(p.nrpn, p.offset); }
  const covered = new Set([...owners.keys(), ...Object.values(T5.HIGH)]);
  for (let b = 195; b < 215; b++) covered.add(b);
  for (let b = 0; b < T5.PROGRAM_SIZE; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  assert.equal(PROGRAM.length, 145);
  assert.equal(PROGRAM.length + KEPT.length + Object.keys(T5.HIGH).length + 20 + 1 + 80 + 640, T5.PROGRAM_SIZE);
  for (const r of KEPT) assert.ok(r[4] && r[5], `kept ${r[0]} has a name and a note`);
  for (const p of prog.params.filter((x) => x.group === 'Kept as read')) assert.ok(p.readOnly && p.help);
  assert.deepEqual(k('p0').options.map((o) => o[1]), ['-2', '-1', '0', '1', '2']);
  assert.deepEqual(k('p46').options.map((o) => o[1]), ['Off', 'Delay', 'BBD', 'Tape1', 'Tape2', 'Chorus', 'Flanger', 'Phaser', 'HPF', 'Distortion', 'RingMod', 'RSpeaker', 'Lo-Fi']);
  assert.deepEqual(k('p19').options.map((o) => o[1]), ['Fixed Rate', 'Fixed Rate A', 'Fixed Time', 'Fixed Time A']);
  assert.deepEqual(k('p36').options.map((o) => o[1]), ['1  Voice', '2  Voices', '3  Voices', '4  Voices', '5  Voices', 'Chord']);
  assert.deepEqual(k('p52').options.map((o) => o[1]), ['Take 5', 'TEO-5'], 'Overdrive Mix: the voicing');
  assert.deepEqual(k('p67').options.map((o) => o[1]), ['Tri', 'Saw', 'RevSaw', 'Square', 'SSH']);
  assert.equal(k('p109').options[19][1], 'Audio Out');
  assert.equal(k('p157').options.length, 56);
  assert.equal(k('p157').options[55][1], 'Vintage Amt');
  assert.equal(k('p176').options[0][1], 'Use Global');
  assert.equal(k('p176').options[1][1], '1. Equal Temperment', 'the OS\'s own spelling');
  assert.equal(k('p176').options[65][1], '65. Young-T WellTmp');
  assert.deepEqual(k('p222').options.map((o) => o[1]), ['1/2', '1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/64']);
  assert.equal(k('p173').min, 30, 'BPM from 30');
  assert.deepEqual([k('p6').format(0), k('p6').format(127), k('p6').format(254)], ['-127', '0', '+127']);
  assert.deepEqual([k('p56').label, k('p56').format], ['Mix', undefined], 'the reverb levels: bars on the Take 5, numbers here');
  for (const key of ['p12', 'p20', 'p35', 'p45', 'p54', 'p177', 'p218', 'p228', 'p230', 'p86']) assert.equal(k(key).control, 'switch', key);
  // the OS's NRPN numbers (the guide's arpeggiator / keyboard ones are one higher)
  assert.deepEqual([k('p218').nrpn, k('p219').nrpn, k('p228').nrpn, k('p229').nrpn, k('p230').nrpn], [162, 163, 168, 169, 170]);
  assert.deepEqual([k('p173').nrpn, k('p34').nrpn, k('p71').nrpn, k('p72').nrpn, k('p181').nrpn, k('p52').nrpn], [0, 1, 67, 74, 125, 130]);
  assert.deepEqual([k('s1n1').nrpn, k('s1v1').nrpn, k('s64v5').nrpn, k('s1r1').nrpn, k('s64t5').nrpn], [253, 317, 892, 173, 252]);
  const kept = new Map(KEPT.map((r) => [r[0], r]));
  for (const b of [13, 32, 53, 61, 62, 85, 180, 183, 192, 193, 194, 215, 216, 232, 953]) assert.ok(kept.has(b), `${b} kept`);
  // the reverb slot's type (found in the SHARC+ effects program): named, read only (no NRPN or control on the Take 5)
  assert.ok(!kept.has(55));
  assert.deepEqual([k('p55').label, k('p55').group, k('p55').nrpn, k('p55').readOnly, k('p55').options], ['Reverb Type', 'Reverb', null, true, [[0, 'Off'], [1, 'Reverb']]]);
  assert.ok(k('p55').help);
  assert.ok(!k('p38').readOnly, 'the chord memory notes stay editable');
  for (const b of [13, 53, 85, 187]) assert.match(k(`k${b}`).help, /not used|nothing in OS 2\.1\.0\.2 uses it/, `${b}: the evidence`);
  assert.deepEqual(PROGRAM_MENU.slice(0, 3), [10, 11, 182]);
});

test('Take 5 16-bit values: pitch, cutoff and mod amounts in two bytes, one NRPN with the whole value', () => {
  const d = T5.initProgram();
  assert.deepEqual([d[2], d[4], T5.wordOf(d, 2), T5.wordOf(d, 27), d[28]], [188, 2, 700, 934, 3]);
  const p = k('p2');
  assert.deepEqual([p.min, p.max, p.format(700), p.format(1400), p.format(0)], [0, 1400, '0', '+700', '-700']);
  assert.equal(p.parse('-50'), 650);
  p.set(d, 1307);
  assert.deepEqual([d[2], d[4]], [1307 & 255, 5]);
  assert.deepEqual(p.send(1307, { channel: 1 }), [[0xb1, 0x63, 0], [0xb1, 0x62, 9], [0xb1, 0x06, 10], [0xb1, 0x26, 27]]);
  k('p27').set(d, 1000);
  assert.deepEqual([d[27], d[28]], [232, 3]);
  assert.deepEqual([k('p125').format(127), k('p125').format(254), k('p125').get(d)], ['0', '+127', 147]);
  // a received pitch past 1400 or a mod amount with a high byte becomes its default (0x8941B8AC)
  const over = Object.assign(T5.initProgram(), { 4: 9, 141: 1 });
  const c = T5.clampProgram(over);
  assert.deepEqual([T5.wordOf(c, 2), c[4], T5.wordOf(c, 125), c[141]], [700, 2, 147, 0]);
});

test('Take 5 messages: program 4695 bytes, edit buffer 4693, globals 37 (27 packed); ID 35', () => {
  const d = T5.initProgram();
  assert.equal(T5.nameOf(d), 'Basic Program');
  const f = T5.programFrame(d, 17, 15);
  assert.equal(f.length, 4695);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x01, 0x35, 0x02, 17, 15]);
  assert.ok(T5.isProgram(f));
  const back = T5.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog], [17, 15]);
  assert.deepEqual(back.data, d);
  assert.equal(T5.editFrame(d).length, 4693);
  const g = GLOBALS.map((r) => r[4]);
  const gf = T5.globalsFrame(g);
  assert.equal(gf.length, 37);
  assert.ok(T5.isGlobals(gf));
  assert.deepEqual(Array.from(T5.decodeGlobals(gf)), g);
  assert.match(def.describe(f), /Take 5 program F216 Basic Program/);
  assert.equal(T5.progLabel(9, 0), 'UA01', 'banks 10-16 are A-G');
  assert.ok(!T5.isProgram([0xf0, 1, 0x39, 0x02, ...f.slice(4)]), 'a Trigon-6 program is not a Take 5 one');
  assert.ok(def.isRequest(T5.requestProgram(0, 0)) && def.isRequest(T5.requestEdit()) && def.isRequest(T5.requestGlobals()));
  assert.deepEqual(T5.requestProgram(31, 15), [0xf0, 1, 0x35, 0x05, 31, 15, 0xf7]);
  assert.deepEqual(prog.slots.recall(20, 3, { channel: 2 }), [[0xb2, 0x20, 20], [0xc2, 3]]);
  assert.ok(prog.slots.writable(15) && !prog.slots.writable(16));
});

test('Take 5 receive: over the maximum -> default, BPM under 30 -> 120; a loaded program gets format 0 and, from format 0-1, Overdrive Mix Take 5', () => {
  const d = T5.initProgram();
  d[46] = 200; d[173] = 10; d[0] = 9; d[194] = 1; d[52] = 1; d[231] = 99;
  const c = T5.clampProgram(d);
  assert.deepEqual([c[46], c[173], c[0], c[194], c[52], c[231]], [2, 120, 2, 0, 1, 16]);
  const edit = T5.decodeProgram(T5.editFrame(d)).data;
  assert.equal(edit[52], 1, 'an edit buffer dump is only clamped');
  const loaded = T5.decodeProgram(T5.programFrame(d, 1, 2)).data;
  assert.equal(loaded[52], 0, 'format 1: Overdrive Mix to Take 5 (0x8940E6A8)');
  assert.equal(T5.loadProgram(Object.assign(T5.initProgram(), { 194: 2, 52: 1 }))[52], 1, 'format 2 keeps it');
});

test('Take 5 sequence: five lanes of 64 steps, rests and ties as bits, the OS\'s default 16 steps', () => {
  const d = T5.initProgram();
  assert.equal(T5.sequenceLength(d), 16);
  const lane = T5.laneNotes(d, 0);
  assert.deepEqual(lane.map((n) => n.note), [72, 79, 77, 77, 76, 72, 72, 67, 74, 67], 'the default sequence: rests where the note is 60');
  assert.deepEqual(T5.laneNotes(d, 1), [], 'lanes 2-5 all rests');
  k('s2r1').set(d, 0); k('s2v1').set(d, 90); k('s2t1').set(d, 1);
  assert.equal(d[233] & 2, 0);
  assert.deepEqual(T5.laneNotes(d, 0).slice(0, 2), [{ step: 0, note: 72, velocity: 100, steps: 1 }, { step: 1, note: 60, velocity: 90, steps: 2 }]);
  assert.deepEqual(k('s2t1').send(1, { channel: 0 }, d), [[0xb0, 0x63, 1], [0xb0, 0x62, 213 - 128], [0xb0, 0x06, 0], [0xb0, 0x26, d[273]]]);
  d[231] = 0;
  assert.equal(T5.sequenceLength(d), 1, 'length 0 plays one step');
});

test('Take 5 name: 20 characters by NRPN 139-158; the program menu and globals', () => {
  const d = T5.setName(T5.initProgram(), 'Hello Take 5');
  assert.equal(prog.nameField.get(d), 'Hello Take 5');
  const msgs = prog.nameField.send(d, { channel: 0 });
  assert.equal(msgs.length, 80);
  assert.deepEqual(msgs[1], [0xb0, 0x62, 139 - 128]);
  assert.equal(glob.params.length, 27);
  assert.deepEqual(glob.params.map((p) => p.nrpn).slice(0, 3), [4096, 4097, 4098]);
  assert.deepEqual(glob.params[7].options.map((o) => o[1]), ['Off', 'CC', 'NRPN']);
  assert.equal(glob.params[21].options[64][1], '65. Young-T WellTmp');
  assert.deepEqual(glob.sendParam(glob.params[7], 2, new Uint8Array(27), { channel: 0 }), [[0xb0, 0x63, 32], [0xb0, 0x62, 7], [0xb0, 0x06, 0], [0xb0, 0x26, 2]]);
  assert.deepEqual(T5.nrpnReceive({ channel: 0 }), [[0xb0, 0x63, 32], [0xb0, 0x62, 7], [0xb0, 0x06, 0], [0xb0, 0x26, 2]]);
});

test('Take 5 tunings: 64 slots of MIDI Tuning Standard bulk dumps', () => {
  assert.equal(tune.params[0].options.length, 64);
  const t = T.tuningInit(); t[0] = 40;
  const f = T.tuningFrame(t);
  assert.ok(T.isTuning(f) && def.recognise(f) && def.isOwn(f));
  const items = def.libraryItems([f, T5.programFrame(T5.initProgram(), 0, 0)]);
  assert.deepEqual(items.map((i) => i.object), ['tuning', 'program']);
  // sent twice: the OS takes the last byte of a dump from the one before (check_take5.mjs part 7)
  assert.deepEqual(tune.sendAll.build(t), [f, f]);
  assert.deepEqual(tune.toSyx(t), [...f, ...f]);
  assert.match(tune.groupInfo.Slot.note, /^Sent twice/);
  assert.deepEqual(items[0].msgs, [f, f], 'a single dump in a file sends twice');
  assert.deepEqual(def.libraryItems([f, f]).map((i) => i.msgs.length), [2], 'the .syx pair is one item');
  assert.deepEqual(Array.from(tune.fromSyx([f, f])), Array.from(t));
  const c = tune.toCommon(t);
  assert.equal(c.extra.family, 'sequential-take5-tuning');
  assert.equal(tune.fromCommon(c, T.tuningInit()).data[0], 40, 'the slot comes back');
});

test('Take 5 translator: toCommon / fromCommon', () => {
  const d = T5.initProgram();
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Basic Program');
  assert.equal(c.osc[0].wave, 'saw');
  assert.equal(c.filter.cutoff, Math.round((934 / 1023) * 1000) / 1000);
  const same = prog.fromCommon(c, T5.initProgram());
  assert.deepEqual(same.data, d, 'same family: the whole program');
  const other = prog.fromCommon({ name: 'Square Lead', osc: [{ wave: 'square', coarse: 12, fine: 10 }, { wave: 'sine', level: 0.5 }], filter: { cutoff: 0.5, resonance: 0.25 },
    amp: { env: { attack: 0.1, release: 0.5 } }, voice: { mode: 'mono', portamento: { on: true, time: 0.3 } }, lfo: [{ wave: 'square', rate: 0.5 }] }, T5.initProgram());
  const o = other.data;
  assert.deepEqual([T5.nameOf(o), o[6], o[0], T5.wordOf(o, 2), o[7], o[24], T5.wordOf(o, 27), o[35], o[20], o[67]], ['Square Lead', 254, 3, 710, 0, 64, 512, 1, 1, 3]);
  assert.ok(other.report.mapped.length > 5);
});

test('Take 5 demo unit answers the requests', () => {
  const sim = def.simulate();
  const [p] = sim.handle(T5.requestProgram(3, 4));
  assert.ok(T5.isProgram(p));
  assert.equal(T5.nameOf(T5.decodeProgram(p).data), 'Basic P5');
  sim.handle(T5.editFrame(T5.setName(T5.initProgram(), 'Edited')));
  assert.equal(T5.nameOf(T5.decodeProgram(sim.handle(T5.requestEdit())[0]).data), 'Edited');
  assert.ok(T5.isGlobals(sim.handle(T5.requestGlobals())[0]));
  assert.ok(def.identity(sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0]));
});

test('Take 5 data held to the OS (when the OS is in re/)', { skip: !fs.existsSync(SYX) }, async () => {
  const { loadApp, ranges } = await import('../tools/sequential/take5_image.mjs');
  const mem = loadApp(fs.readFileSync(SYX));
  const range = ranges(mem);
  for (const r of PROGRAM) assert.deepEqual([range(r[0]).def, range(r[0]).max], [r[4], r[5]], `parameter ${r[0]}`);
  for (const r of KEPT) assert.deepEqual([range(r[0]).def, range(r[0]).max], [r[3], r[2]], `kept ${r[0]}`);
  for (let p = 0; p < T5.PROGRAM_SIZE; p++) assert.deepEqual(T5._test.RANGE.get(p), { def: range(p).def, max: range(p).max }, `range ${p}`);
  assert.ok(LISTS.length > 10);
  // the NRPN table: every parameter the editor sends to by NRPN is the OS's
  for (const p of prog.params) if (p.nrpn != null && p.nrpn < 894) assert.equal(mem.readUInt16LE(0x89430364 - 0x89400000 + 2 * p.nrpn), p.offset, `NRPN ${p.nrpn}`);
  assert.ok(packMS);
});

// the SHARC+ programs (re/sequential/take5/sharc1.bin, sharc2.bin from tools/sequential/take5_ldr.py)
const SHARC_BINS = ['sharc1.bin', 'sharc2.bin', 'sharc1_blocks.txt'].every((f) => fs.existsSync(`re/sequential/take5/${f}`));
test('Take 5 SHARC+ programs: decoded consistently, the forwarded bytes as the editor says (when the programs are in re/)', { skip: !SHARC_BINS }, async () => {
  const S = await import('../tools/sequential/take5_sharc.mjs');
  assert.equal(S.check(() => {}), 0, 'the disassembler: known encodings, targets on instruction starts, call sequences');
  const c1 = S.loadCore(1), c2 = S.loadCore(2);
  const kept = new Set(KEPT.map((r) => r[0]));
  for (const p of S.FORWARDED_UNREAD) {
    const v = 0x41 + (p % 7);
    assert.equal(S.effectOf(c1, p, v, await S.runHandler(c1, p, v)), 'store', `core 1, parameter ${p}`);
    const e2 = S.effectOf(c2, p, v, await S.runHandler(c2, p, v));
    if (p === 55) assert.equal(e2, `type ${v} of the reverb slot`);
    else { assert.equal(e2, 'none', `core 2, parameter ${p}`); assert.ok(kept.has(p), `${p} kept as unused`); }
  }
  // what the editor's Reverb Type values select in core 2's reverb slot
  assert.equal((await S.slotEngine(c2, S.C2.reverb, 0)).engine, S.C2.offEngineReverb, 'Off');
  assert.equal((await S.slotEngine(c2, S.C2.reverb, 1)).engine, S.C2.reverbEngine, 'Reverb');
  assert.equal((await S.slotEngine(c2, S.C2.reverb, 2)).requested, 0, 'nothing else taken');
});
