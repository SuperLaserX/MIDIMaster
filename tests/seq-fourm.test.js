// Sequential Fourm (js/devices/defs/seq-fourm.js, the alternative tunings through oberheim-ob6-tuning.js): built from
// Sequential's MIDI Implementation V1.1 and User Guide 1.2 (the Fourm's main OS is not published: levels.js holds it as
// Firmware Needed). Every byte owned once with its NRPN, the value lists, the program / edit buffer / globals / tuning
// messages, the 16-bit values, the LFO shape bits, the sequence, the name, the translators, the Head Library hooks and the
// demo unit; and, when Sequential's downloads are in re/, the 296 factory programs and 64 tunings
// (tools/sequential/check_fourm.mjs prints the same checks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as F from '../js/devices/defs/seq-fourm.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);
const DL = 're/sequential/fourm/dl';
const messages = (buf) => { const out = []; let s = -1; for (let i = 0; i < buf.length; i++) { if (buf[i] === 0xf0) s = i; else if (buf[i] === 0xf7 && s >= 0) { out.push(Array.from(buf.subarray(s, i + 1))); s = -1; } } return out; };
const inRange = (p, v) => (p.options ? p.options.some(([x]) => x === v) : v >= (p.min ?? 0) && v <= p.max);

test('Fourm program: every byte 0-726 has its parameter, NRPN = byte', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  // bytes shared: the LFO shape bits, and the rest / tie / glide bytes (eight steps each)
  for (const [b, keys] of owners) {
    if (keys.length > 1) assert.ok(b === 36 ? keys.every((x) => /^lfo\d$/.test(x)) : b >= 119 && b < 183 || b >= 695 && b < 727, `byte ${b}: ${keys}`);
  }
  const covered = new Set([...owners.keys(), ...Object.values(F.HIGH)]);
  for (let b = 89; b < 109; b++) covered.add(b); // the name box
  for (let b = 0; b < F.PROGRAM_SIZE; b++) assert.ok(covered.has(b), `byte ${b} has no place`);
  for (const p of prog.params) assert.equal(p.nrpn, p.offset, `${p.key}: NRPN = byte`);
  assert.equal(prog.params.filter((p) => p.group === 'Kept as read').map((p) => p.offset).join(), '0,22,32,39,55');
  for (const p of prog.params.filter((x) => x.group === 'Kept as read')) assert.ok(p.readOnly && p.help);
  assert.equal(prog.params.length, F.MAIN_PARAMS.length + 4 + 1 + 64 * 4 * 5);
});

