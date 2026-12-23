// Korg TRITON Le (korg-triton-le.js): the microX's editor built for its ancestor (korg-microx-def.js, TRITON_LE in
// korg-microx-model.js, the tables korg-tritonle-data.js patched from the Le's OS 1.5.1 image). What the Le has otherwise
// (family 63, program banks A-D, no Tone Adjust, 24 drum kits and 216 patterns, songs and cue lists in one sequencer
// dump, the global's audio inputs, MIDI only), checked against its OS image's tables, Korg's MIDI Implementation and the
// simulator. No TRITON Le here: nothing in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-triton-le.js';
import microx, { _test as TM } from '../js/devices/defs/korg-microx.js';
import * as M from '../js/devices/defs/korg-microx-midi.js';
import * as O from '../js/devices/defs/korg-microx-objects.js';
import * as SIM from '../js/devices/defs/korg-microx-sim.js';
import * as S from '../js/devices/defs/korg-tritonle-seq.js';
import { TRITON_LE, MICROX } from '../js/devices/defs/korg-microx-model.js';
import { libraryFor } from '../js/devices/defs/korg-microx-library.js';
import { readLePcg, writeLePcg, globalToPcg } from '../js/devices/defs/korg-tritonle-pcg.js';
import { loadDef } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-triton-le' } };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const msg = M.msgFor(TRITON_LE);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const reply = (family, member) => U([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, family, 0x00, member, 0x00, 0x05, 0x00, 0x01, 0x00, 0xf7]);
const init = (name) => SIM.initProgram(name, TRITON_LE);
const param = (P, group, label) => P.find((p) => p.group === group && p.label === label && !p.spare);

test('TRITON Le: registered, identity 63 with the Le 61 / 76 / 88 members, MIDI only', async () => {
  assert.equal(await loadDef('korg-triton-le'), def);
  assert.deepEqual(def.deviceIds, ['korg-triton-le']);
  for (const [m, name] of [[0x01, 'TRITON Le 61'], [0x0a, 'TRITON Le 76'], [0x13, 'TRITON Le 88']]) {
    assert.equal(def.identity(reply(0x63, m)), true, name);
    assert.equal(def.describeIdentity(reply(0x63, m)), `Korg ${name} (global channel 1)`);
  }
  assert.equal(def.identity(reply(0x7a, 9)), false, 'a microX is not this editor');
  assert.equal(def.identity(reply(0x7a, 1)), false, 'nor an X50 (member 01 too)');
  assert.equal(microx.identity(reply(0x63, 1)), false);
  assert.equal(def.sysex.model, 0x63);
  assert.equal(def.link({ input: 'MIDI (OCTA-CAPTURE)', output: 'MIDI (OCTA-CAPTURE)' }).key, 'din');
  assert.match(def.link({ input: 'x', output: 'x' }).note, /no USB MIDI/);
  // each model's messages are its own: the Le's family byte, and the microX's editor does not take them
  const le = U(msg.programRequest(ctx));
  assert.equal(le[3], 0x63);
  assert.equal(M.msg.programRequest(ctx)[3], 0x63, 'the shared builders follow the page\'s model (ctx.entry)');
  assert.equal(M.msg.programRequest({ deviceId: 0 })[3], 0x7a);
  assert.equal(def.recognise(le), true);
  assert.equal(microx.recognise(le), false);
  assert.equal(def.recognise(U(M.msgFor(MICROX).programRequest({ deviceId: 0 }))), false);
  assert.match(def.describe(U(msg.seqRequest(ctx))), /TRITON Le sequence data request/);
});

