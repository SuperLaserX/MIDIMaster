// Sequential Prophet-5 / Prophet-10 Rev4 (js/devices/defs/seq-prophet5rev4.js, data seq-prophet5rev4-data.js generated
// from its Main OS 2.1.0, the alternative tunings through seq-prophet5rev4-tuning.js): every byte of the 99-byte program
// owned once with its NRPN, the LED texts, the program / edit buffer / globals / tuning messages, what the OS does with a
// program it receives (held to the OS in unicorn by tools/sequential/check_p5r4.mjs), the layers, the name, the
// translators and the demo unit; and, when the OS is in re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P5 from '../js/devices/defs/seq-prophet5rev4.js';
import * as T from '../js/devices/defs/seq-prophet5rev4-tuning.js';
import { PROGRAM, KEPT, GLOBALS, NOTES } from '../js/devices/defs/seq-prophet5rev4-data.js';
import { packMS, unpackMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);
const SYX = 're/sequential/prophet5rev4/fw/main.syx';
const FACTORY = 're/sequential/prophet5rev4/sounds/Prophet-5+10-Factory-Programs-ReadMe1.03/P5_Factory_Programs_USER_v1.03.syx';
const messages = (file) => {
  const d = fs.readFileSync(file), out = [];
  for (let i = 0; ;) { const s = d.indexOf(0xf0, i); if (s < 0) break; const e = d.indexOf(0xf7, s); out.push(Array.from(d.subarray(s, e + 1))); i = e + 1; }
  return out;
};

