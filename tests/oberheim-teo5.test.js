// Oberheim TEO-5 (js/devices/defs/oberheim-teo5.js, data oberheim-teo5-data.js generated from its Main OS 1.1.0.4): every
// parameter has one owner, the messages, what the OS does with what it receives (held to the OS in unicorn by
// tools/oberheim/check_teo5.mjs), the sequence, the name, the unit's own knobs by NRPN, the translators and the demo unit.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, * as TEO from '../js/devices/defs/oberheim-teo5.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { PROGRAM, KEPT, GLOBALS } from '../js/devices/defs/oberheim-teo5-data.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);
const names = (key) => k(key).options.map((o) => o[1]);

test('TEO-5 program: each of the 910 parameters has a place', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, [...(owners.get(p.offset) || []), p.key]);
  for (const [b, keys] of owners) if (keys.length > 1) assert.ok(b >= 190 && b < 270 && keys.every((x) => /^s\d+[rt]\d$/.test(x)), `byte ${b}: ${keys}`);
  const covered = new Set([...owners.keys(), ...Object.values(TEO.HIGH)]);
  for (let b = 159; b < 179; b++) covered.add(b);
  for (let b = 0; b < TEO.PROGRAM_SIZE; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  assert.equal(PROGRAM.length + KEPT.length + 2 + 20 + 1 + 80 + 640, TEO.PROGRAM_SIZE);
  for (const p of prog.params.filter((x) => x.group === 'Kept as read')) assert.ok(p.readOnly && p.help);
  assert.deepEqual(names('p98'), ['1 Voice', '2 Voices', '3 Voices', '4 Voices', '5 Voices', 'Chord']);
  assert.deepEqual(names('p49'), ['Take 5', 'TEO-5']);
  assert.equal(k('p155').options[0][1], 'Use Global');
  assert.equal(k('p157').min, 30);
  assert.deepEqual([k('p75').format(0), k('p75').format(127), k('p75').format(254), k('p75').parse('-20')], ['-127', '0', '+127', 107]);
  assert.deepEqual([k('p182').format(19), k('p182').parse('C4')], ['C4', 19]);
  assert.deepEqual([k('s1n1').nrpn, k('s1v1').nrpn, k('s64v5').nrpn, k('s1r1').nrpn, k('s64t5').nrpn], [270, 590, 909, 190, 269]);
});

test('TEO-5 values that read differently with the effect', () => {
  const d = TEO.initProgram();
  assert.deepEqual(k('p45').dynamic(d), {});
  d[43] = 10; assert.equal(k('p46').dynamic(d).format(0), 'Off');
  d[43] = 11; assert.equal(k('p46').dynamic(d).format(2), 'Fast');
  d[43] = 1; d[47] = 1; assert.match(k('p45').dynamic(d).format(0), /\(Sync Rate\)$/);
});

test('TEO-5: an oscillator keeps its last waveform', () => {
  const d = TEO.initProgram();
  k('p9').set(d, 0); assert.equal(d[9], 1);
  k('p7').set(d, 1); k('p9').set(d, 0);
  assert.deepEqual([d[7], d[9]], [1, 0]);
});

test('TEO-5 16-bit values: cutoff and filter State in two bytes, one NRPN with the whole value', () => {
  const d = TEO.initProgram();
  k('p34').set(d, 1000);
  assert.deepEqual([d[34], d[35], TEO.wordOf(d, 34)], [232, 3, 1000]);
  assert.deepEqual(prog.sendParam(k('p34'), 1000, d, { channel: 1 }), [[0xb1, 0x63, 0], [0xb1, 0x62, 34], [0xb1, 0x06, 7], [0xb1, 0x26, 104]]);
});

