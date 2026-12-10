// Sequential Pro 3 (js/devices/defs/seq-pro3.js, data seq-pro3-data.js generated from its Main OS 1.2.1.0, the
// alternative tunings through oberheim-ob6-tuning.js): every parameter owned with its NRPN, the program / edit buffer /
// globals / tuning messages, the 16-bit values' two bytes, what the OS does with what it receives (held to the OS in
// unicorn by tools/sequential/check_pro3.mjs), the sequences, the name, the translators and the demo unit; and, when the
// OS is in re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P3 from '../js/devices/defs/seq-pro3.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';
import { PROGRAM, LISTS, GLOBALS, TRACK_DEST } from '../js/devices/defs/seq-pro3-data.js';
import { packMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const k = (key) => prog.params.find((p) => p.key === key);
const SYX = 're/sequential/pro3/fw/Pro-3-OS-1.2.1.0/Main OS - Install then Restart Synth/Pro3_Main_1.2.1.0.syx';

test('Pro 3 program: all 4093 parameters have a place (named, kept, a high byte, the name, the sequences), NRPN = parameter', () => {
  const covered = new Set();
  for (const p of prog.params) covered.add(p.offset);
  for (const hi of Object.values(P3.HIGH)) covered.add(hi);
  for (let b = 321; b <= 340; b++) covered.add(b);
  for (let b = 0; b < P3.PROGRAM_SIZE; b++) assert.ok(covered.has(b), `parameter ${b} has no place`);
  for (const p of prog.params) if (p.nrpn != null) assert.equal(p.nrpn, p.offset, p.key);
  assert.equal(k('p444'), undefined);
  assert.ok(prog.params.find((p) => p.offset === 444).readOnly, '444: the OS\'s "no parameter", ignored as an NRPN');
  for (const p of prog.params.filter((x) => x.group === 'Kept as read')) assert.ok(p.readOnly && p.help, p.key);
  assert.deepEqual(k('p0').format(0), '-2');
  assert.deepEqual(k('p57').options.map((o) => o[1]), ['4-Pole OTA', 'Ladder', 'State Var']);
  assert.deepEqual(k('p71').options.map((o) => o[1]), ['Off', 'Delay Stereo', 'BBD Delay', 'Chorus', 'Flanger', 'Phaser', 'HP Filter', 'Ring Mod', 'Rotating Spkr'], 'FX 1: no Super Plate');
  assert.equal(k('p81').options[9][1], 'Super Plate');
  assert.deepEqual(k('p96').options.map((o) => o[1]), ['Tri', 'Saw', 'RevSaw', 'Square', 'SSH']);
  assert.equal(k('p11').options.length, 70);
  assert.deepEqual(k('p11').options.slice(0, 7).map((o) => o[1]), ['Off', 'Saw', 'SSaw', 'Pulse', 'Tri', 'Sine', '1. Wave 1']);
  assert.equal(k('p102').options.length, 203);
  assert.equal(k('p168').options[46][1], 'Seq Track 16');
  assert.equal(k('p303').options[1][1], '1. Equal Temperment', 'the OS\'s own spelling');
  assert.equal(k('p298').min, 30, 'BPM from 30');
  assert.deepEqual(k('p305').options.map((o) => o[1]), ['U1', 'U2', 'U3', 'U4', 'F5', 'F6', 'F7', 'F8'], 'the morph bank as the OS shows it');
  for (const key of ['p27', 'p28', 'p40', 'p64', 'p69', 'p70', 'p99', 'p347']) assert.equal(k(key).control, 'switch', key);
  assert.equal(TRACK_DEST[204], 'IntNote');
  assert.equal(GLOBALS.length, 53);
  assert.equal(LISTS.length > 10, true);
  assert.equal(PROGRAM.find((r) => r[0] === 3)[2], 'Fine');
});

test('Pro 3 16-bit values: fine tune, cutoff and the wide tracks\' steps in two bytes', () => {
  const d = prog.init();
  k('p52').set(d, 1023);
  assert.deepEqual([d[52], d[53], k('p52').get(d)], [255, 3, 1023]);
  k('p3').set(d, 1400);
  assert.deepEqual([d[3], d[6]], [120, 5]);
  // track 4 with a sound parameter destination: 16-bit steps (the value's high byte in the duration block)
  k('td4').set(d, 24);
  const v = k('sAv4_1');
  v.set(d, 1000);
  assert.deepEqual([d[P3.valueAt(0, 3, 0)], d[P3.durationAt(0, 3, 0)], v.get(d)], [1000 & 255, 3, 1000]);
  // a MIDI CC destination: one byte
  k('td4').set(d, 145);
  assert.equal(P3.isWideTrack(Array.from(d), 3), false);
  // the dump splits what the words hold
  const w = P3.toWords(d);
  assert.equal(w[52], 1023);
  assert.deepEqual(Array.from(P3.toBytes(w)), Array.from(d));
});

test('Pro 3 load: the format upgrade, the clamp to defaults (BPM, FX 1 type, lengths)', () => {
  const d = prog.init();
  d[320] = 2; d[435] = 3; d[439] = 1; d[304] = 5; d[298] = 20; d[71] = 9; d[P3.lengthAt(0, 0)] = 0; d[358] = 0;
  const l = P3.loadProgram(d);
  assert.deepEqual([l[320], l[435], l[439], l[304], l[298], l[71], l[P3.lengthAt(0, 0)], l[358]], [5, 0, 15, 0, 120, 2, 16, 204]);
  assert.equal(P3.clampValue(298, 20), 30, 'the setter clamps a BPM to 30');
  assert.equal(P3.clampValue(71, 9), 8);
  // format 1: the note tracks' velocities one lower
  const e = prog.init();
  e[320] = 1; e[P3.velocityAt(0, 0, 0)] = 200;
  assert.equal(P3.loadProgram(e)[P3.velocityAt(0, 0, 0)], 199);
  // format 0: tracks 4-16's values + 384 (no high bytes in that format)
  const f = prog.init();
  f[320] = 0; f[361] = 24; f[P3.valueAt(0, 3, 0)] = 100;
  const w = P3.upgradeWords(P3.toWords(f));
  assert.equal(w[P3.valueAt(0, 3, 0)], 484);
});

test('Pro 3 messages: program, edit buffer, requests, globals, identity, the name', () => {
  const d = prog.init();
  P3.setName(d, 'Hello Pro 3');
  const f = P3.editFrame(d);
  assert.equal(f.length, 4693);
  assert.deepEqual(Array.from(P3.decodeProgram(f).data), Array.from(d));
  const pf = P3.programFrame(d, 2, 99);
  assert.equal(pf.length, 4695);
  assert.deepEqual([P3.decodeProgram(pf).bank, P3.decodeProgram(pf).prog], [2, 99]);
  assert.equal(P3.nameOf(d), 'Hello Pro 3');
  assert.deepEqual(P3.requestProgram(7, 127), [0xf0, 1, 0x31, 5, 7, 127, 0xf7]);
  assert.deepEqual(P3.requestEdit(), [0xf0, 1, 0x31, 6, 0xf7]);
  assert.deepEqual(P3.requestGlobals(), [0xf0, 1, 0x31, 0x0e, 0xf7]);
  assert.deepEqual(P3.saveEdit(1, 2), [0xf0, 1, 0x31, 0x4e, 1, 2, 0xf7]);
  const g = Uint8Array.from(GLOBALS.map((r) => r[4] & 0xff));
  const gf = P3.globalsFrame(g);
  assert.equal(gf.length, 69);
  assert.deepEqual(Array.from(P3.decodeGlobals(gf)), Array.from(g));
  assert.ok(def.identity([0xf0, 0x7e, 0, 6, 2, 1, 0x31, 1, 0, 0, 1, 2, 1, 0xf7]));
  assert.equal(def.describeIdentity([0xf0, 0x7e, 0, 6, 2, 1, 0x31, 1, 0, 0, 1, 2, 1, 0xf7]), 'Pro 3 (main OS 1.2.1)');
  const names = prog.nameField.send(d, { channel: 2 });
  assert.equal(names.length, 80);
  assert.deepEqual(names.slice(0, 4), [[0xb2, 0x63, 2], [0xb2, 0x62, 321 - 256], [0xb2, 6, 0], [0xb2, 0x26, 72]]);
  assert.equal(prog.slots.slotLabel(4, 0), 'F1 P1');
  assert.deepEqual(prog.slots.recall(4, 9, { channel: 0 }), [[0xb0, 0x20, 4], [0xc0, 9]]);
  assert.equal(prog.slots.writable(3), true);
  assert.equal(prog.slots.writable(4), false);
  assert.equal(def.fullDump.length, 1026, '1024 programs, the globals, the play lists');
});

test('Pro 3 sequencer: steps, rests, ties and ratchets by their bits and nibbles', () => {
  const d = prog.init();
  k('sBr1_9').set(d, 1);
  assert.equal(d[P3.restAt(1, 0, 8)] & 1, 1);
  k('sCt16_16').set(d, 1);
  assert.equal(d[P3.tieAt(2, 15, 15)] & 0x80, 0x80);
  k('sDa2_5').set(d, 5);
  k('sDa1_5').set(d, 3);
  assert.equal(d[P3.ratchetAt(3, 0, 4)], 0x53);
  assert.equal(k('sAv1_1').dynamic(d).format(199), 'C6', 'note 72: the Pro 3 names note 0 C0, so middle C (60) is C5');
  assert.equal(k('sAv1_1').dynamic(d).format(187), 'C5');
  assert.equal(k('sAv1_1').dynamic(d).format(100), 'C0', 'under 127: note 0, which the step screen shows as C0');
  assert.equal(k('sDd16_16').nrpn, null, 'the last byte has no NRPN');
  const msg = prog.sendParam(k('sBr1_9'), 1, d, { channel: 0 });
  assert.equal((msg[0][2] << 7) | msg[1][2], P3.restAt(1, 0, 8));
});

test('Pro 3 globals: 53 with the menu\'s names, NRPNs where the OS has them', () => {
  assert.equal(glob.params.length, 53);
  const g = (n) => glob.params.find((p) => p.number === n);
  assert.deepEqual([g(2).label, g(2).nrpn], ['MIDI Channel', 4098]);
  assert.deepEqual([g(0).label, g(0).nrpn], ['Master Coarse Tune', 4097]);
  assert.deepEqual([g(1).label, g(1).nrpn], ['Master Fine Tune', 4096]);
  assert.equal(g(7).options[2][1], 'NRPN');
  assert.equal(g(29).label, 'CV 1 In Offset');
  assert.ok(g(46).readOnly);
});

test('Pro 3 tunings: 64 slots, sent as MTS, the slot list one below the Scale numbers', () => {
  const t = tune.init();
  assert.equal(t.length, T.TUNING_SIZE);
  assert.equal(tune.params.find((p) => p.key === 'slot').options.length, 64);
  const f = tune.toSyx(t);
  assert.equal(f.length, 2 * T.tuningFrame(t).length);
  assert.ok(T.isTuning(f.slice(0, f.length / 2)) && T.isTuning(f.slice(f.length / 2)));
});

test('Pro 3 tunings go out twice: the OS takes the last byte of a dump from the one before (check_pro3.mjs part 7)', () => {
  const t = tune.init(); t[0] = 9; T.setTuningName(t, 'Twice');
  T.setKeyPitch(t, 127, (127 << 14) + 0x1234);
  const f = T.tuningFrame(t);
  assert.deepEqual(tune.sendAll.build(t), [f, f]);
  assert.deepEqual(tune.toSyx(t), [...f, ...f]);
  assert.match(tune.groupInfo.Slot.note, /^Sent twice/);
  assert.deepEqual(Array.from(tune.fromSyx([f, f])), Array.from(t));
  // the Head Library: a pair is one item, a single dump too; each sends the dump twice
  const other = Uint8Array.from(t); other[0] = 10;
  const items = def.libraryItems([f, f, T.tuningFrame(other)]);
  assert.deepEqual(items.map((i) => [i.label, i.msgs.length]), [['Alt tuning 9', 2], ['Alt tuning 10', 2]]);
  assert.deepEqual(items[0].msgs, [f, f]);
  // the demo: one dump after start-up keeps key 127's last byte 0 (the input ring's), two keep all of it
  const sim = P3._test.simulate();
  sim.handle(f);
  assert.deepEqual(Array.from(sim.state.tunings[8]), Array.from(T.takeTuning(t, 0)));
  assert.notEqual(sim.state.tunings[8][400], t[400]);
  sim.handle(f);
  assert.deepEqual(Array.from(sim.state.tunings[8]), Array.from(t));
  assert.equal(sim.state.globals[23], 9);
});

test('Pro 3 translators: the same family keeps every byte; another family maps the basics', () => {
  const d = prog.init();
  P3.setName(d, 'Translate');
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Translate');
  assert.equal(c.osc.length >= 3, true);
  const back = prog.fromCommon(c, prog.init());
  assert.deepEqual(Array.from(back.data), Array.from(d));
  const other = { model: c.model, kind: 'patch', name: 'Other', osc: [{ wave: 'pulse', level: 1, coarse: 12, pulseWidth: 0.5 }, { wave: 'saw', level: 0.5 }, { wave: 'sine', level: 0.2 }],
    filter: { cutoff: 0.5, resonance: 0.3, env: { attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'square', rate: 0.5, depth: 0.5 }] };
  const r = prog.fromCommon(other, prog.init());
  assert.equal(P3.nameOf(r.data), 'Other');
  assert.equal(r.data[11], 5, 'Osc 3 sine');
  assert.equal(r.data[96], 3, 'LFO 1 square');
  assert.equal(P3.wordOf(r.data, 52), 512);
  const tc = tune.toCommon(tune.init());
  assert.ok(tune.fromCommon(tc, tune.init()).data);
});

test('Pro 3 demo unit answers requests and keeps stores', () => {
  const sim = P3._test.simulate();
  const d = prog.init();
  P3.setName(d, 'Stored');
  sim.handle(P3.programFrame(d, 0, 5));
  const r = sim.handle(P3.requestProgram(0, 5))[0];
  assert.equal(P3.nameOf(P3.decodeProgram(r).data), 'Stored');
  assert.ok(P3.isEdit(sim.handle(P3.requestEdit())[0]));
  assert.ok(P3.isGlobals(sim.handle(P3.requestGlobals())[0]));
  assert.equal(def.libraryItems([r]).length, 1);
  assert.ok(def.recognise(r) && def.isOwn(r) && !def.isRequest(r) && def.isRequest(P3.requestEdit()));
});

test('Pro 3 data held to the OS (when its image is in re/)', { skip: !fs.existsSync(SYX) }, async () => {
  const { loadApp, range } = await import('../tools/sequential/pro3_image.mjs');
  const r = range(loadApp(fs.readFileSync(SYX)));
  for (const row of PROGRAM) { const x = r(row[0]); assert.equal(row[4], x.def, `default ${row[0]}`); assert.equal(row[5], x.max, `max ${row[0]}`); }
  for (let p = 0; p < P3.PROGRAM_SIZE; p++) { assert.equal(P3._test.DEFAULT[p], r(p).def); assert.equal(P3._test.MAX[p], r(p).max); }
});

test('Pro 3 packed sizes', () => {
  assert.equal(packMS(new Uint8Array(4102)).length, 4688);
  assert.equal(packMS(new Uint8Array(56)).length, 64);
});

test('Pro 3 setter follow-ups: sequence buttons, morph, chain and destinations sent whole, note velocities', () => {
  const d = prog.init();
  d[430] = 0; // Single seq mode: one button lit
  k('p432').set(d, 1);
  assert.deepEqual([d[431], d[432], d[433], d[434]], [0, 1, 0, 0]);
  k('p432').set(d, 0);
  assert.equal(d[432], 1, 'the last lit button stays lit');
  d[430] = 1;
  k('p434').set(d, 1);
  assert.deepEqual([d[432], d[434]], [1, 1], 'Extended: several lit');
  d[308] = 99;
  k('p305').set(d, 3);
  assert.equal(d[308], 0, 'a morph setting clears the morph amount');
  d[308] = 99;
  k('p436').set(d, 3);
  assert.equal(d[436], 3);
  assert.equal(d[308], 0, 'the chain goes as an 03: the OS settles the program as it loads it');
  const chainMsg = prog.sendParam(k('p436'), 3, d, { channel: 0 });
  assert.ok(chainMsg.length === 1 && P3.isEdit(chainMsg[0]) && P3.decodeProgram(chainMsg[0]).data[436] === 3);
  // a destination change: the steps become what the OS builds from the bytes for the new destination
  const td5 = prog.params.find((p) => p.key === 'td5');
  td5.set(d, 150); // a MIDI CC: 8-bit steps
  k('sAd5_1').set(d, 200);
  k('sAv5_1').set(d, 17);
  td5.set(d, 24); // a sound parameter: 16-bit steps, 200 << 8 | 17 over the maximum: the OS's default
  assert.deepEqual(Array.from(d), Array.from(P3.loadProgram(d)));
  assert.equal(k('sAv5_1').get(d), P3._test.DEFAULT[P3.valueAt(0, 4, 0)]);
  assert.ok(P3.isEdit(prog.sendParam(td5, 24, d, { channel: 0 })[0]));
  assert.equal(prog.sendParam(k('sAd5_1'), 1, d, { channel: 0 }), null, 'the high byte of a 16-bit step is not sent alone');
  k('sAk1_2').set(d, 60);
  assert.equal(d[P3.velocityAt(0, 0, 1)], 1, 'a note track\'s velocity under 128 is 1');
  k('sAk6_2').set(d, 60);
  assert.equal(d[P3.velocityAt(0, 5, 1)], 60, 'a parameter track keeps it');
});

test('Pro 3 sequencer as the player plays it (sequencerSteps; held to the OS by check_pro3.mjs part 8)', () => {
  const d = prog.init();
  const ev = P3.sequencerSteps(d, 2);
  const notes = ev.filter((e) => e.kind === 'note');
  assert.deepEqual(notes, [{ kind: 'note', track: 0, note: 72, next: 60, velocity: 81, start: 0, end: 11, length: 11 }]);
  assert.equal(ev.filter((e) => e.kind === 'value' && e.track === 15 && e.a === 511).length, 2);
  // ties hold a note on: the steps after it schedule nothing; ratchets repeat it
  const t = prog.init();
  for (let st = 0; st < 16; st++) { t[P3.valueAt(0, 0, st)] = 127 + 60 + st; t[P3.velocityAt(0, 0, st)] = 227; t[P3.durationAt(0, 0, st)] = 255; }
  t[P3.lengthAt(0, 0)] = 4;
  t[P3.restAt(0, 0, 0)] = 0;
  t[P3.tieAt(0, 0, 0)] = 0b0001; // step 1 held into step 2
  t[P3.ratchetAt(0, 0, 2)] = 2; // step 3: three notes
  const n = P3.sequencerSteps(t, 4).filter((e) => e.kind === 'note');
  assert.deepEqual(n.map((e) => [e.note, e.start, e.length]), [[60, 0, 48], [62, 48, 4], [62, 56, 4], [62, 64, 4], [63, 72, 24]]);
  assert.equal(P3.ratchetOf(t, 0, 9, 2), (t[P3.ratchetAt(0, 3, 2)] >> 4) & 7, 'tracks after 4 read track 4\'s ratchet');
});

test('Pro 3 wavetables: the 6A message as the OS takes it', () => {
  const wt = def.objects.find((o) => o.key === 'wavetable');
  const d = wt.init();
  for (let i = 9; i < P3.WT_SIZE; i++) d[i] = (i * 37) & 0xff;
  d[0] = 40;
  P3.setWavetableName(d, 'Saw Grow');
  const f = P3.wavetableFrame(d);
  assert.equal(f.length, 4 + 2 + 2 + 9 + 112348 + 2 + 1);
  assert.deepEqual(f.slice(0, 17), [0xf0, 1, 0x31, 0x6a, 0x6c, 1, 0x6b, 40, ...'Saw Grow'.split('').map((c) => c.charCodeAt(0)), 0]);
  const back = P3.decodeWavetables(f);
  assert.equal(back.length, 1);
  assert.deepEqual(Array.from(back[0]), Array.from(d));
  const bad = f.slice(); bad[bad.length - 2] ^= 1;
  assert.equal(P3.decodeWavetables(bad), null, 'a wrong checksum is refused, as the OS does');
  assert.equal(def.libraryItems([f])[0].object, 'wavetable');
  assert.equal(wt.params[0].options.length, 32);
  const c = wt.toCommon(d);
  assert.deepEqual(Array.from(wt.fromCommon(c, null).data), Array.from(d));
});

test('Pro 3 play lists: 10 sets of 4 lists of 4 programs, sent twice as the OS takes them', () => {
  const pl = def.objects.find((o) => o.key === 'playlist');
  assert.equal(pl.params.length, 320);
  assert.ok(pl.params.every((p) => !p.readOnly && (p.options || p.dynamic)), 'editable lists');
  const bank = pl.params.find((p) => p.key === 'plb10_3_4'), prg = pl.params.find((p) => p.key === 'plp10_3_4');
  assert.deepEqual([bank.offset, prg.offset], [P3.playlistAt(2, 9, 3), P3.playlistAt(2, 9, 3) + 1]);
  assert.equal(P3.playlistAt(3, 9, 3), 318);
  assert.deepEqual(bank.options.map((o) => o[1]), ['U1', 'U2', 'U3', 'U4', 'F5', 'F6', 'F7', 'F8'], 'the play list screen\'s text (0x8840F7F8: the bank + 1)');
  const d = P3.playlistsInit();
  assert.deepEqual([d[0], d[1], d[2 * 41], d[2 * 41 + 1], d[318], d[319]], [0, 0, 1, 1, 3, 39], 'start-up lists: list L bank L, programs 1-40');
  bank.set(d, 5); prg.set(d, 77);
  const names = new Map([['5:77', 'Choir Pad']]);
  assert.deepEqual(prg.dynamic(d, { names: { program: names } }).options[77], [77, 'P78 Choir Pad'], 'the program names of the place\'s bank');
  // one 5C: bytes 0-127 from it, 128-319 from the input ring; the second 5C finds the first one's there
  const msgs = pl.sendAll.build(d);
  assert.equal(msgs.length, 2);
  assert.ok(msgs.every((m) => P3.isPlaylists(m) && m.join() === P3.playlistsFrame(d).join()));
  const one = P3.takePlaylists(d);
  assert.deepEqual(Array.from(one.subarray(0, 128)), Array.from(d.subarray(0, 128)));
  assert.ok(one.subarray(128).every((x) => x === 0));
  assert.deepEqual(Array.from(P3.takePlaylists(d, d.subarray(128))), Array.from(d));
  const bad = Uint8Array.from(d); bad[0] = 8; bad[300] = 100;
  const kept = P3.takePlaylists(bad, bad.subarray(128));
  assert.deepEqual([kept[0], kept[300]], [0, 0], 'banks over 7 -> U1');
  // demo mode as the OS: one message is not enough, two are (also after an edit buffer dump fills the ring)
  const sim1 = P3._test.simulate(); sim1.handle(msgs[0]);
  assert.notDeepEqual(Array.from(sim1.state.playlists), Array.from(d));
  const sim = P3._test.simulate();
  sim.handle(P3.editFrame(prog.init()));
  sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  for (const m of msgs) sim.handle(m);
  assert.deepEqual(Array.from(sim.state.playlists), Array.from(d));
  const reply = sim.handle(P3.requestPlaylists())[0];
  assert.ok(P3.isPlaylists(reply) && pl.match(reply) && def.recognise(reply) && def.isRequest(P3.requestPlaylists()));
  assert.deepEqual(Array.from(pl.decode(reply)), Array.from(d));
  assert.deepEqual(Array.from(pl.receive(reply)), Array.from(d), 'Dump Playlists on the Pro 3');
  assert.equal(def.describe(reply), 'Pro 3 play lists');
  // files and the libraries: two 5C in a file, one library item that sends them twice
  const syx = pl.toSyx(d);
  assert.equal(syx.length, 2 * 325);
  assert.deepEqual(Array.from(pl.fromSyx([syx.slice(0, 325)])), Array.from(d));
  const items = def.libraryItems([reply, reply]);
  assert.equal(items.length, 1);
  assert.equal(items[0].msgs.length, 2);
  assert.equal(items[0].object, 'playlist');
  const c = pl.toCommon(d);
  assert.equal(c.kind, 'playlist');
  assert.deepEqual(Array.from(pl.fromCommon(c, null).data), Array.from(d));
  assert.ok(pl.fromCommon({ kind: 'patch', name: 'x' }, null).report.dropped.length);
  // the complete dump asks twice (so the dump sends the 5C twice when it goes back)
  const step = def.fullDump.find((s) => s.label === 'Play lists');
  assert.equal(step.bytes().length, 2);
  assert.equal(step.expect, 2);
});

test('Pro 3 published wavetables decode (when the add-on files are in re/)', { skip: !fs.existsSync('re/sequential/pro3/sounds/Pro-3-Add-on-Wavetables-33-64') }, () => {
  const dir = 're/sequential/pro3/sounds/Pro-3-Add-on-Wavetables-33-64/Pro 3 Add-on Wavetables 33-64';
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.syx'))) {
    const raw = [...fs.readFileSync(`${dir}/${f}`)];
    const t = P3.decodeWavetables(raw);
    assert.ok(t && t.length === 1, f);
    assert.equal(t[0][0] + 1, Number(f.slice(0, 2)), `${f}: its slot`);
  }
});