test('TRITON Le: its objects, banks A-D, 24 kits, 216 patterns, no Tone Adjust', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['program', 'combination', 'multi', 'cuelist', 'global', 'drumkit', 'arppattern', 'master']);
  assert.deepEqual(def.objects.map((o) => o.size), [444, 352, 3896, 220, 850, 4112, 320, 18]);
  const prog = obj('program');
  assert.deepEqual(prog.slots.banks.map(([b, l]) => `${b}${l}`), ['0A', '1B', '2C', '3D', '4G (GM)', '5g(d) (GM drums)']);
  assert.equal(prog.slots.slotLabel(4, 0), 'G001');
  assert.equal(prog.slots.names(4)[0], 'Acoustic Piano');
  assert.equal(prog.slots.names(5)[0], 'STANDARD Kit');
  assert.equal(prog.slots.writable(3), true);
  assert.equal(prog.slots.writable(4), false);
  // bank select: G = 79h, g(d) = 78h (bank 4 / 5 here)
  assert.deepEqual(M.selectMessages(ctx, 'program', 4, 3, TRITON_LE), [[0xb0, 0, 0x79], [0xb0, 0x20, 0], [0xc0, 3]]);
  assert.deepEqual(M.selectMessages(ctx, 'program', 5, 0, TRITON_LE), [[0xb0, 0, 0x78], [0xb0, 0x20, 0], [0xc0, 0]]);
  const kit = obj('drumkit');
  assert.equal(kit.slots.count, 24);
  assert.deepEqual([0, 15, 16, 23].map((i) => kit.slots.slotLabel(0, i)), ['00(INT)', '15(INT)', '16(User)', '23(User)']);
  assert.match(kit.note, /GM kits \(24-32\)/);
  const arp = obj('arppattern');
  assert.equal(arp.slots.count, 216);
  assert.deepEqual([0, 199, 200, 215].map((i) => arp.slots.slotLabel(0, i)), ['U000(INT)', 'U199(INT)', 'U200(User)', 'U215(User)']);
  assert.match(arp.note, /U000\(INT\)-U215\(User\); P000-P004 are fixed/);
  // the program's pattern list: P000: UP ... U215(User); the drum kit list 00(INT) ... 32(GM)
  const pat = param(T.PROGRAM, 'Arpeggiator', 'Pattern');
  assert.equal(pat.max, 220);
  assert.deepEqual([pat.options[0][1], pat.options[5][1], pat.options[220][1]], ['P000: UP', 'U000(INT)', 'U215(User)']);
  const osc1 = T.PROGRAM.find((p) => p.offset === 0x86 && p.label === 'High Multisample');
  const d = init('Drums');
  d[0x6c] = (d[0x6c] & ~3) | 2;
  const dyn = osc1.dynamic(d, ctx);
  assert.equal(dyn.label, 'Drum Kit');
  assert.equal(dyn.max, 32);
  assert.deepEqual([dyn.options[0][1], dyn.options[16][1], dyn.options[24][1], dyn.options[32][1]], ['00(INT)', '16(User)', '24(GM)', '32(GM)']);
  // no Tone Adjust: the combination is 352 bytes and its timbres the microX's without it
  assert.ok(!T.COMBI.some((p) => p.group === 'Tone Adjust'));
  assert.ok(TM.COMBI.some((p) => p.group === 'Tone Adjust'));
  assert.ok(T.COMBI.every((p) => p.offset == null || p.fx || p.offset < 352), 'every combination value inside its 352 bytes');
  assert.equal(def.objects.some((o) => o.key === 'setup'), false, 'no external control sets');
  assert.equal(def.unitName, 'TRITON Le');
  assert.match(def.coverage, /^Edits every TRITON Le object over MIDI/);
});

test('TRITON Le: the texts its pages show (its OS image)', () => {
  const text = (p, v) => p.options?.find((o) => o[0] === v)?.[1] ?? p.format?.(v);
  // the bank's byte is an id: ROM 0, RAM 1, the Le 88's Piano board its own (on the board: OS 0x00501290 and 0x00484110)
  const bank = T.PROGRAM.find((p) => p.label === 'High MS Bank' && p.offset === 136);
  assert.deepEqual(bank.options.slice(0, 3), [[0, 'ROM'], [1, 'RAM'], [2, 'Piano board (id 2)']]);
  const piano = init('PNO');
  piano[136] = 9;
  assert.equal(readParam(piano, bank), 9);
  assert.equal(bank.options.find(([v]) => v === 9)[1], 'Piano board (id 9)');
  assert.equal(T.PROGRAM.find((p) => p.offset === 0x86 && p.label === 'High Multisample').dynamic(piano, ctx).format(3), 'Piano board (id 9) 003');
  const ms = T.PROGRAM.find((p) => p.offset === 0x86 && p.label === 'High Multisample');
  const d = init('RAM');
  d[136] = 1;
  const ram = ms.dynamic(d, ctx);
  assert.equal(ram.max, 999);
  assert.equal(ram.format(7), 'RAM 007');
  d[136] = 0;
  assert.equal(ms.dynamic(d, ctx).options.length, 425, 'its 425 ROM multisamples');
  assert.equal(TRITON_LE.multisamples.length, 425);
  assert.equal(TRITON_LE.drumsamples.length, 413);
  // the initial program: GM program 1 from the Le's own table
  assert.equal(TRITON_LE.multisamples[readParam(init(), ms)], 'A.Piano');
  // the arpeggio pattern test setup: group 39, the first 14 of the microX's
  const test1 = obj('arppattern').params.filter((p) => p.test !== undefined);
  assert.equal(test1.length, 14);
  assert.deepEqual(test1[0].send(5, ctx).slice(-1)[0].slice(4, 9), [0x41, 6, 0, 0x39, 0]);
  // the global's audio inputs (dump 840-849) and no microX-only keys
  const labels = T.GLOBAL.map((p) => `${p.group}|${p.label}`);
  for (const l of ['Input1 Level', 'Input2 Pan', 'Input1 Send1', 'Input2 BUS Select']) assert.ok(T.GLOBAL.some((p) => p.label.includes(l.split(' ')[0]) && p.label.includes(l.split(' ')[1])), l);
  assert.ok(!labels.some((l) => /Multi Mode|Page Menu Style|OCTAVE keys/.test(l)));
  assert.ok(!T.GLOBAL.some((p) => p.label === 'Memory Protect Ext. Control'));
  assert.ok(T.GLOBAL.some((p) => p.label === 'Memory Protect Song'));
});