test('TEO-5 messages: program 4695 bytes, edit buffer 4693, globals 37; F0 10 5A', () => {
  const d = TEO.initProgram();
  const f = TEO.programFrame(d, 17, 15);
  assert.equal(f.length, 4695);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x10, 0x5a, 0x02, 17, 15]);
  const back = TEO.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog, TEO.nameOf(back.data)], [17, 15, 'Basic P1']);
  assert.deepEqual(back.data, d);
  assert.equal(TEO.editFrame(d).length, 4693);
  const g = glob.init(), gf = TEO.globalsFrame(g);
  assert.equal(gf.length, 37);
  assert.ok(TEO.isGlobals(gf));
  assert.deepEqual(TEO.decodeGlobals(gf), g);
  assert.equal(def.describe(f), 'TEO-5 program F02-16 Basic P1');
  assert.ok(!TEO.isProgram([0xf0, 0x10, 0x58, ...f.slice(3)]));
  assert.ok(def.isRequest(TEO.requestProgram(0, 0)) && def.isRequest(TEO.requestEdit()) && def.isRequest(TEO.requestGlobals()));
  assert.deepEqual(prog.slots.recall(20, 3, { channel: 2 }), [[0xb2, 0x20, 20], [0xc2, 3]]);
  assert.ok(prog.slots.writable(15) && !prog.slots.writable(16));
  const id = (b) => [0xf0, 0x7e, 0, 6, 2, 0x10, b, 1, 0, 0, 1, 1, 0, 0xf7];
  assert.equal(def.describeIdentity(id(0x5a)), 'TEO-5 (main OS 1.1.0)');
  assert.equal(def.describeIdentity(id(0x5b)), 'TEO-5 Module (main OS 1.1.0)');
  assert.ok(!def.identity(id(0x58)));
});

test('TEO-5 receive: over the maximum -> default; a loaded program of an older format is brought up to date', () => {
  const d = TEO.initProgram();
  d[43] = 200; d[157] = 10; d[189] = 99;
  const c = TEO.clampProgram(d);
  assert.deepEqual([c[43], c[157], c[189]], [0, 120, 16]);
  const old = Object.assign(TEO.initProgram(), { 0: 0, 49: 0, 64: 5, 65: 0, 128: 254 });
  const l = TEO.loadProgram(old);
  assert.deepEqual([l[0], l[49], l[64], l[65], l[128]], [3, 1, 1, 0, 253]);
  assert.equal(TEO.loadProgram(Object.assign(TEO.initProgram(), { 0: 3, 49: 0 }))[49], 0, 'format 3 stays');
  assert.equal(TEO.clampProgram(old)[128], 254, 'an edit buffer is only clamped');
});

test('TEO-5 sequence: rests, ties, velocity 0 and the length', () => {
  const d = TEO.initProgram();
  for (let s = 0; s < 64; s++) { k(`s${s + 1}r1`).set(d, 1); k(`s${s + 1}t1`).set(d, 0); }
  assert.deepEqual(TEO.laneNotes(d, 0), []);
  k('s2r1').set(d, 0); k('s2v1').set(d, 90); k('s2n1').set(d, 60); k('s2t1').set(d, 1);
  assert.deepEqual(TEO.laneNotes(d, 0), [{ step: 1, note: 60, velocity: 90, steps: 2 }]);
  k('s2v1').set(d, 0);
  assert.deepEqual(TEO.laneNotes(d, 0), []);
  k('seqLength').set(d, 1);
  assert.equal(TEO.sequenceLength(d), 1);
  const sent = []; const api = { ctx: { channel: 0 }, send: (m) => sent.push(m) };
  prog.actions.find((a) => a.label === 'Play').run(api);
  assert.deepEqual(sent[0], [[0xb0, 0x63, 32], [0xb0, 0x62, 102], [0xb0, 6, 0], [0xb0, 38, 1]]);
});

test('TEO-5 name and globals', () => {
  const d = prog.nameField.set(TEO.initProgram(), 'Hello TEO');
  assert.equal(prog.nameField.get(d), 'Hello TEO');
  const msgs = prog.nameField.send(d, { channel: 0 });
  assert.equal(msgs.length, 80);
  assert.deepEqual(msgs[1], [0xb0, 0x62, 159 - 128]);
  assert.equal(glob.params.length, GLOBALS.length);
  assert.deepEqual(TEO.nrpnReceive({ channel: 0 }), [[0xb0, 0x63, 32], [0xb0, 0x62, 7], [0xb0, 0x06, 0], [0xb0, 0x26, 2]]);
});