test('Pro 3 SHARC+ voice program: decoder consistent; the kept bytes only stored (when it is in re/)', { skip: !fs.existsSync('re/sequential/pro3/sharc1.bin') }, async () => {
  const S = await import('../tools/sequential/pro3_sharc.mjs');
  assert.equal(S.check(() => {}), 0);
  assert.equal(await S.params(() => {}), 0);
});

// ------------------------------------------------------------------ the Sequencer page (queue row 52a)
test('Pro 3 step texts as the step screen shows them (held to the OS by check_pro3.mjs part 11)', () => {
  assert.equal(P3.noteText(60), 'C5', 'middle C: the Pro 3 names note 0 C0');
  assert.deepEqual([P3.noteText(0), P3.noteText(127), P3.noteText(128)], ['C0', 'G10', 'C0'], 'C0-G10; the display wraps at 128');
  assert.deepEqual([0, 1, 60, 127, 128, 253, 255].map(P3.durationText), ['0.39%', '0.78%', '23.82%', '50.00%', '50.39%', '99.21%', '100.00%'], 'hundredths cut, not rounded');
  for (let v = 0; v < 256; v++) assert.equal(P3.durationStored(P3.durationText(v)), v, `duration ${v} typed back`);
  assert.equal(P3.durationStored('50'), 127);
  assert.equal(P3.durationStored('abc'), null);
  assert.deepEqual([1, 127, 128, 200, 254, 255].map(P3.velocityText), ['1', '1', '1', '73', '127', 'Rest']);
  assert.deepEqual([P3.valueShown('wide', 511), P3.valueShown('wide', 0), P3.valueShown('wide', 1022), P3.valueShown('cc', 100), P3.valueShown('cc', 200), P3.valueShown('gate', 0), P3.valueShown('low', 127)],
    [0, -511, 511, 0, 73, -127, -384]);
  const d = prog.init();
  assert.deepEqual(Array.from({ length: 16 }, (_, t) => P3.trackKind(d, t)), ['note', 'low', 'low', 'wide', ...Array(8).fill('wide'), 'wide', 'wide', 'wide', 'wide']);
  d[361] = 105; d[362] = 150; d[363] = 120;
  assert.deepEqual([3, 4, 5].map((t) => P3.trackKind(d, t)), ['gate', 'cc', 'note']);
  d[428] = 1; d[64] = 1;
  assert.equal(P3.trackKind(d, 1), 'note', 'Para Seq and Paraphonic: track 2 plays notes');
  assert.equal(k('sAk1_1').dynamic(d).format(255), 'Rest');
  assert.equal(k('sAd1_1').format(127), '50.00%');
  assert.equal(k('sAa1_1').format(2), '3', 'Rcht: the count of notes, 1-8');
  assert.equal(k('sAl1').format(1), '1 Steps', 'the OS\'s text');
  assert.equal(k('sAl1').label, 'Track 1 Seq Length');
  assert.equal(k('tl1').label, '1 Seq Length');
  for (const key of ['sAl1', 'tl1', 'sAd1_1']) assert.match(k(key).help, /steps|step/, key);
});

