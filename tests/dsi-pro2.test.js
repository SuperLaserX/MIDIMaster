// Dave Smith Instruments Pro 2 (js/devices/defs/dsi-pro2.js, data dsi-pro2-data.js generated from its OS 1.4.0.1):
// every byte of the 1024-byte program and of the 172 globals owned once, the sequencer's step addressing as its OS
// reads it (values, slew / velocity / tie, track 1's slews, rest bits), the limits, clamp and format upgrade, the
// messages (programs, the last two bytes by NRPN, globals, hotkeys), the translator; and, when the OS is in re/, the
// data held to the OS's tables. tools/sequential/check_pro2.mjs runs the OS itself against the editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P from '../js/devices/defs/dsi-pro2.js';
import { PROGRAM, KEPT, DESCRIPTOR, GLOBALS as GLOBAL_ROWS, HOTKEYS } from '../js/devices/defs/dsi-pro2-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const k = (key) => prog.params.find((p) => p.key === key);
const ctx = { channel: 0 };

test('Pro 2 program: every byte placed once (named, mute bits, steps, name, kept), NRPNs unique', () => {
  const owner = new Map();
  for (const p of P.MAIN_PARAMS) { assert.ok(!owner.has(p.offset), `${p.key}`); owner.set(p.offset, p.key); }
  const nrpns = new Set();
  for (const p of P.MAIN_PARAMS) if (p.nrpn != null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  const covered = new Set([...owner.keys(), ...KEPT.map((r) => r[0]), ...P.MUTE_PARAMS.map((p) => p.offset)]);
  for (let b = 378; b < 398; b++) covered.add(b); // the name
  for (const p of P.STEP_PARAMS) covered.add(p.offset);
  for (let b = 0; b < 1024; b++) assert.ok(covered.has(b), `byte ${b} has no place`);
  for (const [b, , , , what] of KEPT) assert.ok(!owner.has(b) && what.length > 20, `kept byte ${b} has its reason`);
  assert.equal(k('p0').options[24][1], 'C2');
  assert.deepEqual(k('p159').options.at(-1), [184, 'Seq Out 2 CC 74'], 'destinations 0-184 (OS 1.4)');
  assert.deepEqual(k('p398').options, [[0, 'Off'], [185, 'Seq Note']], 'track 1: notes on or off only (the setter 0x9D02D954)');
  assert.equal(k('p276').min, 30, 'BPM 30-250');
  assert.equal(k('p462').min, 1, 'Track Reset 1-32 (0 traps the sequencer)');
  assert.equal(k('p280').readOnly, true, 'the format');
});

test('Pro 2 steps: as the OS addresses them (16x16; in 32x8 tracks 9-16 are steps 17-32 of 1-8)', () => {
  assert.equal(k('t1s1v').offset, 512); assert.equal(k('t8s16v').offset, 639); assert.equal(k('t9s1v').offset, 640); assert.equal(k('t16s16v').offset, 767);
  assert.deepEqual([k('t1s1slew').offset, k('t9s1slew').offset, k('t2s1slew').offset], [768, 896, 784], 'slew / velocity on the tie byte for every track');
  assert.deepEqual([k('n1slew').offset, k('n17slew').offset, k('n32slew').offset], [430, 446, 461], 'track 1\'s slews: steps 1-32');
  assert.deepEqual([k('n1slew').nrpn, k('n32slew').nrpn], [372, 403]);
  // the rest bits: steps 1-8 at 478 + track - 1, steps 9-16 at 494 + track - 1 (0x9D038860 / 0x9D038F54)
  assert.deepEqual([k('t1s1on').offset, k('t1s9on').offset, k('t9s1on').offset, k('t16s16on').offset], [478, 494, 486, 509]);
  const d = P.initProgram();
  k('t3s10on').set(d, 1);
  assert.equal(d[494 + 2], 2, 'track 3 step 10: byte 496, bit 1');
  assert.equal(k('t3s10on').options[1][1], 'Rest', '1 = a rest (the step LED off)');
  const msgs = prog.sendParam(k('t3s10on'), 1, d, ctx);
  assert.deepEqual(msgs.slice(0, 2), [[0xb0, 0x63, (422 >> 7) & 0x7f], [0xb0, 0x62, 422 & 0x7f]], 'byte 496 by its NRPN (404-435 = bytes 478-509)');
  assert.deepEqual(msgs[3], [0xb0, 0x26, d[496] & 0x7f]);
  k('t2s3slew').set(d, 100); k('t2s3tie').set(d, 1);
  assert.equal(d[784 + 2], 0x80 | 100);
  assert.equal(d[512], 188, 'the default note keeps bit 7 (C5 + 128)');
  k('t1s1v').set(d, 62);
  assert.equal(d[512], 128 + 62, 'a note edit keeps bit 7, as the OS\'s note setter 0x9D038B10');
  assert.equal(k('t1s1v').get(d), 62);
  assert.equal(P.isNoteTrack(d, 0), true); assert.equal(P.isNoteTrack(d, 1), false);
  d[399] = 121; assert.equal(P.isNoteTrack(d, 1), true, 'a Seq Out note track shows velocities');
  k('t5mute').set(d, 1); assert.equal(d[428], 16); k('t12mute').set(d, 1); assert.equal(d[429], 8);
});

test('Pro 2: arpeggiator and sequencer turn each other off; clamp and format upgrade', () => {
  const d = P.initProgram();
  d[283] = 1; k('p417').set(d, 1); k('p417').after(d, 1, ctx);
  assert.deepEqual([d[283], d[417]], [0, 1]);
  k('p283').set(d, 1); k('p283').after(d, 1, ctx);
  assert.deepEqual([d[283], d[417]], [1, 0]);
  const c = P.initProgram(); c[0] = 200; c[276] = 10;
  P.clampProgram(c);
  assert.deepEqual([c[0], c[276]], [DESCRIPTOR.def[0], 120], 'over the maximum -> the default, BPM under 30 -> 120');
  const u = P.initProgram(); u[280] = 1; u[258] = 30; u[242] = 200; u[259] = 60; u[399] = 117; u[243] = 90;
  P.upgradeProgram(u);
  assert.equal(u[258], 35, 'format 1: 30 + 1 (above 13) + 4 (above 25)');
  assert.equal(u[259], 66, 'format 1: 60 + 6, then 66 is not above 115');
  assert.equal(u[280], 3);
  const h = P.initProgram(); h[280] = 2; h[258] = 63; h[242] = 200;
  P.upgradeProgram(h);
  assert.equal(h[242], 127 + Math.trunc((200 - 127) / 2), 'format 2: an amount to 62-65 halved around 127');
  const x = P.initProgram(); x[280] = 3; x[258] = 118; x[242] = 200;
  P.upgradeProgram(x);
  assert.equal(x[242], 0, 'Ext CV Trig destinations: amount 0');
  const raw = P.editFrame(u.fill(0, 600, 610));
  assert.deepEqual(P.decodeProgram(raw).data, P.takeProgram(P.decodeProgram(raw).data), 'decoding takes the program as the Pro 2 does');
});

test('Pro 2 messages: programs (the last two bytes by NRPN first), the name, globals, hotkeys', () => {
  const d = P.initProgram();
  assert.equal(prog.name(d), 'Basic Program');
  P.setName(d, 'Twenty Character Nm!');
  assert.equal(prog.name(d), 'Twenty Character Nm!');
  const f = P.programFrame(d, 7, 98);
  assert.equal(f.length, 1178); assert.equal(P.editFrame(d).length, 1176);
  assert.deepEqual(P.decodeProgram(f), { bank: 7, prog: 98, data: d });
  d[1022] = 0x85; d[1023] = 3;
  const all = prog.sendAll.build(d, ctx);
  assert.equal(all.length, 9);
  assert.deepEqual(all.slice(0, 8).map((m) => m[1]), [0x63, 0x62, 0x06, 0x26, 0x63, 0x62, 0x06, 0x26]);
  assert.deepEqual(all.slice(0, 8).map((m) => m[2]), [7, 0x7e, 1, 5, 7, 0x7f, 0, 3], 'NRPN 1022 = 0x85, NRPN 1023 = 3');
  assert.deepEqual(all[8], P.editFrame(d));
  assert.deepEqual(prog.slots.store(2, 5, ctx, d).at(-1), P.programFrame(d, 2, 5));
  const sim = def.simulate();
  const g = sim.handle(P.requestGlobals())[0];
  assert.equal(g.length, 4 + 22 + 1, 'the demo unit: its reply cut at its first calibration point over 127 (240)');
  assert.equal(P.isGlobals(g), true, 'a reply cut after global 21 is still read');
  const base = P.initGlobals(); base[39] = 0;
  const short = P.decodeGlobals([0xf0, 1, 0x2c, 0x0f, ...Array(22).fill(1), 0xf7], base);
  assert.deepEqual([short[0], short[21], short[39]], [1, 1, 0], 'globals 0-21 from a short reply, the rest kept');
  const hk = sim.handle(P.requestHotkeys())[0];
  assert.equal(P.isHotkeys(hk), true);
  assert.deepEqual(Array.from(P.decodeHotkeys(hk)).slice(43, 171), Array.from(P.initGlobals()).slice(43, 171));
});

test('Pro 2 globals: all 172 named once; NRPNs by the OS table; hotkeys as bank + program lists', () => {
  const owner = new Map();
  for (const p of glob.params) { assert.ok(!owner.has(p.offset), p.key); owner.set(p.offset, p.key); }
  for (let i = 0; i < 172; i++) assert.ok(owner.has(i), `global ${i}`);
  const g = (n) => glob.params.find((p) => p.number === n);
  assert.equal(g(11).nrpn, 1045, 'MIDI Port 2 Thru/Out: NRPN 1045');
  assert.equal(g(12).nrpn, 1035, 'Local Control: 1035 (not 1036)');
  assert.equal(g(171).label, 'Arp Beat Sync'); assert.equal(g(31).label, 'CV 1 In Scale');
  assert.equal(g(22).label, 'Slider 1 Low Point'); assert.equal(g(22).readOnly, true);
  const hp = glob.params.find((p) => p.key === 'hk2_3p'), hb = glob.params.find((p) => p.key === 'hk2_3b');
  assert.deepEqual([hp.offset, hp.nrpn, hb.offset, hb.nrpn], [43 + 18, 1046 + 18, 107 + 18, 1046 + 64 + 18]);
  assert.equal(hp.options.length, 99); assert.equal(typeof hp.dynamic, 'function');
  assert.deepEqual(glob.sendParam(g(12), 0, P.initGlobals(), ctx)[1], [0xb0, 0x62, 1035 & 0x7f]);
  assert.equal(HOTKEYS.texts.hotkey, 'Hotkey');
});

test('Pro 2 translator: the whole program in the family; a voice through the common model', () => {
  const d = P.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(1024)).data, d);
  assert.ok(prog.fromCommon({ ...c, extra: undefined }, d).report.mapped.includes('cutoff'));
});