test('Prophet-5 Rev4 program: 99 bytes each with one place (77 parameters, the name, 2 kept), NRPN = byte', () => {
  const owners = new Map();
  for (const p of prog.params) { assert.ok(!owners.has(p.offset), `byte ${p.offset} twice`); owners.set(p.offset, p.key); }
  for (let b = 0; b < P5.PROGRAM_SIZE; b++) assert.ok(owners.has(b) || (b >= P5.NAME_AT && b < P5.NAME_AT + P5.NAME_LENGTH), `byte ${b} has no place`);
  assert.equal(PROGRAM.length + KEPT.length + P5.NAME_LENGTH, P5.PROGRAM_SIZE);
  for (const p of prog.params) assert.equal(p.nrpn, p.offset, `${p.key}: NRPN = byte`);
  for (const r of KEPT) assert.ok(r[4] && r[5], `kept ${r[0]} has a name and a note`);
  assert.deepEqual(KEPT.map((r) => r[0]), [93, 94]);
  for (const key of ['p93', 'p94']) assert.ok(k(key).input === 'number' && /Not used/.test(k(key).help));
  // the LED texts
  assert.deepEqual(k('p53').options.map((o) => o[1]), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Chord (CHO)', 'Poly Unison (PU2)']);
  assert.deepEqual(k('p87').options.map((o) => o[1]), ['Low (LO)', 'Last (LAS)', 'Low Retrigger (LOr)', 'Last Retrigger (LAr)', 'High (Hi)', 'High Retrigger (Hir)']);
  assert.deepEqual(k('p89').options.map((o) => o[1]), ['Normal (nOr)', 'Normal (nOr)', 'Stack (StC)', 'Split (SPL)']);
  assert.deepEqual(k('p86').options.map((o) => o[1]).slice(0, 3), ['1', '2', '3']);
  assert.deepEqual(k('p19').options.map((o) => o[1]), ['Off', 'Half', 'Full']);
  assert.deepEqual(k('p20').options.map((o) => o[1]), ['Rev 1/2', 'Rev 3']);
  assert.equal(k('p95').options[60][1], 'C_5');
  assert.deepEqual([k('p0').format(48), k('p0').format(49), k('p0').format(127)], ['C_2 (48)', 'C_2 (49)', 'C_4 (127)']);
  assert.equal(NOTES.a.length, 128);
  // Oscillator B's note by its Keyboard / Lo Freq switches
  const d = P5.initProgram();
  assert.equal(k('p1').dynamic(d).format(48), `${NOTES.b[48]} (48)`);
  d[12] = 0;
  assert.equal(k('p1').dynamic(d).format(48), `${NOTES.bFree[48]} (48)`);
  assert.deepEqual([k('p85').format(0), k('p85').format(16), k('p85').format(112)], ['0 (button 1)', '16 (button 2)', '112 (button 8)']);
  assert.deepEqual([k('p55').format(0), k('p56').format(127), k('p57').format(7)], ['0', '-', '+7']);
  assert.deepEqual([k('p90').options[0][1], k('p90').options[9][1], k('p91').options[0][1], k('p91').options[39][1]], ['User 1', 'Factory 5', '11', '58']);
  for (const key of ['p3', 'p4', 'p10', 'p11', 'p12', 'p27', 'p31', 'p34', 'p36', 'p38', 'p39', 'p41', 'p42', 'p51', 'p52']) assert.equal(k(key).control, 'switch', key);
  assert.ok(k('p92').readOnly);
  // the CCs of the MIDI Implementation 1.4 (the OS's table)
  const cc = new Map(PROGRAM.map((r) => [r[0], r[r.length - 1]]));
  assert.deepEqual([cc.get(0), cc.get(17), cc.get(37), cc.get(85), cc.get(89), cc.get(54), cc.get(55)], [3, 73, 85, 115, 91, 114, null]);
});

test('Prophet-5 Rev4 messages: program, edit buffer, globals, requests, recall', () => {
  const d = P5.initProgram();
  assert.equal(P5.nameOf(d), 'Basic Program');
  assert.deepEqual(Array.from(d.subarray(0, 21)), [48, 48, 0, 1, 0, 0, 0, 0, 63, 63, 0, 0, 1, 0, 127, 0, 0, 127, 0, 0, 1]);
  assert.deepEqual(Array.from(d.subarray(85, 99)), [0, 6, 0, 127, 0, 0, 0, 4, 0, 0, 60, 127, 127, 127]);
  const f = P5.programFrame(d, 7, 29);
  assert.equal(f.length, 159, '152 packed bytes: the receiver waits for all of them');
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x01, 0x32, 0x02, 7, 29]);
  assert.deepEqual(Array.from(unpackMS(f.slice(6, -1), 133).subarray(99)), new Array(34).fill(0));
  assert.ok(P5.isProgram(f) && !P5.isEdit(f));
  const e = P5.editFrame(d);
  assert.equal(e.length, 157);
  assert.deepEqual(Array.from(P5.decodeProgram(e).data), Array.from(d));
  assert.deepEqual(P5.requestProgram(9, 39), [0xf0, 0x01, 0x32, 0x05, 9, 39, 0xf7]);
  assert.deepEqual(P5.requestEdit(), [0xf0, 0x01, 0x32, 0x06, 0xf7]);
  assert.deepEqual(P5.requestGlobals(), [0xf0, 0x01, 0x32, 0x0e, 0xf7]);
  assert.deepEqual(P5.writeEdit(3, 5), [0xf0, 0x01, 0x32, 0x4e, 3, 5, 0xf7]);
  assert.deepEqual(prog.slots.recall(7, 29, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 0x20, 7], [0xc2, 29]]);
  assert.equal(P5.progLabel(0, 0), '111');
  assert.equal(P5.progLabel(9, 39), 'F558');
  assert.ok(prog.slots.writable(4) && !prog.slots.writable(5));
  // globals: 29 low bytes in 5 packed groups
  const g = glob.init();
  assert.equal(g.length, 29);
  const reply = [0xf0, 0x01, 0x32, 0x0f, ...packMS([...g, 0, 0, 0, 0, 0, 0]), 0xf7];
  assert.equal(reply.length, 45);
  assert.ok(glob.match(reply));
  assert.deepEqual(Array.from(glob.decode(reply)), Array.from(g));
  // identity: Prophet-5 32, Prophet-10 33
  assert.equal(def.describeIdentity(P5._test.identityReply(0, false)), 'Prophet-5 Rev4 (main OS 2.1.0)');
  assert.equal(def.describeIdentity(P5._test.identityReply(0, true)), 'Prophet-10 Rev4 (main OS 2.1.0)');
  assert.ok(def.isRequest(P5.requestEdit()) && def.isOwn(e) && def.recognise(f));
  assert.equal(def.fullDump.length, 401);
});

