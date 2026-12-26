// Sequential Prophet X / XL (js/devices/defs/seq-prophetx.js, data seq-prophetx-data.js generated from its OS 2.2.2):
// both layers' bytes owned once (layer B at +2048, NRPN + 2048; A/B Mode, Voices and Split Point layer A's only), every
// byte of the 4096 a parameter, a name character, a sequencer step, an instrument name character, a low byte of a
// 16-bit sample point, padding or kept with what the OS does with it; the clamp, store, load (format upgrade, keyboard,
// step 1, Voices, edit layer), the instrument checks and the setter's follow-up edits as the OS makes them (held to the OS
// itself by tools/sequential/check_prophetx.mjs); the dump framing (4096 bytes and a 0 packed, byte 2048 not taken, bytes
// 3584-3766 not taken), the poly sequencer, names, messages, globals, identity, the instrument lists, the 69 reply and the
// translator; the play lists (one 5C takes only its first 128 bytes: the editor sends it twice) and the alternative tunings
// (MTS dumps as the OS keeps and sends them; the factory set); and, when the OS is in re/, the data held to the OS's tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as X from '../js/devices/defs/seq-prophetx.js';
import { PROGRAM, KEPT, DESCRIPTOR, GLOBALS as GROWS, FACTORY, CATEGORIES, BANKS, RENUMBER } from '../js/devices/defs/seq-prophetx-data.js';
import { packMS } from '../js/devices/defs/dsi-common.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const k = (key) => prog.params.find((p) => p.key === key);
const BIN = 're/sequential/prophetx/fw/Prophet_X_OS_2.2.2.0.0+README/PxUpdate_V2.2.2.0.0.bin';