test('TRITON Le: the short mode data (42) fills the read-only global values', () => {
  const ram = (label) => T.GLOBAL.find((p) => p.label === label && p.group === 'On the unit only (read only)');
  M.noteModeData(U([0xf0, 0x42, 0x30, 0x63, 0x42, 4, 0, 0x08 | 1, 0x05, 0, 0xf7]));
  assert.equal(M.unit.mode, 4);
  assert.equal(ram('Note Receive').dynamic(null, ctx).format(), 'Even'.replace('Even', 'Odd'));
  assert.equal(ram('MIDI Clock').dynamic(null, ctx).format(), 'External');
  assert.equal(ram('Memory Protect Program').dynamic(null, ctx).format(), 'On');
  assert.equal(ram('Memory Protect Combination').dynamic(null, ctx).format(), 'Off');
  assert.equal(ram('Memory Protect Song').dynamic(null, ctx).format(), 'On');
  assert.match(ram('Local Control On').dynamic(null, ctx).format(), /not reported/);
  M.noteModeData(U([0xf0, 0x42, 0x30, 0x63, 0x42, 0, 0, 2, 0, 0, 0xf7]));
  assert.equal(ram('Note Receive').dynamic(null, ctx).format(), 'All');
  assert.equal(ram('MIDI Clock').dynamic(null, ctx).format(), 'Internal');
  assert.match(def.describe(U([0xf0, 0x42, 0x30, 0x63, 0x42, 4, 0, 0, 0, 0, 0xf7])), /mode data \(Sequencer\)/);
  M.unit.mode = null;
});

test('TRITON Le: the simulator answers as its MIDI Implementation says', () => {
  const sim = def.simulate();
  for (const m of [M.msgFor(MICROX).multiRequest(ctx), msg.multiRequest(ctx), msg.writeMulti(ctx, 0), msg.extRequest(ctx, 0, 0), msg.multi(ctx, new Uint8Array(1220))]) {
    const r = sim.handle(U(m));
    if (m[3] === 0x7a) assert.equal(r, null, 'another family is not answered');
    else assert.equal(r[0][4], 0x26, `${M.describe(U(m))}: function not registered`);
  }
  assert.equal(answer(sim, msg.programsRequest(ctx, 1, 4, 0)), 0x24, 'no bank E');
  const progs = sim.handle(U(msg.programsRequest(ctx, 0, 0, 0)))[0];
  assert.equal(M.dumpData(U(progs)).length, 512 * 444);
  assert.equal(progs[5], 0);
  const combis = sim.handle(U(msg.combisRequest(ctx, 0, 0, 0)))[0];
  assert.equal(M.dumpData(U(combis)).length, 384 * 352);
  const seq = U(sim.handle(U(msg.seqRequest(ctx)))[0]);
  assert.equal(seq[4], 0x48);
  const image = M.dumpData(seq);
  assert.equal(image.length, S.HEAD + M.seqSizeOf(seq));
  assert.deepEqual(S.validSongs(image), [0, 1, 5]);
  assert.deepEqual(S.songNames(image).map(([n, s]) => `${n}:${s}`), ['0:Song 000', '1:Song 001', '5:Song 005']);
  const all = U(sim.handle(U(msg.allDataRequest(ctx)))[0]);
  assert.deepEqual(Array.from(all.slice(4, 7)), [0x50, 0, 0]);
  assert.equal(M.dumpData(all).length, libraryFor(TRITON_LE).ALL_SIZE + S.HEAD + M.seqSizeOf(all));
  assert.equal(libraryFor(TRITON_LE).ALL_SIZE, 850 + 24 * 4112 + 216 * 320 + 384 * 352 + 512 * 444);
  // writes and refusals (*21 / *22)
  assert.equal(answer(sim, msg.mode(ctx, 2)), 0x23);
  assert.equal(answer(sim, msg.program(ctx, init('Into D'))), 0x23);
  assert.equal(answer(sim, msg.writeProgram(ctx, 3, 127)), 0x21);
  assert.equal(O.nameOf(sim.programs[3 * 128 + 127]), 'Into D');
  assert.equal(answer(sim, msg.writeProgram(ctx, 4, 0)), 0x22);
  assert.equal(answer(sim, msg.kitsRequest(ctx, 1, 24)), 0x24, 'kits 0-23');
  assert.equal(answer(sim, msg.arpsRequest(ctx, 1, 216)), 0x24, 'patterns 0-215');
});