test('TEO-5: a knob turned on the unit (NRPN) shows on the page', () => {
  const play = (o, d, msgs) => { let out = d; for (const m of msgs) out = o.receive(m, out) ?? out; return out; };
  const d = TEO.initProgram(), c = { channel: 0 };
  const e = play(prog, d, prog.sendParam(k('p34'), 0, Object.assign(Uint8Array.from(d), { 34: 1, 35: 2 }), c));
  assert.deepEqual([TEO.wordOf(e, 34), TEO.wordOf(d, 34)], [513, 934]);
  assert.equal(play(glob, glob.init(), glob.sendParam(glob.params.find((p) => p.offset === 7), 2, null, c))[7], 2);
  assert.equal(prog.receive([0xb0, 7, 100], d), null);
  assert.equal(prog.receive([0xb0, 38, 1], d), null, 'the global number is not the program\'s');
});

test('TEO-5 tunings: 64 slots, each sent twice', () => {
  const t = T.tuningInit(); t[0] = 40;
  const f = T.tuningFrame(t);
  const items = def.libraryItems([f, TEO.programFrame(TEO.initProgram(), 0, 0)]);
  assert.deepEqual(items.map((i) => i.object), ['tuning', 'program']);
  assert.deepEqual(tune.sendAll.build(t), [f, f]);
  assert.deepEqual(items[0].msgs, [f, f]);
  const c = tune.toCommon(t);
  assert.equal(c.extra.family, 'oberheim-teo5-tuning');
  assert.equal(tune.fromCommon(c, T.tuningInit()).data[0], 40);
});

test('TEO-5 translator', () => {
  const d = TEO.initProgram(), c = prog.toCommon(d);
  assert.deepEqual([c.name, c.osc[0].wave, c.filter.type], ['Basic P1', 'saw', 'lpf']);
  assert.deepEqual(prog.fromCommon(c, TEO.initProgram()).data, d);
  const { data: o, report } = prog.fromCommon({ name: 'Square Lead', osc: [{ wave: 'square', coarse: 12, fine: 10 }, { wave: 'sine', level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25 },
    amp: { env: { attack: 0.1, release: 0.5 } }, voice: { mode: 'mono', portamento: { on: true, time: 0.3 } }, lfo: [{ wave: 'square', rate: 0.5 }] }, TEO.initProgram());
  assert.deepEqual([TEO.nameOf(o), o[1], o[7], o[9], o[11], o[8], o[13], o[14], o[16], TEO.wordOf(o, 34), TEO.wordOf(o, 38), o[36], o[82], o[97], o[31], o[62]],
    ['Square Lead', 12, 0, 0, 1, 1, 1, 1, 64, 512, 511, 64, 26, 1, 1, 3]);
  assert.ok(report.mapped.length > 5);
  const back = prog.toCommon(o);
  const low = prog.fromCommon({ osc: [{ wave: 'saw', coarse: -12 }, { wave: 'saw', coarse: 7 }] }, TEO.initProgram()).data;
  assert.deepEqual([low[156], low[1], low[2], prog.toCommon(low).osc.map((x) => x.coarse)], [1, 0, 19, [-12, 7]]);
  assert.deepEqual([back.osc[0].wave, back.osc[0].coarse, Math.abs(back.osc[0].fine - 10) <= 1, back.filter.type, back.voice.mode], ['square', 12, true, 'hpf', 'unison']);
});

test('TEO-5 demo unit answers the requests', () => {
  const sim = def.simulate();
  const [p] = sim.handle(TEO.requestProgram(3, 4));
  assert.equal(TEO.nameOf(TEO.decodeProgram(p).data), 'Basic P5');
  for (const m of TEO.nrpnReceive({ channel: 0 })) sim.handle(m);
  for (const m of prog.nameField.send(TEO.setName(TEO.initProgram(), 'Edited'), { channel: 0 })) sim.handle(m);
  assert.equal(TEO.nameOf(TEO.decodeProgram(sim.handle(TEO.requestEdit())[0]).data), 'Edited');
  assert.equal(TEO.decodeGlobals(sim.handle(TEO.requestGlobals())[0])[7], 2);
  assert.ok(def.identity(sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0]));
});