test('Pro 3 tracker note column: notes typed as numbers, hex or names; rest, tie and ratchet below 0', () => {
  const code = P3.cellCode(127 + 60, 0, 0, 0);
  const parse = (text, c = code, o = { ratchets: true }) => P3.cellParse('note', text, c, o);
  for (const t of ['60', '3C', '0x3C', '$3C', '3Ch', 'C5', 'c5', 'B#4', 'Dbb5']) {
    const r = parse(t);
    if (t === 'Dbb5') { assert.equal(r, null, 'not a name'); continue; }
    assert.equal(P3.cellParts(r).v, 187, t);
  }
  assert.equal(P3.cellParts(parse('C#5')).v, 188);
  assert.equal(P3.cellParts(parse('Db5')).v, 188);
  assert.equal(P3.cellParts(parse('128')).v, 255, 'note 128: the highest stored value');
  assert.equal(parse('129'), null);
  // a rest keeps its note; a note typed with it changes the note under the rest
  assert.deepEqual(P3.cellParts(parse('-1')), { v: 187, rest: 1, tie: 0, r: 0 });
  assert.deepEqual(P3.cellParts(parse('62 -1')), { v: 189, rest: 1, tie: 0, r: 0 });
  assert.deepEqual(P3.cellParts(parse('* 62')), { v: 189, rest: 1, tie: 0, r: 0 });
  // a tie is the bit of the step before: not on step 1
  assert.deepEqual(P3.cellParts(parse('-2')), { v: 187, rest: 0, tie: 1, r: 0 });
  assert.equal(parse('-2', code, { first: true, ratchets: true }), null);
  // a ratchet keeps its note: -3 .. -9 (Rcht 2-8), or x2 .. x8
  assert.deepEqual(P3.cellParts(parse('60 -4')), { v: 187, rest: 0, tie: 0, r: 2 });
  assert.deepEqual(P3.cellParts(parse('x8')), { v: 187, rest: 0, tie: 0, r: 7 });
  assert.equal(parse('-10'), null);
  assert.equal(parse('-4', code, { ratchets: false }), null, 'tracks 5-16 have no ratchet of their own');
  // what is not typed goes back to plain (but the note stays)
  const busy = P3.cellCode(190, 1, 1, 5);
  assert.deepEqual(P3.cellParts(parse('60', busy)), { v: 187, rest: 0, tie: 0, r: 0 });
  // shown: the note number, the codes; beside it the Pro 3's name, Rest / Tie and the note they keep
  assert.equal(P3.cellShow('note', code), '60');
  assert.equal(P3.cellSide('note', code), 'C5');
  assert.equal(P3.cellShow('note', busy), '-2 -1 -7');
  assert.equal(P3.cellSide('note', busy), 'Tie · Rest · D#5 ×6');
  assert.equal(P3.cellSide('note', code, 2), 'C5 ×3 (track 4\'s)');
  // every state the Pro 3 keeps reads back from what is shown
  for (let v = 127; v < 256; v += 7) for (const rest of [0, 1]) for (const tie of [0, 1]) for (let r = 0; r < 8; r += 3) {
    const c = P3.cellCode(v, rest, tie, r);
    assert.equal(parse(P3.cellShow('note', c), c), c, P3.cellShow('note', c));
  }
  // other tracks: values as shown (below 0 too), * and +
  const w = P3.cellCode(511, 0, 0, 0);
  assert.equal(P3.cellShow('wide', w), '0');
  assert.equal(P3.cellParts(P3.cellParse('wide', '-12', w)).v, 499);
  assert.equal(P3.cellParts(P3.cellParse('wide', '600', w)).v, 1022, 'up to 511');
  assert.deepEqual(P3.cellParts(P3.cellParse('wide', '*', w)), { v: 511, rest: 1, tie: 0, r: 0 });
  assert.equal(P3.cellShow('wide', P3.cellCode(499, 1, 1, 0)), '+ *');
  assert.equal(P3.cellSide('wide', P3.cellCode(499, 1, 0, 0)), 'Rest · -12');
  assert.equal(P3.cellParts(P3.cellParse('cc', '64', P3.cellCode(127, 0, 0, 0))).v, 191);
  assert.equal(P3.cellParts(P3.cellParse('low', '0', P3.cellCode(127, 0, 0, 3))).v, 255, 'an 8-bit track');
  assert.equal(P3.cellParts(P3.cellParse('low', '0', P3.cellCode(127, 0, 0, 3))).r, 3, 'a parameter cell leaves the ratchet alone');
  assert.equal(P3.cellParse('wide', 'C5', w), null);
});