test('TRITON Le: the Song page edits the current song; the whole song goes in the sequencer dump', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const song = obj('multi');
  const d = await song.fetch(api);
  assert.equal(d.length, 3896);
  assert.equal(O.nameOf(d), 'Song 000');
  // a change in Sequencer mode: the 41 goes to the current song's record
  const tempo = T.MULTI.find((p) => p.label === 'Tempo' && p.section === 'Song');
  assert.equal(tempo.offset, 581);
  const vol = T.MULTI.find((p) => p.section === 't2' && p.label === 'Volume');
  const e = Uint8Array.from(d);
  writeParam(e, vol, 77);
  const out = song.sendParam(vol, 77, e, { ...ctx, data: { multi: e } });
  assert.deepEqual(out.map((m) => m[4]), [0x4e, 0x41], 'in step: the mode and the change, not the sequencer memory');
  for (const m of out) assert.equal(answer(sim, m), 0x23, M.describe(U(m)));
  assert.equal(readParam(S.songRecord(sim.state.seq, 0), vol), 77);
  // the song's own values (no parameter change): the sequencer memory read from the unit, then written with the song
  writeParam(e, tempo, 133);
  assert.equal(song.sendParam(tempo, 133, e, { ...ctx, data: { multi: e } }), null, 'nothing at once: the memory is read first');
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.equal(S.songRecord(sim.state.seq, 0)[581], 133);
  assert.deepEqual(S.validSongs(sim.state.seq), [0, 1, 5], 'the other songs kept');
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 5)), 'Song 005');
  // names: the song, a track, a pattern
  const named = song.nameField[18].set(e, 'Groove A');
  assert.equal(song.nameField[18].card, 'Pattern U01');
  for (const m of song.nameField[18].send(named, ctx) || []) answer(sim, m);
  await T.seqIdle();
  assert.equal(String.fromCharCode(...S.songRecord(sim.state.seq, 0).subarray(940, 948)), 'Groove A');
  // slots: the valid songs' names from one dump, Edit opens one, Store puts the page over another
  const names = [];
  await song.slots.scanBank(api, 0, (i, n) => names.push(`${i}:${n}`));
  assert.deepEqual(names, ['0:Song 000', '1:Song 001', '5:Song 005']);
  const s5 = await song.slots.fetch(api, 0, 5);
  assert.equal(O.nameOf(s5), 'Song 005');
  await assert.rejects(song.slots.fetch(api, 0, 2), /S002 is empty/);
  const into = Uint8Array.from(s5);
  into.set([...'Stored Song     '].map((c) => c.charCodeAt(0)));
  assert.match(song.slots.storeQuestion(0, 1), /read from it first and goes back with only S001 changed/);
  for (const m of song.slots.store(0, 1, ctx, into)) assert.equal(answer(sim, m), 0x23);
  await T.seqIdle();
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 1)), 'Stored Song');
  assert.equal(S.currentSong(sim.state.seq), 1);
  assert.equal(T.seq.song, 1, 'the page holds S001 now');
  const kept = Uint8Array.from(sim.state.seq);
  song.slots.store(0, 7, ctx, into);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, false);
  assert.match(T.seqJob.last.text, /S007 is not a song/);
  assert.deepEqual(sim.state.seq, kept, 'nothing written');
  assert.deepEqual(song.slots.recall(0, 5, ctx).slice(-1), [[0xf3, 5]]);
  // a 48 from the unit moves the page
  const moved = song.receive(U(sim.handle(U(msg.seqRequest(ctx)))[0]), e, ctx);
  assert.equal(O.nameOf(moved), 'Stored Song');
  // the Song page's own cards: control, metronome, play / mute, INT / EXT, loops, patterns, RPPR
  const sec = new Set(T.MULTI.filter((p) => !p.spare).map((p) => `${p.section}|${p.group}`));
  for (const g of ['Song|Song', 'Song|Metronome', 'Song|Play / Mute', 'Song|INT / EXT', 'Song|Track 16 Play Loop', 'Patterns|Pattern U99', 'RPPR|RPPR C#2', 'RPPR|RPPR C8']) assert.ok(sec.has(g), g);
  assert.ok(T.MULTI.filter((p) => /Event Address/.test(p.label)).every((p) => p.hidden && p.readOnly));
});

