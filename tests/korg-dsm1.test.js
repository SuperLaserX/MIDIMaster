// Korg DSM-1 (js/devices/defs/korg-dsm1*.js): settings, messages, programs, combinations, multisounds, files, the translator.
// tests/korg-dsm1-emu.test.js checks the same against the unit's own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-dsm1.js';
import * as P from '../js/devices/defs/korg-dsm1-params.js';
import { combiToCommon, combiFromCommon } from '../js/devices/defs/korg-dsm1-translate.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { cleanName } from '../js/devices/generic/namefield.js';

const { PARAMS, BY_KEY, COMBI_PARAMS, COMBI_KEY, M, fnOf, initProgram, tidy, tidyCombi, initCombi } = P, [program, combination, multisound] = def.objects, { stateOf } = def._test, u8 = (m) => Uint8Array.from(m);
const set = (d, o, by = BY_KEY) => { for (const [k, v] of Object.entries(o)) writeParam(d, by.get(k), v); return d; }, get = (d, k, by = BY_KEY) => readParam(d, by.get(k));
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/** An open device in demo mode, with what its pages sent. g: what the pages know of the app. */
function open(g = {}) {
  const sim = def.simulate(), sent = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), errors = [], obj = { data: null }, toasts = [];
  const send = (out) => { let r = []; for (const m of list(out)) { sent.push(u8(m)); r = [...r, ...sim.handle(u8(m))]; } return r; };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); }, error: (e) => errors.push(e.message), setSlotName() {}, ...g }, get data() { return obj.data; }, send, toast: (t) => toasts.push(t), setData: (d) => { obj.data = d; },
    request: async (b, match, decode) => { const r = send(b).find((m) => match(m)); if (!r) throw new Error('no answer'); return decode(r); } };
  return { sim, sent, errors, toasts, obj, get ctx() { return fresh(); }, api };
}
const fns = (l) => l.map((m) => (m[0] === 0xf0 ? m[4] : m[0])), CTX = { channel: 0 };