test('Prophet-5 Rev4 receive: Mode, the format upgrade, the clamp (as check_p5r4.mjs holds the OS to it)', () => {
  const src = P5.initProgram();
  src[89] = 1; // not Stack / Split -> Normal
  assert.equal(P5.takeProgram(src)[89], 0);
  src[89] = 3;
  assert.equal(P5.takeProgram(src)[89], 3);
  assert.equal(P5.takeProgram(src, { voices: 5 })[89], 0, 'a five-voice unit keeps Normal');
  // an older program (format 0): the stack / split bytes and the amounts take their defaults
  const old = P5.initProgram();
  Object.assign(old, { 88: 0, 89: 2, 90: 5, 91: 7, 92: 0, 94: 3, 95: 30, 96: 9, 97: 200, 98: 20 });
  const t = P5.takeProgram(old);
  assert.deepEqual([88, 89, 90, 91, 92, 94, 95, 96, 97, 98].map((p) => t[p]), [127, 0, 0, 0, 4, 0, 60, 127, 127, 127]);
  const f3 = P5.initProgram();
  Object.assign(f3, { 92: 3, 97: 50, 98: 60, 95: 40 });
  assert.deepEqual([92, 95, 97, 98].map((p) => P5.takeProgram(f3)[p]), [4, 40, 127, 127]);
  // over the maximum -> the default
  const big = P5.initProgram();
  Object.assign(big, { 0: 200, 53: 12, 87: 6, 65: 130 });
  assert.deepEqual([0, 53, 87, 65].map((p) => P5.takeProgram(big)[p]), [48, 0, 0, 66]);
  // the published factory programs (format 0 / 60) come in with the 2.1.0 defaults
  if (!fs.existsSync(FACTORY)) return;
  const msgs = messages(FACTORY);
  assert.equal(msgs.length, 200);
  for (const m of msgs) {
    const r = P5.decodeProgram(m);
    assert.equal(r.data[92], 4);
    assert.ok(r.data.every((x, p) => x <= P5._test.RANGE.get(p).max));
  }
  assert.equal(P5.nameOf(P5.decodeProgram(msgs[0]).data), 'It\'s a Prophet 5');
});

test('Prophet-5 Rev4 live changes: NRPN to layer A or B (CC 80 selects the panel\'s layer), the name', () => {
  P5._test.unit.layer = 0;
  const d = P5.initProgram();
  assert.deepEqual(prog.sendParam(k('p17'), 50, d, { channel: 0 }), [[0xb0, 0x63, 0], [0xb0, 0x62, 17], [0xb0, 0x06, 0], [0xb0, 0x26, d[17]]]);
  assert.equal(prog.sendParam(k('p92'), 4, d, {}), null, 'the format is not sent');
  prog.target.set(1);
  try {
    assert.deepEqual(prog.sendParam(k('p17'), 50, d, { channel: 0 })[1], [0xb0, 0x62, 17 + 99]);
    assert.deepEqual(prog.sendParam(k('p17'), 50, d, { channel: 0 })[0], [0xb0, 0x63, 0]);
    assert.deepEqual(prog.sendParam(k('p98'), 1, d, { channel: 0 }).slice(0, 2), [[0xb0, 0x63, 1], [0xb0, 0x62, (98 + 99) & 0x7f]]);
    const all = prog.sendAll.build(d, { channel: 3 });
    assert.deepEqual(all[0], [0xb3, 80, 127]);
    assert.ok(P5.isEdit(all[1]));
    assert.match(prog.warning(), /Layer B/);
  } finally { prog.target.set(0); }
  assert.deepEqual(prog.sendAll.build(d, { channel: 0 })[0], [0xb0, 80, 0]);
  const n = prog.nameField.set(d, 'Brass Section');
  assert.equal(P5.nameOf(n), 'Brass Section');
  const msgs = prog.nameField.send(n, { channel: 0 });
  assert.equal(msgs.length, 80);
  assert.deepEqual(msgs[1], [0xb0, 0x62, 65]);
  assert.deepEqual(msgs[3], [0xb0, 0x26, 'B'.charCodeAt(0)]);
});

test('Prophet-5 Rev4 globals: 29, NRPN 4096-4111, the rest read only', () => {
  assert.equal(GLOBALS.length, 29);
  const by = new Map(glob.params.map((p) => [p.number, p]));
  assert.deepEqual([0, 1, 2, 11, 14, 24].map((g) => by.get(g).nrpn), [4096, 4097, 4098, 4107, 4110, 4111]);
  for (const g of [15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28]) assert.ok(by.get(g).readOnly && by.get(g).help, `global ${g}`);
  assert.deepEqual(by.get(1).options.slice(0, 2), [[0, 'All'], [1, '1']]);
  assert.deepEqual(by.get(3).options.map((o) => o[1]), ['Off', 'CC', 'NRPN (nrn)']);
  assert.deepEqual(by.get(28).options.map((o) => o[1]), ['Prophet-5 (P5)', 'Round Robin (rr)']);
  assert.deepEqual([by.get(22).options[0][1], by.get(22).options[99][1], by.get(22).options[198][1]], ['-99', '0', '99']);
  assert.equal(by.get(15).format(220), '220 (low byte)');
  assert.deepEqual(glob.sendParam(by.get(1), 5, glob.init(), { channel: 0 }), [[0xb0, 0x63, 32], [0xb0, 0x62, 1], [0xb0, 0x06, 0], [0xb0, 0x26, 5]]);
  assert.equal(glob.sendParam(by.get(27), 1, glob.init(), {}), null);
});