test('TRITON Le: the song values as the OS shows them, its new song and cue list, INT / EXT in step', async () => {
  // each text traced to the OS 1.5.1 display routine (re/korg/triton/tools/le_seqtexts.py, checked by the generator)
  const P = T.MULTI;
  const text = (group, label, v) => { const p = param(P, group, label); return p.options ? p.options.find(([x]) => x === v)?.[1] : p.format(v); };
  assert.equal(text('Song', 'Track Select', 0), 'T01');
  assert.equal(text('Song', 'Track Select', 16), 'Master Track');
  assert.equal(text('Song', 'Meter', 19), '4/4');
  assert.equal(text('Song', 'Meter', 63), '16/16');
  assert.equal(text('Song', 'Tempo Mode', 1), 'Manu');
  assert.equal(text('Metronome', 'BUS Select', 7), '1/2');
  assert.equal(text('Metronome', 'Level', 5), '005');
  assert.equal(text('Track 3 Play Loop', 'Loop Start Meas', 0), '001');
  assert.equal(text('Track 3 Play Loop', 'Loop End Meas', 998), '999');
  assert.equal(param(P, 'Track 3 Play Loop', 'Loop End Meas').bits, 10);
  assert.equal(text('Pattern U07', 'Length', 4), '04');
  assert.equal(text('RPPR C#2', 'Sync', 2), 'Measure');
  assert.equal(text('RPPR C#2', 'Mode', 2), 'Endless');
  assert.equal(text('RPPR C#2', 'Shift', 0), '+00');
  assert.equal(text('RPPR C#2', 'Track', 15), 'T16');
  // RPPR assigns C#2-C8: the other keys are kept, not shown; a key's shutdown bit is never shown
  assert.ok(P.filter((p) => p.group === 'RPPR C2' || p.group === 'RPPR C#8').every((p) => p.hidden));
  assert.ok(P.filter((p) => p.group === 'RPPR C#2').every((p) => !!p.hidden === (p.label === 'Shutdown Key')));
  // the pattern: U00-U99 named in the song, P00-P149 the presets
  const pat = param(P, 'RPPR C#2', 'Pattern');
  assert.deepEqual([pat.options[0][1], pat.options[100][1], pat.options[249][1]], ['U00', 'P00: Pop&Balad 1/Std', 'P149: Bigbeat14/Tricky']);
  const song = SIM.initSong('Song X', TRITON_LE);
  assert.equal(O.nameOf(song), 'Song X');
  song.set([...'Groove A'.padEnd(16)].map((c) => c.charCodeAt(0)), 916 + 24 * 3);
  assert.equal(pat.dynamic(song).options[3][1], 'U03: Groove A');
  // the OS's new song (0x00577BDC): metronome 127, L/R, precount 2; tempo 120 Manual; tracks BTH; C-1 to C2 the RPPR
  // shutdown keys
  assert.deepEqual(Array.from(song.subarray(580, 586)), [19, 120, 127, 0, 2, 1]);
  assert.equal(String.fromCharCode(...song.subarray(588, 596)), 'TRACK 01');
  assert.equal(O.nameOf(song.subarray(916)), 'PATTERN 00');
  assert.deepEqual(Array.from(song.subarray(3384 + 4 * 36, 3384 + 4 * 38)), [0, 0x10, 0x21, 0, 0, 0x10, 0x01, 0]);
  assert.equal(readParam(song, param(P, 'RPPR C2', 'Shutdown Key')), 1);
  assert.equal((song[130] >> 5) & 7, 2, 'BTH');
  assert.deepEqual(Array.from(song.subarray(3316, 3320)), [0, 0, 0, 0]);
  // INT / EXT follow each track's Status (the OS's setter 0x00576CD0): INT, Off, BTH, EXT, EX2
  const r = Uint8Array.from(song);
  [0, 1, 2, 3, 4].forEach((st, t) => { r[130 + 28 * t] = (r[130 + 28 * t] & 0x1f) | (st << 5); });
  r[130 + 28 * 9] = (r[130 + 28 * 9] & 0x1f) | (1 << 5);
  const routed = S.withRouting(r);
  assert.deepEqual(Array.from(routed.subarray(3316, 3320)), [0x02, 0b00011010, 0x02, 0b00000011]);
  // a Status change on the unit (41) does the same in the simulator; Send puts the routing in step as well
  const sim = def.simulate();
  const api = fakeApi(sim);
  const page = obj('multi');
  const d = await page.fetch(api);
  const status = param(page.params, 'Status', 'Status') || page.params.find((p) => p.section === 't0' && p.label === 'Status');
  const e = Uint8Array.from(d);
  writeParam(e, status, 1);
  for (const m of page.sendParam(status, 1, e, { ...ctx, data: { multi: e } })) assert.equal(answer(sim, m), 0x23);
  const rec = S.songRecord(sim.state.seq, 0);
  assert.equal(rec[3317] & 1, 1);
  assert.equal(rec[3319] & 1, 1);
  for (const m of page.sendAll.build(e, ctx)) answer(sim, m);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.equal(S.songRecord(sim.state.seq, 0)[3317] & 1, 1);
  // a new cue list as the OS makes one (0x00573EC0)
  const c = S.initCue(3);
  assert.equal(O.nameOf(c), 'NEW CUELIST 03');
  assert.deepEqual(Array.from(c.subarray(16, 22)), [120, 1, 0, 0, 0xff, 0]);
});