test('Fourm program: the User Guide\'s names and value texts', () => {
  assert.deepEqual(k('p1').options.map((o) => o[1]), ['-2', '-1', '0', '+1', '+2']);
  assert.deepEqual(k('p2').options.map((o) => o[1]), ['Lo 2', 'Lo 1', '-2', '-1', '0', '+1', '+2']);
  assert.deepEqual(k('p21').options.map((o) => o[1]), ['White', 'Pink', 'Violet']);
  assert.deepEqual(k('p24').options.map((o) => o[1]), ['Fixed Rate', 'Fixed Rate A', 'Fixed Time', 'Fixed Time A']);
  assert.deepEqual(k('p31').options.map((o) => o[1]), ['Quarter', 'Half', 'Full']);
  assert.equal(k('p35').options.length, 16);
  assert.deepEqual(k('p38').options.map((o) => o[1]), ['S/H', 'Random', 'Pink', 'White', 'Violet', 'DC']);
  assert.deepEqual(k('p59').options.map((o) => o[1]), ['1 Voice', '2 Voices', '3 Voices', '4 Voices', 'Chord']);
  assert.deepEqual(k('p65').options.map((o) => o[1]), ['Off', 'Direct', 'Mod Wheel']);
  assert.equal(k('p79').options[3][1], 'Direct + Mod Wheel');
  assert.deepEqual(k('p81').options.map((o) => o[1]), ['Off', 'Filt', 'Amp', 'Filt + Amp']);
  assert.deepEqual(k('p83').options.map((o) => o[1]), ['Low', 'High', 'Last']);
  assert.equal(k('p84').options.length, 66);
  assert.deepEqual([k('p84').options[0][1], k('p84').options[1][1], k('p84').options[65][1]], ['Use Global', '1. Equal Temperment', '65. Young-T WellTmp']);
  assert.equal(k('p86').options[4][1], 'Bass');
  assert.equal(k('p86').options[16][1], 'SFX');
  assert.equal(k('p88').options[6][1], '1/16');
  assert.deepEqual(k('p111').options.map((o) => o[1]), ['Up', 'Down', 'Up+Down1', 'Up+Down2', 'Random', 'Assign', 'Seq Note', 'Seq Mod']);
  assert.deepEqual(k('p117').options.map((o) => o[1]), ['Retrig', 'Continue', 'One Shot', 'Step']);
  assert.equal(k('p118').options.length, 11);
  assert.equal(k('p87').min, 30, 'BPM 30-250');
  assert.deepEqual([k('p13').format(0), k('p13').format(63), k('p13').format(127)], ['-63', '0', '+64'], 'pulse width -63..+64');
  assert.deepEqual([k('p68').format(0), k('p68').format(127), k('p68').format(254)], ['-127', '0', '+127']);
  assert.deepEqual([k('p3').format(0), k('p3').format(700), k('p3').format(1400)], ['-700', '0', '+700']);
  assert.deepEqual([k('p61').format(127), k('p61').format(7)], ['-', '+7']);
  for (const key of ['p7', 'p8', 'p9', 'p10', 'p11', 'p12', 'p17', 'p19', 'p23', 'p30', 'p33', 'p37', 'p48', 'p49', 'p52', 'p58', 'p110', 'p114', 'p115', 'lfo0', 'lfo3']) assert.equal(k(key).control, 'switch', key);
  assert.deepEqual(F.SHAPE_PARAMS.map((p) => p.label), ['Triangle', 'Saw', 'Square', 'S/H']);
  assert.equal(k('p109').input, 'number', 'the editor byte: a typed value');
});

test('Fourm program: 16-bit values, LFO shape bits, the sequence flags, the name', () => {
  const d = prog.init();
  assert.equal(F.wordOf(d, 3), 700);
  writeParam(d, k('p3'), 1400);
  assert.deepEqual([d[3], d[4]], [1400 & 255, 1400 >> 8]);
  assert.deepEqual(k('p3').send(1400, { channel: 2 }, d), [[0xb2, 0x63, 0], [0xb2, 0x62, 3], [0xb2, 0x06, 10], [0xb2, 0x26, 120]], 'the whole value on NRPN 3');
  writeParam(d, k('p27'), 1023);
  assert.deepEqual([d[27], d[28]], [255, 3]);
  // the shape buttons: one byte
  d[36] = 1;
  writeParam(d, k('lfo2'), 1);
  assert.equal(d[36], 5);
  assert.deepEqual(k('lfo2').send(1, {}, d)[3], [0xb0, 0x26, 5], 'the whole byte on NRPN 36');
  writeParam(d, k('lfo0'), 0);
  assert.equal(d[36], 4);
  // steps: a rest bit per step, LSB first (step 1 = bit 0 of byte 119)
  writeParam(d, k('s10r1'), 1);
  assert.equal(d[F.restAt(0, 9)], 2);
  assert.equal(F.restAt(0, 9), 120);
  assert.deepEqual(k('s10r1').send(1, {}, d)[3], [0xb0, 0x26, 2]);
  assert.deepEqual([F.noteAt(3, 63), F.velocityAt(0, 0), F.velocityAt(3, 63), F.tieAt(3, 7), F.glideAt(0, 0), F.glideAt(3, 63)], [438, 439, 694, 175, 695, 726]);
  assert.equal(k('s1n1').format(60), 'C4 (60)');
  assert.equal(k('s1n2').format(128), 'None');
  assert.equal(k('s1n1').parse('None'), 128);
  assert.equal(k('s1n1').parse('A4'), 69);
  d[116] = 12;
  assert.equal(F.sequenceLength(d), 12);
  d[F.noteAt(0, 0)] = 60; d[F.velocityAt(0, 0)] = 100; d[F.noteAt(1, 0)] = 64; d[F.velocityAt(1, 0)] = 90; d[F.noteAt(2, 0)] = 128; d[F.velocityAt(2, 0)] = 1;
  assert.deepEqual(F.stepContent(d, 0), { notes: [{ note: 60, velocity: 100 }, { note: 64, velocity: 90 }], glide: false });
  assert.deepEqual(F.stepContent(d, 9), { rest: true });
  // the name: 20 characters at 89-108, each on its NRPN
  F.setName(d, 'Fourm Test Name Long!');
  assert.equal(F.nameOf(d), 'Fourm Test Name Long');
  const out = prog.nameField.send(d, { channel: 0 });
  assert.equal(out.length, 80);
  assert.deepEqual(out[1], [0xb0, 0x62, 89]);
  assert.deepEqual(out[79], [0xb0, 0x26, 'g'.charCodeAt(0)]);
  assert.equal(prog.nameField.length, 20);
  assert.ok(prog.nameField.help);
});