test('the 48 settings of a program: every value kept, in its own place, with the unit\'s page', () => {
  assert.equal(PARAMS.length, 48); assert.equal(new Set(PARAMS.map((p) => p.key)).size, 48); assert.match(def.coverage, /all 48 settings/);
  assert.deepEqual(PARAMS.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: 48 }, (_, i) => i), 'every one of the 48 values belongs to one setting');
  const base = initProgram(); assert.deepEqual(tidy(base), base); assert.equal(P.nameOf(base), 'INIT');
  for (const p of PARAMS) {
    const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    for (const v of values) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`); }
    assert.match(p.help, /Page F\d\d\.$/);
  }
  assert.equal(set(base.slice(), { tune: -32 })[1], 0); assert.equal(set(base.slice(), { decayTrack: -64 })[37], 64); assert.equal(set(base.slice(), { releaseTrack: -1 })[42], 127); assert.equal(formatParam(BY_KEY.get('decayTrack'), -5), '-5');
  const wild = tidy(new Uint8Array(56).fill(127)); assert.equal(wild[0], P.codeOf(3, 7)); assert.deepEqual([...wild.subarray(1, 8)], [64, 31, 15, 63, 15, 1, 31], 'nothing the pages cannot set');
  assert.equal(BY_KEY.get('ms').options.length, 32); assert.equal(BY_KEY.get('ms').options[9][1], 'B2-MS2'); assert.deepEqual(BY_KEY.get('ms').dynamic(base, { names: { multisound: new Map([['1:1', 'PIANO']]) } }).options[9], [17, 'B2-MS2 PIANO']);
  assert.equal(BY_KEY.get('atCutoff').dynamic(set(base.slice(), { atVcfMode: 1 })).hidden, true); assert.equal(BY_KEY.get('atFmg').dynamic(base).hidden, true);
  assert.ok(generatorOf(program)); assert.deepEqual([...P.DEAF], [41]);
});

test('the settings of a combination: four timbres, transpose in semitones, 16 voices shared', () => {
  assert.equal(COMBI_PARAMS.length, 2 + 4 * 16); const base = initCombi(); assert.deepEqual(tidyCombi(base), base); assert.equal(P.combiName(base), 'INIT');
  const used = new Set(COMBI_PARAMS.flatMap((p) => (p.size === 2 ? [p.offset, p.offset + 1] : [p.offset]))); assert.equal(used.size, 70, 'every byte behind the name belongs to one setting');
  for (const p of COMBI_PARAMS) {
    const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    const d0 = base.slice(); if (/^voices[123]/.test(p.key)) set(d0, { voices0: 0 }, COMBI_KEY);
    for (const v of values) { const d = d0.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidyCombi(d), d, `${p.key} ${v}`); }
    assert.match(p.help, /Page F\d\d\.$/); assert.ok(p.section === 'common' || /^t[0-3]$/.test(p.section));
  }
  // transpose: the unit's octave and semitone bytes; 0 is octave 5, semitone 11
  const at = P.timbreAt(1), t = (v) => { const d = set(base.slice(), { transpose1: v }, COMBI_KEY); return [d[at + 4], d[at + 5]]; };
  assert.deepEqual([t(0), t(-71), t(71), t(-13), t(21), t(60)], [[5, 11], [0, 0], [10, 22], [4, 10], [7, 8], [10, 11]]);
  // voices: the page keeps the sum at 16; a combination from elsewhere is cut from timbre A on
  const d = set(base.slice(), { voices0: 10 }, COMBI_KEY); set(d, { voices1: 16 }, COMBI_KEY); assert.equal(get(d, 'voices1', COMBI_KEY), 6);
  const many = base.slice(); [12, 9, 3, 16].forEach((n, k) => { many[P.timbreAt(k) + 10] = n; }); assert.deepEqual([0, 1, 2, 3].map((k) => tidyCombi(many)[P.timbreAt(k) + 10]), [12, 4, 0, 0]);
  // output: only for a timbre that shares no voices
  assert.deepEqual([0, 1, 2, 3, 4].map((a) => [0, 1, 2, 3].filter((k) => P.sharesVoices(a, k)).join('')), ['', '23', '0123', '123', '0123']);
  assert.equal(COMBI_KEY.get('output2').dynamic(set(base.slice(), { alloc: 1 }, COMBI_KEY)).hidden, true); assert.equal(COMBI_KEY.get('output1').dynamic(set(base.slice(), { alloc: 1 }, COMBI_KEY)).hidden, false);
  // below MULTI the unit puts its system channel into every timbre: the message already holds it, and such combinations compare equal
  const c = set(base.slice(), { type: 2, channel1: 9 }, COMBI_KEY), sent = M.combi({ channel: 4 }, c); assert.equal(sent[5 + P.timbreAt(1)], 4); assert.ok(P.sameCombi(P.combiOf(u8(sent)), c));
  set(c, { type: 7 }, COMBI_KEY); assert.equal(M.combi({ channel: 4 }, c)[5 + P.timbreAt(1)], 9); assert.ok(!P.sameCombi(P.unitCombi(set(c.slice(), { channel1: 3 }, COMBI_KEY)), c));
  // the MIDI channels page
  const m = combination.multi; assert.equal(m.count, 4);
  for (const col of m.columns) for (const l of col.params) for (let i = 0; i < 4; i++) assert.ok(COMBI_PARAMS.find((p) => p.section === m.section(i) && p.label === l), `${l} of timbre ${i}`);
  assert.ok(COMBI_PARAMS.find((p) => p.section === 'common' && p.label === m.mode.param)); assert.equal(P.TYPES[m.mode.value], 'MANUAL'); assert.equal(m.on(1, base), false); assert.equal(m.on(0, base), true);
});

test('messages: exact lengths and sums, and nothing the unit would not check', () => {
  const d = initProgram(), hex = (m) => m.map((b) => b.toString(16).padStart(2, '0')).join(' ');
  assert.equal(hex(M.ask({ channel: 3 })), 'f0 42 43 f7'); assert.equal(hex(M.mode(CTX)), 'f0 42 30 15 12 f7'); assert.equal(hex(M.play({ channel: 5 })), 'f0 42 35 15 42 00 7f 7f 00 f7');
  assert.equal(hex(M.selectProgram(CTX, 31)), 'f0 42 30 15 42 00 7f 1f 00 f7'); assert.equal(hex(M.selectCombi(CTX, 4)), 'f0 42 30 15 42 00 04 7f 00 f7');
  const dump = M.dump(CTX, d); assert.equal(dump.length, 62); assert.equal(String.fromCharCode(...dump.slice(5, 13)), 'INIT    ', 'the name comes first'); assert.deepEqual(P.soundOf(u8(dump)), d);
  assert.equal(hex(M.value(CTX, 10, set(d.slice(), { cutoff: 99 }))), 'f0 42 30 15 41 0a 63 f7'); assert.equal(hex(M.write(CTX, 7)), 'f0 42 30 15 11 07 f7'); assert.equal(hex(M.writeCombi(CTX, 7)), 'f0 42 30 15 1a 07 f7');
  assert.equal(hex(M.names(CTX)), 'f0 42 30 15 17 02 f7'); assert.equal(hex(M.combiNames(CTX)), 'f0 42 30 15 17 01 f7'); assert.equal(M.combi(CTX, initCombi()).length, 84);
  assert.equal(hex(M.list(CTX, 3)), 'f0 42 30 15 16 03 f7'); assert.equal(hex(M.multisound(CTX, 0x17)), 'f0 42 30 15 15 17 f7');
  const l = M.setList(CTX, 1, [{ name: 'PIANO', words: 5000, start: 0 }, { name: 'STR', words: 300000, start: 5000 }]); assert.equal(l.length, 9 + 28); assert.equal(fnOf(u8(l)), 0x45);
  assert.deepEqual(P.listOf(u8(l)), { bank: 1, entries: [{ name: 'PIANO', words: 5000, start: 0 }, { name: 'STR', words: 300000, start: 5000 }] }); assert.deepEqual(P.triple(300000), [0x60, 0x27, 0x12]);
  const ms = P.initMultisound(), m = M.msDump(CTX, 0x21, ms); assert.equal(m.length, 21 + 18); assert.equal(fnOf(u8(m)), 0x44); assert.ok(P.sameMultisound(P.msOf(u8(m)).data, ms)); assert.equal(P.msOf(u8(m)).number, 0x21);
  const broken = m.slice(); broken[20] ^= 1; assert.equal(fnOf(u8(broken)), null, 'a wrong sum');
  for (const bad of [() => M.value(CTX, 48, d), () => M.value(CTX, -1, d), () => M.write(CTX, 32), () => M.writeCombi(CTX, 32), () => M.selectProgram(CTX, 32), () => M.selectCombi(CTX, 127), () => M.multisound(CTX, 8), () => M.multisound(CTX, 0x40), () => M.list(CTX, 4), () => M.msDump(CTX, 0x38, ms),
    () => M.setList(CTX, 0, new Array(9).fill({ name: 'X', words: 1, start: 0 })), () => M.msDump(CTX, 0, new Uint8Array(P.MS_SIZE))]) assert.throws(bad);
  assert.equal(M.value(CTX, 10, u8([...d.subarray(0, 10), 200, ...d.subarray(11)]))[6], 127, 'a value is cut to its range');
  // what counts as one of the unit's messages
  for (const [raw, fn] of [[[0x41, 47, 2], 0x41], [[0x41, 47, 3], null], [[0x41, 0, 0x37], 0x41], [[0x41, 0, 0x38], null], [[0x41, 48, 0], null], [[0x11, 31], 0x11], [[0x11, 32], null], [[0x15, 0x37], 0x15], [[0x15, 0x47], null], [[0x16, 3], 0x16], [[0x16, 4], null],
    [[0x17, 1], 0x17], [[0x17, 0], null], [[0x42, 0, 0x7f, 0x7f, 0], 0x42], [[0x42, 0], null], [[0x23], 0x23], [[0x14, 0, 0, 0, 0, 0, 0, 0], null], [[0x43, 1, 2], null], [[0x1e, 1], null]]) assert.equal(fnOf(u8([0xf0, 0x42, 0x30, 0x15, ...raw, 0xf7])), fn, hex(raw));
  assert.equal(fnOf(u8([0xf0, 0x42, 0x30, 0x0b, 0x12, 0xf7])), null, 'the DSS-1 is another model'); assert.equal(def.recognise(u8(M.mode(CTX))), true);
  assert.equal(def.describe(u8(M.value(CTX, 10, d))), 'VCF Cutoff = 127'); assert.equal(def.describe(u8(M.selectCombi(CTX, 4))), 'mode Play, combination CMB05'); assert.equal(def.describe(u8(M.multisound(CTX, 0x11))), 'request multisound B2-MS2');
  assert.equal(def.deviceId, false); assert.equal(def.identity, false); assert.equal(def.sds, false);
});

test('pauses and answers: what the editor waits for', () => {
  const gap = (m) => def.gapAfter(u8(m)), d = initProgram();
  assert.deepEqual([gap(M.play(CTX)), gap(M.selectProgram(CTX, 1)), gap(M.selectCombi(CTX, 1)), gap(M.dump(CTX, d)), gap(M.combi(CTX, initCombi())), gap(M.value(CTX, 10, d)), gap(M.value(CTX, 0, d)), gap(M.write(CTX, 1)), gap(M.mode(CTX))], [20, 150, 150, 110, 200, 5, 80, 30, 0]);
  for (const [m, ok, no] of [[M.dump(CTX, d), 0x23, 0x24], [M.write(CTX, 0), 0x21, 0x24], [M.writeCombi(CTX, 0), 0x21, 0x24], [M.combi(CTX, initCombi()), 0x23, 0x24], [M.play(CTX), 0x23, 0x24], [M.msDump(CTX, 0, P.initMultisound()), 0x23, 0x24]]) {
    const w = def.awaitOnSend(u8(m)), say = (fn) => u8([0xf0, 0x42, 0x30, 0x15, fn, 0xf7]);
    assert.ok(w.answer(say(ok)) && w.ok(say(ok)) && w.answer(say(no)) && !w.ok(say(no)) && !w.answer(u8(M.mode(CTX))));
  }
  assert.equal(def.awaitOnSend(u8(M.value(CTX, 10, d))), null); assert.equal(def.awaitOnSend(u8(M.mode(CTX))), null);
});

test('programs in demo mode: names, edit, single changes, store with its check, the action for timbre A', async () => {
  const x = open(), names = []; await program.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 32); assert.equal(names[0], 'STRING 1'); assert.deepEqual(fns(x.sent), [0x12, 0x17]);
  const d = await program.slots.fetch(x.api, 0, 9); assert.equal(P.nameOf(d), names[9]); assert.equal(x.sim.state.prog, 9); assert.equal(stateOf(x.ctx).prog, 9);
  // a change: Play mode first, then the value; the one deaf setting goes as the whole program
  let out = program.sendParam(BY_KEY.get('cutoff'), 44, set(d, { cutoff: 44 }), x.ctx); assert.deepEqual(fns(out), [0x42, 0x41]); x.api.send(out); assert.equal(x.sim.state.edit[10], 44);
  out = program.sendParam(BY_KEY.get('velLevel'), 9, set(d, { velLevel: 9 }), x.ctx); assert.deepEqual(fns(out), [0x42, 0x40]); assert.equal(out.sendKey, 'program:all');
  assert.ok(P.sameSound(await program.fetch(x.api), set(d.slice(), { velLevel: 20 })), 'Get from device: the edit buffer with the change');
  // the name: the whole program
  const named = program.nameField.set(d, 'New→name!'); assert.equal(program.nameField.get(named), 'New→name'); assert.equal(named[P.NAME_AT + 3], 0x7e); assert.deepEqual(fns(program.nameField.send(named, x.ctx)), [0x42, 0x40]);
  assert.equal(program.nameField.chars.length, 96); assert.equal(cleanName('ab*?"Ω long', program.nameField), 'ab*?" lo'); assert.ok(program.nameField.help);
  // store and the check that reads it back
  out = program.slots.store(0, 20, x.ctx, named); assert.deepEqual(fns(out), [0x42, 0x40, 0x11]); assert.equal(out.sendKey, null); assert.deepEqual(fns(x.api.send(out)), [0x23, 0x23, 0x21]);
  assert.ok(await program.slots.stored(x.api, 0, 20, named)); assert.equal(x.sim.state.prog, 20); assert.ok(!(await program.slots.stored(x.api, 0, 21, named)));
  // "Play on timbre A"
  await program.slots.fetch(x.api, 0, 13); await program.actions[1].run(x.api); assert.equal(x.sim.state.editCombi[P.timbreAt(0) + 16], 13); assert.match(x.toasts[0], /Timbre A plays program P14/);
  // outside Play mode: a read nobody asked for leaves the unit alone, the user's read changes the mode
  x.sim.state.mode = 5; const quiet = open({ namesJob: { auto: true } }); quiet.sim.state.mode = 5; let n = 0; await program.slots.scanBank(quiet.api, 0, () => { n++; }); assert.equal(n, 0); assert.deepEqual(fns(quiet.sent), [0x12]); assert.equal(quiet.sim.state.mode, 5);
  await program.slots.scanBank(x.api, 0, () => { n++; }); assert.equal(n, 32); assert.equal(x.sim.state.mode, 0);
  assert.deepEqual(x.errors, []);
});

test('combinations in demo mode: every change sends the whole combination; store, recall, names', async () => {
  const x = open(), names = []; await combination.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 32); assert.equal(names[1], 'SPLIT 02');
  const d = await combination.slots.fetch(x.api, 0, 1); assert.equal(P.combiName(d), 'SPLIT 02'); assert.equal(x.sim.state.combi, 1); assert.equal(get(d, 'keyHigh0', COMBI_KEY), 59);
  const out = combination.sendParam(COMBI_KEY.get('level1'), 30, set(d, { level1: 30 }, COMBI_KEY), x.ctx); assert.deepEqual(fns(out), [0x42, 0x49]); assert.equal(out.sendKey, 'combination:all'); x.api.send(out);
  assert.ok(P.sameCombi(await combination.fetch(x.api), d));
  const st = combination.slots.store(0, 30, x.ctx, d); assert.deepEqual(fns(st), [0x42, 0x49, 0x1a]); assert.deepEqual(fns(x.api.send(st)), [0x23, 0x23, 0x21]); assert.ok(await combination.slots.stored(x.api, 0, 30, d));
  assert.deepEqual(fns(combination.slots.recall(0, 3, x.ctx)), [0x42, 0x42]); x.api.send(combination.slots.recall(0, 3, x.ctx)); assert.equal(x.sim.state.combi, 3);
  assert.deepEqual(fns(combination.nameField.send(d, x.ctx)), [0x42, 0x49]); assert.equal(combination.nameField.get(combination.nameField.set(d, 'Pad')), 'Pad');
  assert.deepEqual(combination.namesFrom, ['program']); assert.equal(COMBI_KEY.get('program2').dynamic(d, { names: { program: new Map([['0:4', 'BELLS']]) } }).options[4][1], 'P05 BELLS');
});

test('multisounds in demo mode: nothing is sent before one was read; a change writes the settings and the name', async () => {
  const x = open(), names = []; await multisound.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names, ['STRINGS', 'PIANO']); assert.equal(multisound.slots.count(0, x.ctx), 2); assert.equal(multisound.slots.count(3, x.ctx), 8, 'not read yet');
  assert.equal(multisound.slots.banks.length, 4); assert.equal(multisound.slots.slotLabel(2, 5), 'B3-MS6'); assert.equal(multisound.mainlib, false); assert.equal(multisound.fetchOnOpen, false);
  assert.match(multisound.warning(x.ctx), /^Click Edit/); assert.equal(multisound.sendParam(P.MS_PARAMS[4], 1, P.initMultisound(), x.ctx), null);
  await assert.rejects(multisound.slots.fetch(x.api, 0, 2), /Bank 1 of the DSM-1 has 2 multisounds/); await assert.rejects(multisound.slots.fetch(x.api, 2, 0), /Bank 3 of the DSM-1 has no multisound/);
  x.obj.data = await multisound.slots.fetch(x.api, 0, 1); assert.equal(P.msName(x.obj.data), 'PIANO'); assert.equal(P.soundsOf(x.obj.data), 4); assert.equal(multisound.warning(x.ctx), null); assert.match(multisound.note(x.ctx), /multisound B1-MS2/);
  const p = P.MS_PARAMS.find((q) => q.key === 'top1'), n0 = x.sent.length; writeParam(x.obj.data, p, 65); assert.equal(multisound.sendParam(p, 65, x.obj.data, x.ctx), null); await stateOf(x.ctx).writing;
  assert.deepEqual(fns(x.sent.slice(n0)), [0x12, 0x44, 0x16]); assert.ok(P.sameMultisound(x.sim.state.ms.get(1), x.obj.data)); assert.equal(x.obj.data[12], P.highestShift(x.obj.data));
  x.obj.data = multisound.nameField.set(x.obj.data, 'GRAND'); const n1 = x.sent.length; multisound.nameField.send(x.obj.data, x.ctx); await stateOf(x.ctx).writing;
  assert.deepEqual(fns(x.sent.slice(n1)), [0x12, 0x44, 0x16, 0x45]); assert.deepEqual(x.sim.state.lists[0].map((e) => e.name), ['STRINGS', 'GRAND']); assert.equal(x.sim.state.lists[0][1].words, 60000, 'the list keeps its lengths');
  // sounds the multisound does not have are hidden; the keys follow into the highest key shift
  assert.equal(P.MS_PARAMS.find((q) => q.key === 'top5').dynamic(x.obj.data).hidden, true); assert.equal(P.MS_PARAMS.find((q) => q.key === 'top3').dynamic(x.obj.data).hidden, false);
  assert.deepEqual(x.errors, []);
});

test('files and the complete dump: steps by entry, items with the message that writes them, the question', () => {
  const steps = def.fullDump; assert.equal(steps.length, 3 + 32 + 32 + 4 * 9); assert.ok(steps.every((s) => s.entry || s.state)); assert.deepEqual([...new Set(steps.map((s) => s.entry).filter(Boolean))], ['Programs', 'Combinations', 'Multisounds']);
  assert.deepEqual(fns(steps[3].bytes(CTX)), [0x42, 0x10]); assert.deepEqual(fns(steps[35].bytes(CTX)), [0x42, 0x19]);
  const d = set(initProgram(), { cutoff: 50 }), c = initCombi(), ms = P.initMultisound();
  const file = [M.dump(CTX, d), M.write(CTX, 4), M.combi(CTX, c), M.writeCombi(CTX, 9), M.dump(CTX, d), M.msDump(CTX, 0x10, ms)].map(u8), items = def.libraryItems(file);
  assert.deepEqual(items.map((i) => i.label), ['Program P05', 'Combination CMB10', 'Program', 'Multisound B2-MS1']); assert.deepEqual(items.map((i) => i.msgs.length), [2, 2, 1, 1]); assert.deepEqual(items[0].data, d);
  assert.match(def.sendQuestion(file), /^This replaces program P05 and combination CMB10 and the settings of multisound B2-MS1 of the DSM-1\. The samples they play must be in its memory\. Go on\?$/); assert.equal(def.sendQuestion([file[0]]), null);
  // a file's messages go on the channel in use, tidy, with Play mode first; single changes, lists, modes and answers stay here
  const other = u8(M.dump({ channel: 9 }, d)), out = def.rewriteOnSend(other, { channel: 2 }); assert.deepEqual(out.map((m) => m[2]), [0x32, 0x32]); assert.deepEqual(fns(out), [0x42, 0x40]);
  for (const [m, why] of [[M.value(CTX, 3, d), 'single change'], [M.play(CTX), 'mode'], [M.setList(CTX, 0, []), 'list of multisounds'], [[0xf0, 0x42, 0x30, 0x15, 0x23, 0xf7], 'answer'], [[0xf0, 0x42, 0x30, 0x15, 0x43, 1, 2, 0xf7], 'wave memory, outside a bank or damaged'], [[0xf0, 0x42, 0x30, 0x15, 0x40, 1, 0xf7], 'damaged message']]) assert.equal(def.skipOnSend(u8(m)), why);
  assert.equal(def.skipOnSend(u8(M.dump(CTX, d))), null); assert.equal(def.skipOnSend(u8([0x90, 60, 100])), null);
  assert.equal(program.fromSyx(file).length, 56); assert.equal(combination.fromSyx(file).length, 78); assert.equal(multisound.fromSyx(file).length, P.MS_SIZE); assert.deepEqual(program.toSyx(d, CTX), M.dump(CTX, d));
});

test('the unit setup, the notes and the simulator\'s silence', () => {
  assert.equal(def.unitSetup.length, 2); for (const s of def.unitSetup) { assert.ok(s.name && s.value && s.where); assert.match(s.need, /\.$/); }
  assert.ok(def.midiNotes.length >= 6); const sim = def.simulate();
  assert.deepEqual(sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), [], 'no answer to the universal request'); assert.deepEqual(sim.handle(u8(M.mode({ channel: 5 }))), [], 'another channel');
  assert.deepEqual(sim.handle(u8(M.value(CTX, 10, initProgram()))), [], 'a single change has no answer'); assert.equal(fnOf(sim.handle(u8([0xf0, 0x42, 0x30, 0x15, 0x14, 0, 0xf7]))[0]), 0x24);
  sim.handle(u8([0xc0, 5])); assert.equal(sim.state.combi, 5, 'a program change selects a combination');
  sim.state.mode = 3; assert.equal(fnOf(sim.handle(u8(M.request(CTX)))[0]), 0x24); assert.equal(sim.handle(u8(M.mode(CTX)))[0][5], 3); assert.equal(fnOf(sim.handle(u8(M.play(CTX)))[0]), 0x23); assert.equal(sim.state.mode, 0);
});

test('translator: a program there and back, another instrument\'s sound, a combination as a performance', () => {
  const d = set(initProgram(), { ms: 0x11, tune: -16, cutoff: 80, egInt: 40, vcfPolarity: 1, fa: 10, fd: 30, fb: 40, fu: 20, fr: 25, aa: 5, ar: 33, mgInt: 12, mgWave: 2, abInt: 64, abPolarity: 1, velLevel: 30, bendRange: 7 });
  const c = program.toCommon(d); assert.equal(c.kind, 'patch'); assert.equal(c.name, 'INIT'); assert.equal(c.osc[0].wave, 'sample:DSM-1 multisound B2-MS2'); assert.equal(c.osc[0].fine, -25); assert.equal(c.lfo[0].wave, 'square'); assert.equal(c.voice.bendUp, 7);
  assert.deepEqual(program.fromCommon(c, initProgram()).data, d, 'the same instrument: the whole program');
  const plain = { ...c, extra: {} }, back = program.fromCommon(plain, initProgram()).data;
  for (const k of ['ms', 'tune', 'cutoff', 'egInt', 'vcfPolarity', 'fa', 'fr', 'aa', 'ar', 'mgInt', 'mgWave', 'abInt', 'abPolarity', 'velLevel', 'bendRange']) assert.equal(get(back, k), get(d, k), k);
  const far = program.fromCommon({ model: c.model, kind: 'patch', name: 'A long name here', osc: [{ wave: 'saw', coarse: 12, level: 1 }, { wave: 'square', level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0.6 }, effects: { reverb: { type: 'Hall', level: 0.4 } } }, initProgram());
  assert.equal(P.nameOf(far.data), 'A long n'); assert.ok(far.report.dropped.some((t) => /1 more oscillator/.test(t)) && far.report.dropped.some((t) => /resonance/.test(t)) && far.report.dropped.some((t) => /reverb/.test(t)));
  assert.ok(far.report.approximated.some((t) => /waveform saw/.test(t)) && far.report.approximated.some((t) => /hpf/.test(t))); assert.deepEqual(tidy(far.data), far.data);
  // combination
  const combi = set(initCombi(), { type: 7, voices0: 8, voices1: 8, channel1: 3, program1: 12, keyLow1: 60, transpose1: -12, level1: 40 }, COMBI_KEY), p = combiToCommon(combi);
  assert.equal(p.kind, 'performance'); assert.equal(p.keyMode, 'multi'); assert.equal(p.parts.length, 4); assert.deepEqual([p.parts[1].on, p.parts[1].channel, p.parts[1].program, p.parts[1].low, p.parts[1].transpose, p.parts[2].on], [true, 3, 12, 60, -12, false]);
  assert.deepEqual(combiFromCommon(p, initCombi()).data, combi); assert.equal(combination.toCommon, combiToCommon);
  const made = combiFromCommon({ kind: 'performance', name: 'Trio', parts: [{ channel: 0, level: 1 }, { channel: 1, low: 48, high: 72 }, { channel: 9, transpose: 12 }, { on: false }] }, initCombi());
  assert.equal(P.combiName(made.data), 'Trio'); assert.deepEqual([0, 1, 2, 3].map((k) => get(made.data, `voices${k}`, COMBI_KEY)), [5, 5, 5, 0]); assert.equal(get(made.data, 'channel2', COMBI_KEY), 9); assert.equal(get(made.data, 'keyHigh1', COMBI_KEY), 72); assert.equal(get(made.data, 'transpose2', COMBI_KEY), 12); assert.equal(made.data[9], 7);
  assert.deepEqual(tidyCombi(made.data), made.data);
});