test('TRITON Le: every whole sequencer write reads the memory first (Branch Library sends, changes on the unit, no reply)', async () => {
  const named = (n, name) => ({ n, record: SIM.initSong(name, TRITON_LE), events: Uint8Array.from({ length: 24 + 8 * n }, (_, i) => (i * 7 + n) & 255) });
  // (a) a Branch Library send of the sequencer memory, then Store from the page: the songs sent stay
  const sim = def.simulate();
  const api = fakeApi(sim);
  const song = obj('multi');
  const d = await song.fetch(api);
  const stale = Uint8Array.from(T.seq.image);
  const sent = S.buildSeq([named(0, 'Sent 000'), named(2, 'Sent 002'), named(9, 'Sent 009')], { current: 2 });
  const msgs = [U(msg.seq(ctx, sent, S.seqSize(sent)))];
  const q = def.sendQuestion(msgs, ctx);
  assert.match(q.text, /replaces the TRITON Le's whole sequencer memory/);
  assert.match(def.sendQuestion([U(msg.mode(ctx, 4))], ctx) ?? '', /^$/, 'no question for a mode change');
  for (const m of msgs) {
    const wait = def.awaitOnSend(m, ctx);
    assert.equal(wait.ok(U(sim.handle(m).find((x) => x[0] === 0xf0))), true);
  }
  assert.deepEqual(S.songNames(sim.state.seq), [[0, 'Sent 000'], [2, 'Sent 002'], [9, 'Sent 009']]);
  assert.deepEqual(T.seq.image, sent, 'the pages\' copy follows what the unit took');
  T.seq.image = stale; // and even with the copy as it was before the send, Store keeps the songs sent
  const page = Uint8Array.from(d);
  page.set([...'From the page   '].map((c) => c.charCodeAt(0)));
  for (const m of song.slots.store(0, 2, ctx, page)) answer(sim, m);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.deepEqual(S.songNames(sim.state.seq), [[0, 'Sent 000'], [2, 'From the page'], [9, 'Sent 009']]);
  assert.deepEqual(S.songRecord(sim.state.seq, 9), S.songRecord(sent, 9));
  assert.deepEqual(T.seq.image, sim.state.seq, 'the copy is what was written');
  // (b) a song changed on the unit behind the page's back stays when the page sends its song
  const behind = S.songRecord(sim.state.seq, 9);
  behind.set([...'Changed on unit '].map((c) => c.charCodeAt(0)));
  sim.state.seq = S.withSong(sim.state.seq, 9, behind);
  const mine = Uint8Array.from(S.songRecord(sim.state.seq, 2));
  mine[581] = 99; // tempo
  assert.match(song.sendAll.question(mine, ctx), /S002/);
  for (const m of song.sendAll.build(mine, { ...ctx, data: { multi: mine } })) answer(sim, m);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 9)), 'Changed on unit');
  assert.equal(S.songRecord(sim.state.seq, 2)[581], 99);
  assert.equal(S.currentSong(sim.state.seq), 2);
  // ... and a cue list written from its page keeps it too
  behind.set([...'Changed again   '].map((c) => c.charCodeAt(0)));
  sim.state.seq = S.withSong(sim.state.seq, 9, behind);
  O.cueState.list = 6;
  const cue = Uint8Array.from(S.initCue(6));
  cue[20] = 9; cue[21] = 0x81;
  for (const m of obj('cuelist').sendAll.build(cue, ctx)) answer(sim, m);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 9)), 'Changed again');
  assert.deepEqual(Array.from(S.cueList(sim.state.seq, 6).subarray(20, 22)), [9, 0x81]);
  O.cueState.list = 0;
  // changes made while a write runs join it: the last page goes, read first
  const many = Uint8Array.from(S.songRecord(sim.state.seq, 2));
  const tempo = T.MULTI.find((p) => p.label === 'Tempo' && p.section === 'Song');
  for (const v of [100, 101, 102]) { writeParam(many, tempo, v); song.sendParam(tempo, v, many, { ...ctx, data: { multi: many } }); }
  await T.seqIdle();
  assert.equal(S.songRecord(sim.state.seq, 2)[581], 102);
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 9)), 'Changed again');
  // (c) the read fails: nothing is written
  const sent48 = [];
  let mute = false;
  const shy = fakeApi(sim);
  const ask = shy.g.client.request;
  shy.g.client.request = async (bytes, o) => {
    if (bytes[4] === 0x48) sent48.push(bytes);
    if (mute && bytes[4] === 0x18) throw new Error('no reply');
    return ask(bytes, o);
  };
  await song.fetch(shy);
  mute = true;
  const before = Uint8Array.from(sim.state.seq);
  const other = Uint8Array.from(many);
  writeParam(other, tempo, 77);
  for (const m of song.sendAll.build(other, { ...ctx, data: { multi: other } })) answer(sim, m);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, false);
  assert.match(T.seqJob.last.text, /Nothing was written: the TRITON Le's sequencer memory could not be read first/);
  assert.equal(sent48.length, 0, 'no 48 went');
  assert.deepEqual(sim.state.seq, before);
  song.slots.store(0, 2, ctx, other);
  O.cueState.list = 1;
  obj('cuelist').sendAll.build(cue, ctx);
  O.cueState.list = 0;
  await T.seqIdle();
  assert.equal(sent48.length, 0, 'neither a Store nor a cue list');
  assert.deepEqual(sim.state.seq, before);
  mute = false;
  // the .SNG send says it replaces the whole memory
  const file = def.files.find((x) => x.kind === 'korg-sng');
  let asked = '';
  const fileApi = { ...fakeApi(sim), confirm: async (_t, text) => { asked = text; return false; }, toast() {} };
  await file.actions[1].run(fileApi, { bytes: S.writeLeSng(sent), name: 'X.SNG' });
  assert.match(asked, /replaces the TRITON Le's whole sequencer memory .*every song and cue list on the TRITON Le now is lost/);
  await song.fetch(api);
});

test('TRITON Le: cue lists in the sequencer memory', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const cue = obj('cuelist');
  O.cueState.list = 3;
  const d = await cue.fetch(api);
  assert.equal(d.length, 220);
  assert.equal(O.nameOf(d), 'NEW CUELIST 03');
  assert.deepEqual(cue.target.options().slice(0, 1), [[0, 'C00: NEW CUELIST 00']]);
  const song1 = cue.params.find((p) => p.group === 'Step 01' && p.label === 'Song');
  const rep = cue.params.find((p) => p.group === 'Step 01' && p.label === 'Rep');
  const fx = cue.params.find((p) => p.group === 'Step 01' && p.label === 'FX');
  assert.deepEqual(song1.dynamic(d, ctx).options.slice(-2), [[0xff, 'End'], [0xfe, 'Continue to Step01']]);
  assert.equal(song1.dynamic(d, ctx).options[5][1], 'S005: Song 005');
  assert.deepEqual([rep.options[0][1], rep.options[63][1], rep.options[64][1]], ['01', '64', 'FS']);
  const e = Uint8Array.from(d);
  writeParam(e, song1, 5); writeParam(e, rep, 1); writeParam(e, fx, 1);
  for (const m of cue.sendParam(fx, 1, e, ctx) || []) assert.equal(answer(sim, m), 0x23);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  const back = S.cueList(sim.state.seq, 3);
  assert.deepEqual(Array.from(back.subarray(20, 22)), [5, 0x81]);
  assert.deepEqual(S.validSongs(sim.state.seq), [0, 1, 5]);
  O.cueState.list = 0;
});