test('Prophet X program: two layers, bytes and NRPNs owned once, every byte placed', () => {
  const owner = new Map(), nrpns = new Set();
  for (const p of X.PARAMS) {
    if (p.bitByte == null && !p.key.endsWith('seqLength')) { assert.ok(!owner.has(p.offset), p.key); owner.set(p.offset, p.key); if (p.size === 2) owner.set(p.offset + 1, p.key); }
    if (p.nrpn != null && p.bitByte == null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  }
  for (const p of X.PARAMS.filter((q) => q.bitByte != null)) owner.set(p.offset, owner.get(p.offset) || p.key);
  const kept = new Set(KEPT.map((r) => r[0]));
  for (const layer of [0, 1]) {
    for (let b = 0; b < 2048; b++) {
      const at = 2048 * layer + b;
      const name = b >= 418 && b < 438, inst = (b >= 37 && b < 53) || (b >= 102 && b < 118), pad = b >= X.COUNT;
      const placed = owner.has(at) || kept.has(b) || name || inst || pad || (layer === 1 && X._test.A_ONLY.includes(b));
      assert.ok(placed, `layer ${layer} byte ${b}`);
      assert.ok(!(owner.has(at) && kept.has(b)), `byte ${b} both named and kept`);
    }
  }
  for (const [b, , , why] of KEPT) assert.ok(why.length > 40, `kept parameter ${b} has its reason`);
  assert.deepEqual([k('b0').offset, k('b0').nrpn], [2048, 2048]);
  assert.equal(k('b407'), undefined, 'A/B Mode is one setting');
  assert.equal(k('a386').min, 30);
  assert.equal(k('a7').size, 2, 'Sample Start is 16-bit');
});

test('Prophet X: labels and texts from the OS', () => {
  assert.equal(k('a6').options[3][1], 'Reg+FwdRev');
  assert.equal(k('a183').options[13][1], 'Super Plate');
  assert.equal(k('a183').label, 'Type');
  assert.equal(k('a183').group, 'Effect 1');
  assert.equal(k('a138').options[4][1], 'SSaw');
  assert.equal(k('a250').options.length, 93);
  assert.equal(k('a408').options[2][1], '32 Voices');
  assert.equal(CATEGORIES.length, 17);
  assert.equal(CATEGORIES[12], 'Piano');
  assert.equal(BANKS[0], 'Factory');
  assert.equal(FACTORY.reduce((n, c) => n + c.length, 0), 841);
  assert.ok(PROGRAM.length > 250);
});

test('Prophet X: 16-bit sample points and the setter\'s follow-up edits', () => {
  const d = X.initProgram();
  const start = k('a7'), end = k('a9'), center = k('a15');
  end.set(d, 600);
  assert.equal(end.get(d), 600);
  assert.equal(d[17], 1, 'a changed point switches Edit Sample on');
  start.set(d, 900);
  assert.equal(start.get(d), 600, 'Start stops at End');
  d[5] = 1; // Loop on
  start.set(d, 550);
  assert.equal(start.get(d), 499, 'with Loop on, Start stops at Loop Center');
  center.set(d, 700);
  assert.equal(center.get(d), 600, 'Loop Center stays inside Start-End');
  k('a28').set(d, 9);
  assert.equal(k('a28').get(d), 5, 'no instrument: 5 velocity layers');
  // Unison Mode past the voices jumps to Chord
  k('a360').set(d, 20);
  assert.equal(d[360], 32);
  assert.deepEqual(prog.sendParam(start, 499, d, { channel: 0 }), [[0xb0, 99, 0], [0xb0, 98, 7], [0xb0, 6, 3], [0xb0, 38, 115]]);
});

test('Prophet X: framing, clamp, store and the bytes a dump cannot carry', () => {
  const d = X.initProgram();
  X.setName(d, 'Hello X');
  X.setName(d, 'Layer B', 1);
  d[2048 + 1600] = 9;
  const f = X.editFrame(d);
  assert.equal(f.length, 4688);
  assert.equal(X.programFrame(d, 4, 7).length, 4690);
  assert.ok(X.isEdit(f) && X.isProgram(X.programFrame(d, 4, 7)));
  assert.deepEqual(Array.from(X.decodeProgram(f).data), Array.from(d));
  assert.equal(X.nameOf(d), 'Hello X');
  // the receiver: byte 2048 kept from before, 3584-3766 not taken
  const prev = X.initProgram(); prev[2048] = 33;
  const t = X.takeEdit(Uint8Array.from(d), prev);
  assert.equal(t[2048], 33);
  assert.equal(t[2048 + 1600], 0);
  assert.deepEqual(X.editMessages(d, { channel: 2 }).slice(1)[0], [0xb2, 99, 16]);
  const s = X.storeMessages(d, 1, 2, { channel: 0 });
  assert.equal(s.length, 5);
  assert.ok(X.isProgram(s[4]));
  // clamp: over the maximum -> the default; BPM under 30 -> 120
  const c = X.initProgram(); c[386] = 10; c[2] = 200; c[2048 + 138] = 9;
  X.clampProgram(c);
  assert.deepEqual([c[386], c[2], c[2048 + 138]], [120, DESCRIPTOR.def[2], DESCRIPTOR.def[138]]);
  // a stored program: the padding stays erased, a tie on step 1 is cleared
  const st = X.initProgram(); st[439] |= 0x80;
  X.storeProgram(st);
  assert.equal(st[1719], 255);
  assert.equal(st[439] & 0x80, 0);
  // the packed size the OS sends: 4096 bytes and a 0 -> 4683
  assert.equal(packMS(new Array(4097).fill(0)).length, 4683);
});

test('Prophet X: poly sequencer length and tie', () => {
  const d = X.initProgram();
  assert.equal(X.sequenceLength(d), 16, 'the Basic Program\'s demo sequence');
  X.setSequenceLength(d, 5);
  assert.equal(X.sequenceLength(d), 5);
  const tie = k('as3tie');
  tie.set(d, 1);
  for (let lane = 0; lane < 6; lane++) assert.equal(d[X.noteAt(0, lane, 2)] >> 7, 1);
  assert.equal(tie.send(1, { channel: 0 }, d).length, 24);
});

test('Prophet X: globals, identity, requests, demo mode', () => {
  assert.equal(glob.params.length, 35);
  const ch = glob.params.find((p) => p.number === 2);
  assert.equal(ch.nrpn, 4142);
  assert.deepEqual(glob.sendParam(ch, 5, glob.init(), { channel: 0 }).map((m) => m[1]), [99, 98, 38, 6], 'LSB first');
  assert.ok(glob.params.find((p) => p.number === 8).readOnly, 'SysEx Enable is in no menu');
  assert.equal(GROWS.length, 35);
  const id = X.identityReply(0x7f);
  assert.ok(def.identity(id));
  assert.match(def.describeIdentity(id), /2\.2\.2/);
  assert.deepEqual(X.requestProgram(11, 127), [0xf0, 1, 0x30, 5, 11, 127, 0xf7]);
  const sim = def.simulate();
  const reply = sim.handle(X.requestProgram(8, 3));
  assert.ok(X.isProgram(reply[0]));
  assert.ok(X.isGlobals(sim.handle(X.requestGlobals())[0]));
  assert.ok(def.recognise(reply[0]) && def.isRequest(X.requestEdit()) && def.isOwn(reply[0]));
  assert.equal(def.libraryItems([reply[0]])[0].object, 'program');
  assert.equal(def.fullDump.length, 12 * 128 + 3, 'programs, globals, play lists, tunings');
  assert.equal(prog.slots.banks.length, 12);
});

test('Prophet X play lists: 10 sets of 4 lists of 4 programs, sent twice as the OS takes them', () => {
  const pl = def.objects.find((o) => o.key === 'playlist');
  assert.equal(pl.params.length, 320);
  assert.ok(pl.params.every((p) => !p.readOnly && (p.options || p.dynamic)), 'editable lists');
  const bank = pl.params.find((p) => p.key === 'plb10_4_4'), prg = pl.params.find((p) => p.key === 'plp10_4_4');
  assert.deepEqual([bank.offset, prg.offset], [X.playlistAt(3, 9, 3), X.playlistAt(3, 9, 3) + 1]);
  assert.equal(X.playlistAt(3, 9, 3), 318);
  assert.deepEqual(bank.options.map((o) => o[1]), ['U 1', 'U 2', 'U 3', 'U 4', 'F 1', 'F 2', 'F 3', 'F 4', 'A 1', 'A 2', 'A 3', 'A 4'], 'the play list screen\'s text (0x9D07F6F8)');
  const d = X.playlistsInit();
  assert.deepEqual([d[0], d[1], d[2 * 41], d[2 * 41 + 1], d[318], d[319]], [0, 0, 1, 1, 3, 39], 'start-up lists: list L bank L, programs 1-40');
  bank.set(d, 9); prg.set(d, 126);
  const names = new Map([['9:126', 'Choir Pad']]);
  assert.deepEqual(prg.dynamic(d, { names: { program: names } }).options[126], [126, 'P127 Choir Pad'], 'the program names of the place\'s bank');
  // one 5C: bytes 0-127 from it, 128-319 from the receive buffer; the second 5C finds the first one's there
  const msgs = pl.sendAll.build(d);
  assert.equal(msgs.length, 2);
  assert.ok(msgs.every((m) => X.isPlaylists(m) && m.join() === X.playlistsFrame(d).join()));
  const one = X.takePlaylists(d);
  assert.deepEqual(Array.from(one.subarray(0, 128)), Array.from(d.subarray(0, 128)));
  assert.ok(one.subarray(128).every((x) => x === 0));
  assert.deepEqual(Array.from(X.takePlaylists(d, d.subarray(128))), Array.from(d));
  const bad = Uint8Array.from(d); bad[0] = 20; bad[300] = 12;
  const kept = X.takePlaylists(bad, bad.subarray(128));
  assert.deepEqual([kept[0], kept[300]], [0, 0], 'banks over 11 -> U1');
  // demo mode as the OS: one message is not enough, two are
  const sim1 = def.simulate(); sim1.handle(msgs[0]);
  assert.notDeepEqual(Array.from(sim1.state.playlists), Array.from(d));
  const sim = def.simulate(); for (const m of msgs) sim.handle(m);
  assert.deepEqual(Array.from(sim.state.playlists), Array.from(d));
  const reply = sim.handle(X.requestPlaylists())[0];
  assert.ok(X.isPlaylists(reply) && pl.match(reply) && def.recognise(reply) && def.isRequest(X.requestPlaylists()));
  assert.deepEqual(Array.from(pl.decode(reply)), Array.from(d));
  assert.deepEqual(Array.from(pl.receive(reply)), Array.from(d), 'Send Playlist on the Prophet X');
  assert.equal(def.describe(reply), 'Prophet X play lists');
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

test('Prophet X alternative tunings: 64 slots named as the OS lists them, MTS in and out', async () => {
  const TU = await import('../js/devices/defs/seq-prophetx-tuning.js');
  const tu = def.objects.find((o) => o.key === 'tuning');
  const slot = tu.params.find((p) => p.key === 'slot');
  assert.equal(slot.options.length, 64);
  assert.deepEqual(slot.options[0], [1, '2. HrmA1-60']);
  assert.deepEqual(slot.options[63], [64, '65. Young-T WellTmp']);
  assert.equal(TU.TUNING_NAMES.length, 64);
  assert.equal(TU.EQUAL, 'Equal Temperment');
  // the OS's texts with the names loaded: the program's Scale and the global Alt. Tunings
  const scale = X.PARAMS.find((p) => p.offset === 377);
  assert.deepEqual(scale.options.slice(0, 3).map((o) => o[1]), ['Use Global', '1. Equal Temperment', '2. HrmA1-60']);
  const alt = glob.params.find((p) => p.number === 25);
  assert.deepEqual([alt.options[0][1], alt.options[64][1], alt.nrpn], ['1. Equal Temperment', '65. Young-T WellTmp', 4116]);
  // what the Prophet X keeps: tt 1-64, the name up to its first NUL; tt 0 and over 64 nothing
  const d = tu.init();
  d[0] = 64; TU.setTuningName(d, 'Test');
  d.set([0x41, 0, 0x42], 1);
  TU.setKeyPitch(d, 127, (127 << 14) | 0x2abc);
  const kept = TU.storedTuning(d);
  assert.deepEqual(Array.from(kept.subarray(1, 17)), [0x41, ...new Array(15).fill(0)]);
  assert.deepEqual(Array.from(kept.subarray(17)), Array.from(d.subarray(17)), 'every key byte, key 127\'s last too');
  assert.equal(TU.storedTuning(Uint8Array.from([0, ...d.subarray(1)])), null);
  assert.equal(TU.storedTuning(Uint8Array.from([65, ...d.subarray(1)])), null);
  // its sender's framing (device 01, checksum 0) decodes; the editor's frame is plain MTS
  const sent = TU.sentFrame(kept);
  assert.ok(TU.isTuning(sent) && def.recognise(sent) && def.isOwn(sent));
  assert.deepEqual(Array.from(tu.receive(sent)), Array.from(kept));
  assert.match(def.describe(sent), /alternative tuning 64 A/);
  const f = tu.sendAll.build(d);
  assert.ok(TU.isTuning(f) && f[5] === 64);
  assert.deepEqual(Array.from(tu.fromSyx([tu.toSyx(d)])), Array.from(d));
  assert.ok(def.isRequest(TU.tuningRequest(3)) && !def.isRequest(f));
  const items = def.libraryItems([sent]);
  assert.deepEqual([items[0].object, items[0].label], ['tuning', 'Alt tuning 64']);
  // demo mode: stored and selected in Alt. Tunings; 65 goes back to equal temperament
  const sim = def.simulate();
  sim.handle(f);
  assert.equal(sim.state.globals[25], 64);
  assert.deepEqual(Array.from(sim.state.tunings.get(64)), Array.from(kept));
  sim.handle(Uint8Array.from([...f.slice(0, 5), 65, ...f.slice(6)]));
  assert.equal(sim.state.globals[25], 0);
  // translator: same family whole (the slot the page has), others by cents
  const c = tu.toCommon(d);
  assert.equal(c.kind, 'tuning');
  const base = tu.init(); base[0] = 7;
  const back = tu.fromCommon(c, base).data;
  assert.equal(back[0], 7);
  assert.deepEqual(Array.from(back.subarray(1)), Array.from(d.subarray(1)));
  const fromCents = tu.fromCommon({ kind: 'tuning', name: 'Quarter', cents: Array.from({ length: 128 }, (_, k) => k * 50) }, null).data;
  assert.equal(TU.keyPitch(fromCents, 2), 1 << 14, 'key 2 at 100 cents');
  // the complete dump: the tunings when the user sends them (the Prophet X answers no request), optional
  const step = def.fullDump[def.fullDump.length - 1];
  assert.ok(step.optional && step.silentOk && step.expect === 64 && step.accept(sent) && !step.accept(X.playlistsFrame(X.playlistsInit())));
});

test('Prophet X factory tunings (when the file is in re/)', { skip: !fs.existsSync('re/sequential/prophetx/sounds/Alternate_Tunings_1-64.syx') }, async () => {
  const TU = await import('../js/devices/defs/seq-prophetx-tuning.js');
  const raw = [...fs.readFileSync('re/sequential/prophetx/sounds/Alternate_Tunings_1-64.syx')];
  const msgs = [];
  for (let i = 0; i < raw.length; i++) if (raw[i] === 0xf0) { const j = raw.indexOf(0xf7, i); msgs.push(raw.slice(i, j + 1)); i = j; }
  assert.equal(msgs.length, 64);
  msgs.forEach((m, i) => {
    assert.ok(TU.isTuning(m));
    const t = TU.decodeTuning(m);
    assert.equal(t.slot, i + 1);
    assert.equal(TU.tuningName(TU.storedTuning(t.data)), TU.TUNING_NAMES[i]);
    assert.deepEqual(TU.sentFrame(TU.storedTuning(t.data)).slice(0, 6), m.slice(0, 6), 'the Prophet X\'s own framing');
  });
});

test('Prophet X: instrument lists and names', () => {
  const d = X.initProgram();
  d[34] = 0; d[36] = 12; d[35] = 1;
  const inst = k('a35');
  const opts = inst.dynamic(d).options;
  assert.equal(opts[0][1], '1. -----');
  assert.match(opts[1][1], /^02\. /);
  d[37] = 65;
  k('a36').set(d, 3);
  assert.equal(d[37], 0, 'a new instrument clears the name for the Prophet X to fill in');
  assert.ok(Array.isArray(inst.send(1, { channel: 0 }, d)[0]), 'sent as the edit buffer');
  // the 69 reply: counts then 64-byte records
  const counts = Array.from({ length: 65 * 17 }, (_, i) => (i === 3 ? 3 : 1));
  const rec = (s) => [...Array.from(s.padEnd(22), (c) => c.charCodeAt(0)), ...Array(22).fill(32), 1, 2, ...Array(18).fill(0)];
  const raw = [0xf0, 1, 0x30, 0x69, ...counts.flatMap((n) => [n >> 7, n & 127]), ...rec('1. -----'), ...rec('02. Test One'), ...rec('03. Test Two'), 0xf7];
  const names = X.decodeNames(raw);
  assert.deepEqual(names.get('0:3').map((e) => e[0]), ['Test One', 'Test Two']);
});

test('Prophet X: the load (format upgrade, keyboard, step 1, Voices, edit layer)', () => {
  // a format 2 program (as 487 of the 512 factory programs): Stretch Tune + 36, mod destinations past 10 and 36 + 2 each,
  // effect types past 7 + 1, Sample Vel (old On 1 -> On 0, old Off -> the loaded record's layers), names cleared, format 7
  const d = X.initProgram();
  d[X.VERSION_AT] = 2; d[57] = 50; d[332] = 11; d[333] = 40; d[183] = 8; d[28] = 0; d[93] = 1; d[37] = 65;
  const t = X.readProgram(Uint8Array.from(d));
  assert.deepEqual([t[57], t[332], t[333], t[183], t[28], t[93], t[37], t[X.VERSION_AT], t[2048 + X.VERSION_AT]], [86, 13, 44, 9, 5, 0, 0, 7, 7]);
  // the records the Prophet X holds are the program loaded before's (an OS slip): layer A instrument 1 with 3 layers
  const L = [X.wordsOf(d, 0), X.wordsOf(d, 1)];
  X.upgradeLayers(L, [3, 1, 1, 2]);
  assert.deepEqual([L[0][28], L[1][28], L[0][93]], [3, 3, 0]);
  // format 0: the instrument numbers of type 2 through the OS's table; format 1: type 14's 14 and 15 swapped (layer A)
  const f0 = [new Uint16Array(X.COUNT), new Uint16Array(X.COUNT)];
  f0[0][36] = 2; f0[0][35] = 1; f0[0][101] = 14; f0[0][100] = 15; f0[1][101] = 14; f0[1][100] = 15;
  X.upgradeLayers(f0);
  assert.deepEqual([f0[0][35], f0[0][100], f0[1][100]], [RENUMBER[2][1], 14, 15]);
  // the keyboard: stored on the XL, loaded on an X -> layer A's Velocity Curve and layer B's Pressure Curve reset
  const k = X.initProgram(); k[X.MODEL_AT] = 1; k[375] = 4; k[2048 + 376] = 3; k[376] = 2;
  const kt = X.takeEdit(Uint8Array.from(k), X.initProgram(), { xl: 0 });
  assert.deepEqual([kt[375], kt[2048 + 376], kt[376]], [0, 0, 2]);
  assert.equal(X.storeProgram(Uint8Array.from(k), { xl: 0 })[X.MODEL_AT], 0, 'the store writes the unit\'s keyboard');
  // a program change: step 1's tie cleared and step 1 in use; Voices over its maximum -> the maximum, layer B's follows
  const s = X.storeProgram(X.initProgram()); s[439] |= 0x80; s[503] &= 0x7f; s[408] = 9; s[2048 + 408] = 0;
  const lt = X.loadProgram(Uint8Array.from(s), { prev: X.initProgram() });
  assert.deepEqual([lt[439] >> 7, lt[503] >> 7, lt[408], lt[2048 + 408]], [0, 1, 2, 2]);
  // the edit layer: Both without A/B Mode keeps the panel's layer
  const e = X.initProgram(); e[X.EDIT_LAYER_AT] = 2;
  assert.equal(X.loadProgram(X.storeProgram(Uint8Array.from(e)), { panel: 1 })[X.EDIT_LAYER_AT], 1);
  e[407] = 1;
  assert.equal(X.loadProgram(X.storeProgram(Uint8Array.from(e)), { panel: 1 })[X.EDIT_LAYER_AT], 2);
});

test('Prophet X: the instrument checks with a library, and the 69 reply', () => {
  // a library: bank 1 type 3 holds "Alpha" (2 layers, looped), "Beta" (4 layers)
  const names = { '1:3': [['Alpha', 2, 1], ['Beta', 4, 0]] };
  const n16 = (t) => t.padEnd(16).slice(0, 16);
  const lib = {
    name: (b, t, n) => { const e = names[`${b}:${t}`]?.[n - 1]; return e ? n16(e[0]) : null; },
    record: (b, t, n) => { if (!n) return { layers: 5, loop: 0 }; const e = names[`${b}:${t}`]?.[n - 1]; return e ? { layers: e[1], loop: e[2] } : null; },
    find: (codes) => { const t = String.fromCharCode(...codes); for (const [k, l] of Object.entries(names)) { const i = l.findIndex((e) => n16(e[0]) === t); if (i >= 0) { const [b, ty] = k.split(':').map(Number); return [b, ty, i + 1]; } } return null; },
    count: (b, t) => (names[`${b}:${t}`]?.length ?? 0) + 1,
  };
  const w = new Uint16Array(X.COUNT);
  // an empty name takes the library's
  w[34] = 1; w[36] = 3; w[35] = 2;
  X.instrumentCheck(w, 0, lib);
  assert.equal(String.fromCharCode(...w.subarray(37, 53)).trim(), 'Beta');
  // another instrument's name: moved there; Loop on from the instrument, Loop Center into Start-End, Sample Vel at most the
  // record before (5: "1. -----")
  w.fill(0); w[34] = 1; w[36] = 3; w[35] = 2; Array.from(n16('Alpha')).forEach((c, i) => { w[37 + i] = c.charCodeAt(0); });
  w[7] = 100; w[9] = 500; w[15] = 900; w[28] = 9;
  const rec = [5, 5, 5, 5];
  X.instrumentCheck(w, 0, lib, rec, 0);
  assert.deepEqual([w[35], w[5], w[15], w[17], w[28], rec[0]], [1, 1, 500, 1, 5, 2]);
  // an empty slot: no instrument, no name
  w.fill(0); w[34] = 1; w[36] = 3; w[35] = 7;
  X.instrumentCheck(w, 0, lib);
  assert.deepEqual([w[34], w[35], w[36], w[37]], [0, 0, 0, 0]);
  // the 69 reply: whole only with every record its counts announce (over the MIDI port the Prophet X cuts it short)
  const counts = Array.from({ length: 65 * 17 }, (_, i) => (i === 3 ? 3 : 1));
  const r64 = (s, layers, loop) => [...Array.from(s.padEnd(22), (c) => c.charCodeAt(0)), ...Array.from('Set'.padEnd(22), (c) => c.charCodeAt(0)), loop, layers, ...Array(18).fill(0)];
  const raw = [0xf0, 1, 0x30, 0x69, ...counts.flatMap((n) => [n >> 7, n & 127]), ...r64('1. -----', 5, 0), ...r64('02. Test One', 3, 1), ...r64('03. Test Two', 1, 0), 0xf7];
  assert.ok(X.namesComplete(raw));
  assert.ok(!X.namesComplete(raw.slice(0, -65).concat([0xf7])));
  assert.deepEqual(X.decodeNames(raw).get('0:3'), [['Test One', 'Set', 3, 1], ['Test Two', 'Set', 1, 0]]);
  assert.equal(X.loadNames(X.decodeNames(raw)), 2);
  const d = X.initProgram(); d[34] = 0; d[36] = 3; d[35] = 1;
  assert.match(k('a35').dynamic(d).options[1][1], /Test One/, 'the names read replace the editor\'s factory list');
  X.loadNames(new Map());
  const act = prog.actions.find((a) => /instrument names/i.test(a.label));
  assert.ok(act && act.needs === 'reply');
  // demo mode answers 68 with the factory lists, laid out as the OS's sender does
  const reply = def.simulate().handle(X.requestNames())[0];
  assert.ok(X.namesComplete(reply));
  assert.equal(X.decodeNames(reply).get('0:1')[0][0], FACTORY[1][0][0]);
});

test('Prophet X panel controls: edit layer, play, stop and transpose the poly sequence', async () => {
  const nrpns = (m) => { const f = m.flat(Infinity); return Array.from({ length: f.length / 12 }, (_, i) => f.slice(12 * i, 12 * i + 12)).map((x) => [(x[2] << 7) | x[5], (x[8] << 7) | x[11]]); };
  const page = (data, answers) => { const log = { sent: [], data: null }; return { log, data, ctx: { channel: 0 }, form: async () => answers, send: (m) => log.sent.push(m), setData: (d) => { log.data = d; } }; };
  const act = (label) => prog.actions.find((a) => a.label === label);
  assert.deepEqual(nrpns(k('a374').send(2, { channel: 0 })), [[4190, 2]]);
  assert.deepEqual(k('a407').options.map((o) => o[1]), ['Off', 'Split', 'Stack']);
  for (const [mode, left] of [[0, [0, 1]], [1, [0, 1]], [2, [0, 0]]]) { // the arpeggiator goes off in each layer that plays
    const d = X.initProgram(); d[388] = 1; d[X.LAYER + 388] = 1; d[407] = mode;
    const api = page(d);
    await act('Play sequence').run(api);
    assert.deepEqual(nrpns(api.log.sent), [[4188, 1]]);
    assert.deepEqual([api.log.data[388], api.log.data[X.LAYER + 388]], left);
  }
  const off = page(X.initProgram());
  await act('Play sequence').run(off); await act('Stop sequence').run(off);
  assert.deepEqual([nrpns(off.log.sent), off.log.data], [[[4188, 1], [4188, 0]], null]);
  for (const [by, value] of [['-24', 36], ['0', 60], ['24', 84]]) { const api = page(X.initProgram(), { by }); await act('Transpose sequence').run(api); assert.deepEqual(nrpns(api.log.sent), [[4189, value]]); }
  const no = page(X.initProgram(), null); await act('Transpose sequence').run(no); assert.deepEqual(no.log.sent, []);
});

test('Prophet X: the bytes named from the code', () => {
  assert.equal(k('a60').label, 'Delay');
  assert.equal(k('a130').format(60), '-4');
  assert.equal(k('a163').format(70), '+6');
  assert.deepEqual(k('a378').options.map((o) => o[1]), ['Prophet X', 'Prophet XL']);
  assert.ok(k('a378').readOnly && k('a410').readOnly);
  assert.deepEqual(k('a374').options.map((o) => o[1]), ['A', 'B', 'A+B']);
  assert.equal(k('b374'), undefined, 'the saved edit layer is layer A\'s');
  assert.deepEqual(k('a398').options.map((o) => o[1]), ['Off', 'On']);
  for (const [p, , , why] of KEPT) assert.ok(/never read|shows nothing/.test(why), `kept ${p}: ${why.slice(0, 40)}`);
  // Loop Size stops at 1 (the setter's limit)
  const d = X.initProgram();
  k('a11').set(d, 0);
  assert.equal(k('a11').get(d), 1);
});

test('Prophet X translator', () => {
  const d = X.initProgram();
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Basic Program A');
  const back = prog.fromCommon(c, X.initProgram());
  assert.deepEqual(Array.from(back.data), Array.from(d));
  const other = prog.fromCommon({ name: 'From elsewhere', osc: [{ wave: 'saw', semitone: 12 }], filter: { cutoff: 0.5, resonance: 0.2 }, amp: { level: 1 } }, X.initProgram());
  assert.equal(X.nameOf(other.data), 'From elsewhere');
  assert.equal(other.data[138], 2);
  assert.equal(other.data[135], 36);
  assert.ok(other.report.mapped.includes('cutoff'));
});

test('Prophet X data against the OS tables', { skip: !fs.existsSync(BIN) }, () => {
  const d = fs.readFileSync(BIN);
  let p = 1, img = null;
  while (d[p] !== 0xf7) { const kind = d[p], n = d.readUInt32BE(p + 8); if (kind === 3) img = d.subarray(p + 12, p + 12 + n); p += 12 + n + 2; }
  for (let q = 0; q < X.COUNT; q++) {
    assert.equal(img.readUInt16LE(0x47498 + 12 * q), DESCRIPTOR.max[q], `max ${q}`);
    assert.equal(img.readUInt16LE(0x47498 + 12 * q + 2), DESCRIPTOR.def[q], `default ${q}`);
    assert.equal(img.readUInt16LE(0x727c0 + 2 * q), q, `NRPN ${q}`);
  }
  assert.equal(img.subarray(0x81904, 0x81914).toString('latin1'), 'Equal Temperment', 'the built-in tuning\'s name');
  assert.equal(img.readUInt16LE(0x47234 + 12 * 25), 64, 'Alt. Tunings: 0-64');
});