const OS = 're/sequential/pro2/fw/Pro2_Main_1.4.0.1.syx';
test('Pro 2 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Pro 2 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const n2p = (n) => u.readUInt16LE(0x44a94 + 2 * n);
  const max = (p) => u.readUInt16LE(0x45c54 + 12 * p), def = (p) => u.readUInt16LE(0x45c54 + 12 * p + 2);
  for (const [byte, n, , , d, m] of PROGRAM) {
    if (n != null) assert.equal(n2p(n), byte, `NRPN ${n}`);
    assert.equal(m, max(byte), `byte ${byte} max`);
    assert.equal(d, def(byte), `byte ${byte} default`);
  }
  for (const [byte, n, m, d] of KEPT) { assert.equal(m, max(byte)); assert.equal(d, def(byte)); if (n != null) assert.equal(n2p(n), byte); }
  for (let p = 0; p < 1024; p++) assert.deepEqual([DESCRIPTOR.max[p], DESCRIPTOR.def[p]], [max(p), def(p)]);
  for (const p of P.STEP_PARAMS) if (p.nrpn != null) assert.equal(n2p(p.nrpn), p.offset, p.key);
  const g2 = (n) => u.readUInt16LE(0x4493c + 2 * (n - 1024));
  const gmax = (g) => u.readUInt16LE(0x45438 + 12 * g), gdef = (g) => u.readUInt16LE(0x45438 + 12 * g + 2);
  for (const [i, n, , , d, m] of GLOBAL_ROWS) { if (n != null) assert.equal(g2(n), i, `global NRPN ${n}`); assert.deepEqual([m, d], [gmax(i), gdef(i)], `global ${i}`); }
  for (const p of glob.params) if (p.key.startsWith('hk')) assert.equal(g2(p.nrpn), p.offset, p.key);
});