test('TRITON Le: .SNG files as its OS writes them; open, send and save', async () => {
  // the memory re/korg/triton/work/sng_emul.py gave the OS 1.5.1's own writer (0x004328CE): it wrote these 17400 bytes
  const song = (n) => ({ n, record: SIM.initSong(`Song ${n} Test`, TRITON_LE), events: Uint8Array.from({ length: 40 + 8 * n }, (_, i) => (i * 13 + n) & 255) });
  const cue = S.initCue(4);
  [...'My Cue List'].forEach((c, i) => { cue[i] = c.charCodeAt(0); });
  cue[20] = 3; cue[21] = 0x82;
  const img = S.buildSeq([song(0), song(3), song(7)], { current: 3, cues: Array.from({ length: S.CUES }, (_, k) => (k === 4 ? cue : S.initCue(k))) });
  const f = S.writeLeSng(img);
  assert.equal(f.length, 17400);
  assert.deepEqual(Array.from(f.subarray(0, 8)), [0x4b, 0x4f, 0x52, 0x47, 0x63, 1, 0, 0]);
  assert.deepEqual(Array.from(f.subarray(0x10, 0x14)), [0, 0, 0xff, 0xff]);
  const be32 = (o) => ((f[o] << 24) | (f[o + 1] << 16) | (f[o + 2] << 8) | f[o + 3]) >>> 0;
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => be32(0x20 + 1012 + 4 * k)), [0x458, 0x1130, 0x1588, 0x428, 0x30]);
  assert.equal(O.nameOf(f.subarray(0x438)), 'Song 3 Test');
  const r = S.readLeSng(f);
  assert.deepEqual(Array.from(r.image), Array.from(img));
  assert.deepEqual(r.songs, [[0, 'Song 0 Test'], [3, 'Song 3 Test'], [7, 'Song 7 Test']]);
  assert.equal(r.cues[4], 'My Cue List 04');
  assert.equal(S.readLeSng(f.slice(0, 2000)), null, 'cut short');
  const pcg = Uint8Array.from(f); pcg[5] = 0;
  assert.equal(S.readLeSng(pcg), null, 'a PCG header');
  // the file in the library: what it holds, Open (a song into the Song page), Send (the sequencer memory replaced)
  const file = def.files.find((x) => x.kind === 'korg-sng');
  assert.match(file.identify(f, 'SET1.SNG').notes, /3 songs \(S000 Song 0 Test, S003 Song 3 Test, S007 Song 7 Test\) and 20 cue lists/);
  const sim = def.simulate();
  let opened = null;
  const api = { ...fakeApi(sim), confirm: async () => true, toast() {}, form: async () => ({ n: '7' }) };
  api.g.setObjectData = (o, d) => { opened = [o, d]; };
  await file.actions[0].run(api, { bytes: f, name: 'SET1.SNG' });
  assert.equal(opened[0], 'multi');
  assert.equal(O.nameOf(opened[1]), 'Song 7 Test');
  await file.actions[1].run(api, { bytes: f, name: 'SET1.SNG' });
  assert.deepEqual(S.songNames(sim.state.seq), r.songs);
  assert.deepEqual(Array.from(sim.state.seq.subarray(0, img.length)), Array.from(img));
  assert.equal(obj('multi').warning(), null, 'the Song page knows the memory the unit now holds');
  // Save .SNG (Song and Cue list pages): read from the unit, saved as the OS saves it
  const save = obj('cuelist').actions.find((a) => a.label === 'Save .SNG...');
  assert.equal(obj('multi').actions.includes(save), true);
  const was = URL.createObjectURL;
  let blob = null;
  URL.createObjectURL = (b) => { blob = b; return 'blob:sng'; };
  try { await save.run(api); } finally { URL.createObjectURL = was; }
  assert.deepEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), Array.from(f));
});

test('TRITON Le: Branch Library items, the complete dump, sending back', () => {
  const sim = def.simulate();
  const all = U(sim.handle(U(msg.allDataRequest(ctx)))[0]);
  const items = def.libraryItems([all], ctx);
  const count = (o) => items.filter((x) => x.object === o).length;
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'multi', 'setup'].map(count), [1, 24, 216, 384, 512, 3, 0]);
  const seqItem = items.find((x) => x.key === 'a:seq');
  assert.match(seqItem.label, /Sequencer memory \(3 songs, cue lists\)/);
  assert.equal(seqItem.msgs[0][4], 0x48);
  assert.equal(answer(sim, seqItem.msgs[0]), 0x23);
  const s5 = items.find((x) => x.key === 'a:multi:5');
  assert.equal(s5.name, 'Song 005');
  assert.equal(s5.msgs.length, 0, 'a song opens; it goes back with its sequencer memory');
  assert.equal(items.find((x) => x.label === 'Arpeggio pattern U200(User)').name, 'Pattern U200');
  const d17 = items.find((x) => x.label === 'Program D017');
  assert.equal(d17.msgs[0][3], 0x63);
  assert.equal(answer(sim, d17.msgs[0]), 0x23);
  const seq = U(sim.handle(U(msg.seqRequest(ctx)))[0]);
  assert.equal(def.libraryItems([seq], ctx).filter((x) => x.object === 'multi').length, 3);
  // the microX's messages are not the Le's
  assert.ok(def.skipOnSend(U(M.msgFor(MICROX).multiRequest({ deviceId: 0 }))) == null, 'another family: not the Le\'s (left to its own editor)');
  assert.equal(def.libraryItems([U(microx.simulate().handle(U(M.msgFor(MICROX).globalRequest({ deviceId: 0 })))[0])], ctx)[0].object, null);
  assert.equal(def.skipOnSend(all), null);
  assert.equal(def.skipOnSend(seq), null);
  assert.deepEqual(def.fullDump.map((s) => s.request), ['Mode data (mode and selections)', 'Global', 'All drum kits', 'All arpeggio patterns', 'All combinations', 'All programs', 'Sequencer memory (songs, cue lists)', 'Current program', 'Current combination']);
  for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request), s.request);
  for (const s of def.fullDump.slice(1)) {
    const r = def.requests.find((x) => x.label === s.request);
    const got = sim.handle(U(r.bytes(ctx))).filter((x) => x[0] === 0xf0);
    assert.ok(got.length && s.accept(U(got[got.length - 1])), s.request);
  }
});