test('Fourm messages: requests, program / edit buffer dumps, globals in either form', () => {
  assert.deepEqual(F.requestProgram(3, 127), [0xf0, 1, 0x3b, 5, 3, 127, 0xf7]);
  assert.deepEqual(F.requestEdit(), [0xf0, 1, 0x3b, 6, 0xf7]);
  assert.deepEqual(F.requestGlobals(), [0xf0, 1, 0x3b, 0x0e, 0xf7]);
  const d = prog.init();
  F.setName(d, 'Round Trip');
  const p = F.programFrame(d, 1, 9);
  assert.equal(p.length, 6 + 4688 + 1);
  assert.ok(F.isProgram(p) && !F.isEdit(p));
  const r = F.decodeProgram(p);
  assert.deepEqual([r.bank, r.prog, F.nameOf(r.data)], [1, 9, 'Round Trip']);
  assert.deepEqual(Array.from(r.data), Array.from(d));
  const e = F.editFrame(d);
  assert.equal(e.length, 4 + 4688 + 1);
  assert.ok(F.isEdit(e));
  assert.deepEqual(Array.from(prog.decode(e)), Array.from(d));
  assert.deepEqual(Array.from(prog.fromSyx([e])), Array.from(d));
  // globals: packed groups in NRPN order (global n at message byte 5 + n + floor(n / 7)); the MIDI
  // Implementation's 50 nibbles also read
  const g = F._test.initGlobals();
  g[2] = 5; g[21] = 33; g[26] = 1; g[28] = 1;
  const packed = F.globalsFrame(g);
  assert.equal(packed.length, 4 + 34 + 1);
  for (let n = 0; n < 29; n++) assert.equal(packed[5 + n + Math.floor(n / 7)], g[n], `global ${n} at its place in the reply`);
  assert.deepEqual(Array.from(F.decodeGlobals(packed)), Array.from(g));
  const nib = [0xf0, 1, 0x3b, 0x0f, ...Array.from(g).slice(0, 25).flatMap((x) => [x & 15, (x >> 4) & 15]), 0xf7];
  const back = F.decodeGlobals(nib);
  assert.deepEqual(Array.from(back.slice(0, 25)), Array.from(g.slice(0, 25)));
  assert.equal(back[28], F._test.initGlobals()[28], 'a nibble reply holds 25: the rest stay');
  assert.ok(glob.match(nib) && glob.match(packed));
  assert.equal(glob.params.length, 29);
  glob.params.forEach((q, i) => assert.equal(q.nrpn, 4096 + i));
  // the Fourm's table: Pot Mode 4112, Preset Mode 4113, Category 4122, Foot Control 4123, Seq Review 4124
  assert.deepEqual([16, 17, 26, 27, 28].map((i) => glob.params[i].label), ['Pot Mode', 'Preset Mode', 'Category', 'Foot Control', 'Seq Review']);
  assert.deepEqual(glob.params[6].options.map((o) => o[1]), ['Off', 'CC', 'NRPN'], 'Param Out: the Global menu order (the sibling OSes too)');
  assert.deepEqual(glob.params[23].options.map((o) => o[1]), ['Hard 2', 'Hard 1', 'Medium', 'Soft 1', 'Soft 2'], 'Medium in the middle');
  assert.deepEqual(glob.params[24].options.map((o) => o[1]), ['Hard+', 'Hard', 'Medium', 'Soft', 'Soft+'], 'Medium in the middle');
  assert.deepEqual(glob.params[27].options.map((o) => o[1]), ['Exp Pedal', 'Foot Switch']);
  assert.deepEqual(F.nrpnReceive({ channel: 0 }), [[0xb0, 0x63, 32], [0xb0, 0x62, 7], [0xb0, 0x06, 0], [0xb0, 0x26, 2]], 'CC 99, 98, 6, 38');
  assert.deepEqual(glob.params[22].options.map((o) => o[1]), ['Off', 'Mono', 'Poly']);
  assert.equal(glob.params[21].options[64][1], '65. Young-T WellTmp');
  for (const q of glob.params) assert.ok(inRange(q, F._test.initGlobals()[q.offset]), q.label);
});