test('Pro 3 tracker cell parameter: one value over the value, the rest, the tie before and the ratchet, sent as their NRPNs', () => {
  const d = prog.init();
  const c = P3.stepCell(1, 0, 8); // sequence B, track 1, step 9
  assert.equal(c, P3.stepCell(1, 0, 8), 'made once');
  assert.ok(!prog.params.includes(c), 'not one of the program\'s parameters');
  c.set(d, P3.cellCode(127 + 64, 1, 1, 4));
  assert.equal(d[P3.valueAt(1, 0, 8)], 191);
  assert.equal(d[P3.restAt(1, 0, 8)] & 1, 1);
  assert.equal(d[P3.tieAt(1, 0, 7)] & 0x80, 0x80, 'the tie bit of step 8');
  assert.equal(d[P3.ratchetAt(1, 0, 8)] & 15, 4);
  assert.deepEqual(P3.cellParts(c.get(d)), { v: 191, rest: 1, tie: 1, r: 4 });
  const msgs = c.send(c.get(d), { channel: 0 }, d);
  const numbers = [];
  for (let i = 0; i < msgs.length; i += 4) numbers.push([(msgs[i][2] << 7) | msgs[i + 1][2], (msgs[i + 2][2] << 7) | msgs[i + 3][2]]);
  assert.deepEqual(numbers, [[P3.valueAt(1, 0, 8), 191], [P3.restAt(1, 0, 8), d[P3.restAt(1, 0, 8)]], [P3.tieAt(1, 0, 7), d[P3.tieAt(1, 0, 7)]], [P3.ratchetAt(1, 0, 8), d[P3.ratchetAt(1, 0, 8)]]]);
  // a wide track: the 16-bit value (its high byte in the duration byte); no ratchet sent off the note tracks
  const wc = P3.stepCell(0, 3, 0);
  wc.set(d, P3.cellCode(1000, 0, 0, 0));
  assert.deepEqual([d[P3.valueAt(0, 3, 0)], d[P3.durationAt(0, 3, 0)]], [1000 & 255, 3]);
  assert.equal(wc.send(wc.get(d), { channel: 0 }, d).length, 8, 'the value and the rest byte (step 1: no tie before)');
  assert.equal(wc.dynamic(d).format(wc.get(d)), '489');
});

