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
  // the Le 88's Piano multisample bank, the RAM bank's numbers (Sampling mode, EXB-SMPL: 000-999)
  const bank = T.PROGRAM.find((p) => p.label === 'High MS Bank' && p.offset === 136);
  assert.deepEqual(bank.options.map((o) => o[1]), ['ROM', 'RAM', 'Piano']);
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
  // the song's own values (no parameter change): the sequencer dump with every song in it
  writeParam(e, tempo, 133);
  const whole = song.sendParam(tempo, 133, e, { ...ctx, data: { multi: e } });
  assert.equal(whole.length, 1);
  assert.equal(whole[0][4], 0x48);
  assert.equal(answer(sim, whole[0]), 0x23);
  assert.equal(S.songRecord(sim.state.seq, 0)[581], 133);
  assert.deepEqual(S.validSongs(sim.state.seq), [0, 1, 5], 'the other songs kept');
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 5)), 'Song 005');
  // names: the song, a track, a pattern
  const named = song.nameField[18].set(e, 'Groove A');
  assert.equal(song.nameField[18].card, 'Pattern U01');
  for (const m of song.nameField[18].send(named, ctx)) answer(sim, m);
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
  for (const m of song.slots.store(0, 1, ctx, into)) assert.equal(answer(sim, m), 0x23);
  assert.equal(O.nameOf(S.songRecord(sim.state.seq, 1)), 'Stored Song');
  assert.equal(S.currentSong(sim.state.seq), 1);
  assert.throws(() => song.slots.store(0, 7, ctx, into), /S007 is not a song/);
  assert.deepEqual(song.slots.recall(0, 5, ctx).slice(-1), [[0xf3, 5]]);
  // a 48 from the unit moves the page
  const moved = song.receive(U(sim.handle(U(msg.seqRequest(ctx)))[0]), e, ctx);
  assert.equal(O.nameOf(moved), 'Stored Song');
  // the Song page's own cards: control, metronome, play / mute, INT / EXT, loops, patterns, RPPR
  const sec = new Set(T.MULTI.filter((p) => !p.spare).map((p) => `${p.section}|${p.group}`));
  for (const g of ['Song|Song', 'Song|Metronome', 'Song|Play / Mute', 'Song|INT / EXT', 'Song|Track 16 Play Loop', 'Patterns|Pattern U99', 'RPPR|RPPR G9']) assert.ok(sec.has(g), g);
  assert.equal(T.MULTI.find((p) => p.group === 'RPPR C-1' && p.label === 'Pattern').options[100][1], 'P000');
  assert.ok(T.MULTI.filter((p) => /Event Address/.test(p.label)).every((p) => p.hidden && p.readOnly));
});

test('TRITON Le: cue lists in the sequencer memory', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const cue = obj('cuelist');
  O.cueState.list = 3;
  const d = await cue.fetch(api);
  assert.equal(d.length, 220);
  assert.equal(O.nameOf(d), 'Cue List 03');
  const song1 = cue.params.find((p) => p.group === 'Step 01' && p.label === 'Song');
  const rep = cue.params.find((p) => p.group === 'Step 01' && p.label === 'Rep');
  const fx = cue.params.find((p) => p.group === 'Step 01' && p.label === 'FX');
  assert.deepEqual(song1.dynamic(d, ctx).options.slice(-2), [[0xff, 'End'], [0xfe, 'Continue to Step01']]);
  assert.equal(song1.dynamic(d, ctx).options[5][1], 'S005: Song 005');
  assert.deepEqual([rep.options[0][1], rep.options[63][1], rep.options[64][1]], ['01', '64', 'FS']);
  const e = Uint8Array.from(d);
  writeParam(e, song1, 5); writeParam(e, rep, 1); writeParam(e, fx, 1);
  const out = cue.sendParam(fx, 1, e, ctx);
  for (const m of out) assert.equal(answer(sim, m), 0x23);
  const back = S.cueList(sim.state.seq, 3);
  assert.deepEqual(Array.from(back.subarray(20, 22)), [5, 0x81]);
  assert.deepEqual(S.validSongs(sim.state.seq), [0, 1, 5]);
  O.cueState.list = 0;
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