test('Fourm translators: exact within the family, a common sound in range', () => {
  const d = prog.init();
  d[11] = 1; d[9] = 0; d[13] = 20; writeParam(d, k('p27'), 400); d[29] = 180; d[58] = 1; d[36] = 4;
  F.setName(d, 'Square Lead');
  const c = prog.toCommon(d);
  assert.equal(c.extra.family, 'sequential-fourm');
  assert.equal(c.osc[0].wave, 'pulse');
  assert.equal(c.voice.mode, 'unison');
  assert.equal(c.lfo[0].wave, 'square');
  assert.equal(c.filter.cutoff, Math.round((400 / 1023) * 1000) / 1000);
  assert.deepEqual(Array.from(prog.fromCommon(c, prog.init()).data), Array.from(d), 'same family: bit exact');
  const sem = { ...c };
  delete sem.extra;
  const r = prog.fromCommon(sem, prog.init());
  for (const p of prog.params) assert.ok(inRange(p, readParam(r.data, p)), `${p.key} ${p.label} = ${readParam(r.data, p)}`);
  assert.equal(r.data[11], 1, 'Osc A pulse');
  assert.equal(r.data[58], 1, 'unison');
  assert.equal(r.data[36], 4, 'LFO square');
  assert.equal(F.nameOf(r.data), 'Square Lead');
  // another synth's sound: noise, a third oscillator, a high-pass filter, effects
  const other = prog.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'triangle', coarse: 12 }, { wave: 'saw', coarse: -7, fine: 10 }, { wave: 'sine' }, { wave: 'noise', level: 0.5 }],
    filter: { type: 'hpf', cutoff: 0.5, keyTrack: 0.5 }, lfo: [{ wave: 'sample-hold', rate: 0.2 }, { wave: 'saw' }], effects: { delay: { level: 0.5 } } }, prog.init());
  for (const p of prog.params) assert.ok(inRange(p, readParam(other.data, p)), `${p.key} ${p.label}`);
  assert.equal(other.data[9], 1, 'Osc A has no triangle: saw');
  assert.ok(other.report.approximated.some((x) => /triangle/.test(x)));
  assert.equal(other.data[1], 3, 'Osc A an octave up');
  assert.equal(other.data[2], 3, 'Osc B -1 octave');
  assert.equal(F.wordOf(other.data, 5), 700 + 500 + 10, 'Osc B the rest of -7 semitones as frequency');
  assert.equal(other.data[19], 1, 'noise');
  assert.deepEqual([other.data[30], other.data[31]], [1, 1], 'key track Half');
  assert.equal(other.data[36], 8, 'LFO S/H');
  assert.ok(other.report.dropped.some((x) => /effects/.test(x)));
  assert.ok(other.report.approximated.some((x) => /hpf/.test(x)));
});

test('Fourm tunings: 64 slots, sent twice, translators', () => {
  const slot = tune.params.find((p) => p.key === 'slot');
  assert.equal(slot.options.length, 64);
  assert.equal(slot.options[0][1], 'Tuning 1 (HrmA1-60)');
  const d = T.tuningInit();
  d[0] = 12;
  const out = tune.sendAll.build(d);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], out[1]);
  const syx = tune.toSyx(d);
  const items = def.libraryItems(messages(Uint8Array.from(syx)));
  assert.equal(items.length, 1, 'the two copies are one item');
  assert.equal(items[0].msgs.length, 2);
  const c = tune.toCommon(d);
  assert.equal(c.extra.family, 'sequential-fourm-tuning');
  const base = T.tuningInit();
  base[0] = 40;
  assert.equal(tune.fromCommon(c, base).data[0], 12, 'a Fourm tuning keeps its slot');
});