test('Pro 3 Sequencer page: one card per sequence, its tracks as groups; Kept as read last and wide', () => {
  const layout = prog.layout.map((l) => l.group);
  assert.deepEqual(layout.slice(-5), ['Seq A', 'Seq B', 'Seq C', 'Seq D', 'Kept as read']);
  assert.ok(prog.layout.slice(-5).every((l) => l.wide));
  for (const g of ['Seq A Values', 'Seq A Lengths', 'Seq B Ratchets']) assert.ok(!prog.params.some((p) => p.group === g), g);
  const seqKept = prog.params.filter((p) => p.group === 'Kept as read' && p.section === 'seq');
  assert.equal(seqKept.length, 128, 'the spare bit bytes: two a track and sequence');
  assert.ok(seqKept.every((p) => p.readOnly));
  assert.equal(k('sAx1a').format(0b00000101), '10100000', 'steps 1 and 3 first');
  const d = prog.init();
  d[363] = 120; // track 6: a MIDI note destination
  const m = prog.groupInfo['Seq B'].pattern({ data: d });
  assert.equal(m.groups.length, 16);
  assert.deepEqual(m.groups[0].header.map((p) => p.key), ['sBl1']);
  assert.equal(m.groups[0].title, 'IntNote');
  assert.equal(m.groups[4].folded, true, 'track 5 with no destination starts folded');
  const of = (g, view) => m.lanes.filter((l) => l.group === g && l.view === view).map((l) => l.label);
  assert.deepEqual(of('t1', 'grid'), ['Note', 'Velocity', 'Duration', 'Rest', 'Tie to next', 'Ratchet']);
  assert.deepEqual(of('t1', 'tracker'), ['Note', 'Vel', 'Dur']);
  assert.deepEqual(of('t4', 'grid'), ['Value', 'Velocity', 'Rest', 'Tie to next', 'Ratchet'], 'a 16-bit track: no duration (the value\'s high byte)');
  assert.deepEqual(of('t4', 'tracker'), ['Val']);
  assert.deepEqual(of('t13', 'tracker'), ['CV']);
  assert.deepEqual(of('t6', 'tracker'), ['Note', 'Vel', 'Dur']);
  d[P3.lengthAt(1, 0)] = 5;
  assert.equal(m.lanes[0].end(), 5, 'the steps in use follow the Seq Length');
  // the tracker columns read and write through their parameters
  const note = m.lanes.find((l) => l.group === 't1' && l.view === 'tracker' && l.label === 'Note');
  const c = note.steps[2];
  assert.equal(note.show(c.get(d), 2), String(P3.cellShow('note', c.get(d))));
  assert.equal(note.parse('-2', c.get(d), 0), null, 'no tie on step 1');
  assert.equal(P3.cellParts(note.parse('62 x3', c.get(d), 2)).r, 2);
  const vel = m.lanes.find((l) => l.group === 't1' && l.label === 'Vel');
  assert.deepEqual([vel.show(200), vel.parse('64'), vel.parse('0'), vel.parse('x')], ['73', 191, 128, null]);
  const dur = m.lanes.find((l) => l.group === 't1' && l.label === 'Dur');
  assert.deepEqual([dur.show(127), dur.parse('100%')], ['50.00%', 255]);
  assert.ok(k('p428').relayout && k('p64').relayout, 'Para Seq / Paraphonic redraw the cards');
});