test('Prophet-5 Rev4 alternative tunings: slots 1-63, MTS bulk dumps, translators', () => {
  const t = tune.init();
  assert.equal(t.length, T.TUNING_SIZE);
  assert.deepEqual(tune.params[0].options.slice(-1)[0], [63, 'Tuning 63']);
  t[0] = 12;
  const f = T.tuningFrame(t);
  assert.deepEqual(f.slice(0, 6), [0xf0, 0x7e, 0x00, 0x08, 0x01, 12]);
  assert.ok(def.recognise(f) && def.isOwn(f));
  // sent twice: the OS takes the last byte of a dump from the one before (check_p5r4.mjs part 7)
  assert.deepEqual(tune.sendAll.build(t), [f, f]);
  assert.deepEqual(tune.toSyx(t), [...f, ...f]);
  assert.match(tune.groupInfo.Slot.note, /^Sent twice/);
  assert.deepEqual(def.libraryItems([f, f]).map((i) => [i.label, i.msgs.length]), [['Alt tuning 12', 2]]);
  assert.deepEqual(def.libraryItems([f])[0].msgs, [f, f]);
  assert.deepEqual(Array.from(T.takeTuning(t, 5).subarray(0, 400)), Array.from(t.subarray(0, 400)));
  assert.equal(T.takeTuning(t, 5)[400], 5);
  const c = tune.toCommon(t);
  assert.equal(c.kind, 'tuning');
  assert.equal(c.cents[60], 6000);
  const back = tune.fromCommon(c, tune.init());
  assert.deepEqual(Array.from(back.data.subarray(1)), Array.from(t.subarray(1)));
  const other = tune.fromCommon({ kind: 'tuning', name: 'Quarter', cents: Array.from({ length: 128 }, (_, i) => i * 50) }, tune.init());
  assert.equal(T.tuningName(other.data), 'Quarter');
  assert.equal(T.keyPitch(other.data, 3), (1 << 14) + 8192);
});

test('Prophet-5 Rev4 translator: the family round trip and a patch from another synth', () => {
  const d = P5.initProgram();
  P5.setName(d, 'Round Trip');
  d[17] = 64; d[52] = 1;
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Round Trip');
  assert.equal(c.voice.mode, 'mono');
  assert.deepEqual(Array.from(prog.fromCommon(c, P5.initProgram()).data), Array.from(d));
  const r = prog.fromCommon({ kind: 'patch', name: 'Saw Lead', osc: [{ wave: 'saw', level: 1, semitone: 12 }, { wave: 'triangle', level: 0.5, semitone: 0, cents: 9 }],
    filter: { cutoff: 0.5, resonance: 0.25, envDepth: 0.3, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, voice: { mode: 'poly', glide: 0 },
    lfo: { rate: 0.5, depth: 0.1, wave: 'square' } }, P5.initProgram());
  const x = r.data;
  assert.equal(P5.nameOf(x), 'Saw Lead');
  assert.deepEqual([x[3], x[4], x[14], x[0], x[5], x[6], x[7], x[15], x[1]], [1, 0, 127, 72, 0, 1, 0, 64, 48]);
  assert.deepEqual([x[17], x[18], x[25], x[24], x[92]], [64, 32, 1, 0, 4]);
  assert.ok(r.report.mapped.length > 5);
});

test('Prophet-5 Rev4 demo unit: requests, dumps, the layers', () => {
  const sim = P5._test.simulate();
  const id = sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0];
  assert.ok(def.identity(id));
  const d = P5.initProgram();
  P5.setName(d, 'Demo Store');
  sim.handle(P5.programFrame(d, 2, 3));
  const back = sim.handle(P5.requestProgram(2, 3))[0];
  assert.equal(P5.nameOf(P5.decodeProgram(back).data), 'Demo Store');
  assert.equal(P5.nameOf(P5.decodeProgram(sim.handle(P5.requestEdit())[0]).data), 'Demo Store', 'a received program is played');
  const g = sim.handle(P5.requestGlobals())[0];
  assert.ok(glob.match(g));
  const t = tune.init(); t[0] = 4;
  sim.handle(T.tuningFrame(t));
  assert.equal(glob.decode(sim.handle(P5.requestGlobals())[0])[11], 4);
  assert.match(def.describe(P5.requestEdit()), /edit buffer request/);
});

test('Prophet-5 Rev4 data held to the OS (when the OS is in re/)', async () => {
  if (!fs.existsSync(SYX)) return;
  const { loadApp, range } = await import('../tools/sequential/p5r4_image.mjs');
  const r = range(loadApp(fs.readFileSync(SYX)));
  for (const p of prog.params) {
    const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max;
    assert.equal(max, r(p.offset).max, `${p.key} max`);
  }
  const init = P5.initProgram();
  for (let p = 0; p < 99; p++) assert.equal(init[p], r(p).def, `default ${p}`);
});