test('Fourm definition: Head Library hooks, slots, complete dump, identity, demo unit', () => {
  const d = prog.init();
  const p = F.programFrame(d, 2, 3);
  const e = F.editFrame(d);
  assert.ok(def.recognise(p) && def.recognise(e) && !def.recognise(F.requestEdit()));
  assert.ok(def.isRequest(F.requestProgram(0, 0)) && def.isRequest(F.requestGlobals()) && !def.isRequest(p));
  assert.ok(def.isOwn(p) && def.isOwn(F.requestEdit()) && !def.isOwn([0xf0, 1, 0x35, 6, 0xf7]));
  const items = def.libraryItems([p, e]);
  assert.deepEqual(items.map((x) => x.label), ['Program F1-004', 'Edit buffer']);
  assert.equal(def.describe(p), 'Fourm program F1-004 Basic Program');
  assert.deepEqual(prog.slots.banks.map((b) => b[1]), ['User 1', 'User 2', 'Factory 1', 'Factory 2']);
  assert.equal(prog.slots.count, 128);
  assert.deepEqual(prog.slots.recall(1, 5, { channel: 0 }), [[0xb0, 0x20, 1], [0xc0, 5]]);
  assert.equal(def.fullDump.length, 4 * 128 + 1);
  assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry).filter(Boolean))], ['User 1', 'User 2', 'Factory 1', 'Factory 2']);
  const id = F._test.identityReply(0x7f);
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Fourm (main OS 1.0.0)');
  const sim = def.simulate();
  assert.ok(def.identity(sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  F.setName(d, 'Demo Store');
  sim.handle(F.programFrame(d, 0, 7));
  assert.equal(F.nameOf(F.decodeProgram(sim.handle(F.requestProgram(0, 7))[0]).data), 'Demo Store');
  assert.equal(F.decodeGlobals(sim.handle(F.requestGlobals())[0]).length, 29);
  for (const q of prog.params) assert.ok(inRange(q, readParam(prog.init(), q)), `init ${q.key} ${q.label}`);
});

test('Fourm factory programs and tunings (Sequential\'s downloads, when in re/)', { skip: !fs.existsSync(DL) }, () => {
  const files = [['x_Fourm-Factory-Programs_U1/Fourm Factory Programs_U1/Fourm_Factory_Programs_U1_USER_v1.0.syx', 128],
    ['x_Fourm-Factory-Programs_F2/Fourm Factory Programs_F2/Fourm_Factory_Programs_F2_FACTORY_V1.0.syx', 128],
    ['x_Punch-and-Presence-Pro-One-Sound-Bank-U2/Punch and Presence Pro-One Sound Bank U2/Fourm_PRO1_U2_1-40_V1.syx', 40]];
  let n = 0;
  for (const [f, count] of files) {
    const msgs = messages(fs.readFileSync(`${DL}/${f}`));
    assert.equal(msgs.length, count);
    for (const m of msgs) {
      const r = F.decodeProgram(m);
      for (const q of prog.params) assert.ok(inRange(q, readParam(r.data, q)), `${F.progLabel(r.bank, r.prog)} ${q.key} ${q.label} = ${readParam(r.data, q)}`);
      assert.deepEqual(F.programFrame(r.data, r.bank, r.prog), m, 'the editor re-sends the factory message byte for byte');
      n++;
    }
  }
  assert.equal(n, 296);
  const tunings = messages(fs.readFileSync(`${DL}/x_Alternate_Tunings_1-64.syx_/Alternate_Tunings_1-64.syx`));
  assert.equal(tunings.length, 64);
  for (const m of tunings) { const { slot, data } = T.decodeTuning(m); assert.equal(T.tuningName(data), F.TUNING_NAMES[slot - 1]); }
});