test('Pro 3 Sequencer card drawn: groups, folding, the tracker\'s merged columns', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    Element.prototype.querySelectorAll ??= function (sel) { return this.findAll((e) => e.tagName === sel.toUpperCase()); };
    Element.prototype.select ??= function () {};
    if (!('lastChild' in Node.prototype)) Object.defineProperty(Node.prototype, 'lastChild', { get() { return this.childNodes[this.childNodes.length - 1] || null; } });
    const { patternEditor } = await import('../js/core/ui/stepgrid.js');
    const d = prog.init();
    const model = prog.groupInfo['Seq A'].pattern({ data: d });
    const view = (p) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
    const state = {};
    const writes = [];
    const open = (v) => patternEditor({ model, view: v, state, read: (p) => view(p).get(d), write: (p, x) => { writes.push(p.key); p.set(d, x); },
      format: (p, x) => (view(p).format ? view(p).format(x) : String(x)), header: (g) => document.createElement('span') });
    const grid = open('grid');
    const heads = grid.findAll((e) => e.classList.contains('pg-group'));
    assert.equal(heads.length, 16);
    const labels = () => grid.findAll((e) => e.classList.contains('pg-label')).map((e) => e.textContent);
    const n = labels().length;
    assert.equal(labels().slice(0, 6).join(), 'Note,Velocity,Duration,Rest,Tie to next,Ratchet');
    heads[0].findAll((e) => e.tagName === 'BUTTON')[0].click();
    assert.equal(labels().length, n - 6, 'track 1 folded');
    assert.equal(state.folded.t1, true, 'kept for the next drawing');
    const tr = open('tracker');
    const ths = tr.findAll((e) => e.tagName === 'TH').map((e) => e.textContent);
    assert.ok(ths.some((x) => x.startsWith('▸ Track 1')), 'folded: one empty column');
    grid.findAll((e) => e.classList.contains('pg-group'))[0].findAll((e) => e.tagName === 'BUTTON')[0].click(); // open it again (shared state)
    const tr2 = open('tracker');
    const cols = tr2.findAll((e) => e.tagName === 'TR')[1].findAll((e) => e.tagName === 'TH');
    assert.deepEqual(cols.slice(0, 3).map((e) => e.textContent), ['Note', 'Vel', 'Dur']);
    assert.match(cols[0].getAttribute('title'), /60 is middle C/);
    // type into step 2's note: a rest that keeps D5
    const inp = tr2.findAll((e) => e.tagName === 'INPUT' && e.attributes['data-r'] === '1' && e.attributes['data-c'] === '0')[0];
    inp.value = '62 -1';
    inp.dispatchEvent(new Event('change'));
    assert.deepEqual(writes, ['sAn1_2']);
    assert.equal(d[P3.valueAt(0, 0, 1)], 189);
    assert.ok(d[P3.restAt(0, 0, 1)] & 2);
    assert.equal(inp.value, '-1');
    assert.equal(inp.parentNode.childNodes[1].textContent, 'Rest · D5');
    inp.value = 'nonsense';
    inp.dispatchEvent(new Event('change'));
    assert.equal(inp.value, '-1', 'refused: the cell goes back');
  } finally { restore(); }
});