test('TRITON Le: its own PCG files', () => {
  const sim = def.simulate();
  const items = [
    { object: 'program', data: init('PCG Program'), bank: 3, index: 5 },
    { object: 'combination', data: SIM.initCombi('PCG Combi', TRITON_LE), bank: 2, index: 127 },
    { object: 'drumkit', data: SIM.initKit('PCG Kit'), index: 20 },
    { object: 'arppattern', data: SIM.initArp('PCG Pattern'), index: 210 },
    { object: 'global', data: Uint8Array.from(sim.global, (x, i) => (i >= 840 ? i - 830 : x)) },
  ];
  const bytes = writeLePcg(items);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), 'KORGc');
  const res = readLePcg(bytes);
  assert.equal(res.kind, 'TRITON Le/TR');
  const find = (o, b, i) => res.items.find((x) => x.object === o && x.bank === b && x.index === i);
  assert.equal(find('program', 3, 5).name, 'PCG Program');
  assert.equal(find('combination', 2, 127).name, 'PCG Combi');
  assert.equal(find('drumkit', 0, 20).name, 'PCG Kit');
  assert.equal(find('arppattern', 0, 210).name, 'PCG Pattern');
  assert.equal(res.items.filter((x) => x.object === 'program').length, 512);
  const g = res.items.find((x) => x.object === 'global').data;
  assert.deepEqual(Array.from(g.subarray(840)), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19], 'the audio inputs at RAM 0x34E');
  assert.deepEqual(Array.from(globalToPcg(g).subarray(0x348, 0x34e)), [0, 0, 0xd1, 0x1f, 0, 0x14]);
  // the definition reads it (Head Library) and offers it
  const list = def.readFile('x.PCG', bytes);
  assert.ok(list.some((x) => x.object === 'program' && x.name === 'PCG Program'));
  assert.equal(def.files[0].label, 'TRITON Le PCG');
  assert.match(def.files[0].identify(bytes, 'x.PCG').notes, /512 programs, 384 combinations, 24 drum kits, 216 arpeggio patterns, global settings/);
  assert.equal(readLePcg(U([1, 2, 3])), null);
  assert.ok(obj('global').actions.some((a) => a.label === 'Save PCG...'));
  assert.ok(!def.objects.some((o) => (o.actions || []).some((a) => /\.X1|microX Editor|X50 Editor/.test(a.label))), 'no Korg editor files of its own');
});

test('TRITON Le: translator round trips; a microX program keeps its bytes', () => {
  const prog = obj('program');
  const p = init('Round Trip');
  const cutoff = T.P.program.find((x) => x.group === 'Filter1 Basic' && x.label === 'A Frequency');
  writeParam(p, cutoff, 33);
  const c = prog.toCommon(p);
  assert.equal(c.extra.model, 'korg-triton-le');
  assert.deepEqual(Array.from(prog.fromCommon(c, init()).data), Array.from(p));
  const r = prog.fromCommon(microx.objects[0].toCommon(SIM.initProgram('From microX')), init());
  assert.ok(r.report.approximated.some((x) => /microX program: its bytes kept/.test(x)));
  const combi = SIM.initCombi('Combi X', TRITON_LE);
  assert.deepEqual(Array.from(obj('combination').fromCommon(obj('combination').toCommon(combi), SIM.initCombi(undefined, TRITON_LE)).data), Array.from(combi));
  const song = SIM.initSong('Song X', TRITON_LE);
  assert.equal(obj('multi').toCommon(song).kind !== undefined, true);
  const kit = SIM.initKit('Kit X');
  assert.deepEqual(Array.from(obj('drumkit').fromCommon(obj('drumkit').toCommon(kit), SIM.initKit()).data), Array.from(kit));
});

test('TRITON Le: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-triton-le', title: 'Korg Triton Le', model: 'Triton Le', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  const bad = r.results.filter((x) => x.status === 'fail');
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('TRITON Le: row 78 pages, as the microX (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton Le'), 16);
});

/** A page api over the simulator: requests answered at once. */
function fakeApi(sim) {
  const client = {
    async request(bytes, { match }) {
      const out = (sim.handle(U(bytes)) || []).filter((x) => x[0] === 0xf0).map(U);
      const hit = out.find((r) => match(null, r));
      if (!hit) throw new Error('no reply');
      return { raw: hit };
    },
    s: { replyBps: 200000, timeout: 100 },
  };
  return { ctx, g: { client, def, setBusy() {} } };
}
