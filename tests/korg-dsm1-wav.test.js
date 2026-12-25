// The Korg DSM-1's samples over MIDI as WAV files and back (js/devices/defs/korg-dsm1-wav.js), with the demo unit and, when its images
// are on this computer, with the unit's own program 1.3 and a wave memory in the emulator (tools/korg/dsm1/floppy.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dsm1.js';
import * as P from '../js/devices/defs/korg-dsm1-params.js';
import * as W from '../js/devices/defs/korg-dsm1-wav.js';
import * as D from '../js/devices/defs/korg-dsm1-disk.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { settings, values } from './helpers/dsm1-disk.js';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const TOOL = new URL('../tools/korg/dsm1/floppy.mjs', import.meta.url), here = fs.existsSync(TOOL), { DiskBoard } = here ? await import(TOOL) : {}, emu = { skip: !here || !(await import(new URL('board.mjs', TOOL))).have() };
const { M, fnOf, WORDS, SOUND_AT, SOUND_SIZE } = P, multisound = def.objects[2], { stateOf } = def._test, u8 = (x) => Uint8Array.from(x), ctx = { channel: 0 }, w3 = (d, p) => d[p] | (d[p + 1] << 8) | (d[p + 2] << 16);
const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m ?? 'the same'), run = (label) => multisound.actions.find((a) => a.label.startsWith(label)).run, file = (name, bytes) => ({ name, arrayBuffer: async () => u8(bytes).buffer });
const msg = (...x) => [0xf0, 0x42, 0x30, 0x15, ...x, 0xf7], T = P.triple, sound = (d, i) => { const o = SOUND_AT + i * SOUND_SIZE; return { size: w3(d, o + 5), start: w3(d, o + 8), loop: w3(d, o + 11), len: w3(d, o + 14) }; };
const tone = (n, hz, ch, loop) => new Uint8Array(writeWav(Array.from({ length: ch }, () => Int16Array.from({ length: n }, (_, i) => 12000 * Math.sin(i / 11))), hz, loop));

/** The two units behind one face. */
const demo = () => { const s = def.simulate(); s.state.lists[0] = []; return { tell: (b) => s.handle(u8(b)), wave: s.state.wave, ms: (c) => s.state.ms.get(c), s }; };
function real() {
  const u = new DiskBoard(null); u.boot(12000);
  const tell = (b, limit = 6000) => { u.sent(); u.voice.midiIn([...b]); while (u.voice.rx.length) u.run(1); const a = []; for (let i = 0; i < limit && a.at(-1) !== 0xf7; i++) { u.run(5); a.push(...u.sent()); } u.run(2); return a.length ? [u8(a)] : []; };
  return { u, tell, wave: u.wave, ms: (c) => { const [b, i] = P.slotOf(c); return u.ram(0xb3fa + 301 * (b * 8 + i), 301); } };
}
function desk(x) {
  const subs = new Set(), sent = [], said = [], errors = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), d = { files: [], answer: {}, zip: null, forms: [], cut: null, data: null, confirm: true };
  const answer = (b) => { sent.push(u8(b)); const r = d.cut?.(b) ?? x.tell(b); setTimeout(() => r.forEach((m) => [...subs].forEach((f) => f(m))), 0); };
  const g = { get ctx() { return fresh(); }, def, entry: { model: 'DSM-1' }, client: { drain: async () => {} }, transport: { send: answer, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } }, emit() {}, setBusy() {}, on: () => () => {}, setSlotName() {}, error: (e) => errors.push(e.message) };
  const api = { g, get ctx() { return fresh(); }, get data() { return d.data ?? P.initMultisound(); }, setData(v) { d.data = v; }, refresh() {}, toast: (t) => said.push(t), confirm: async () => d.confirm, save: (b) => { d.zip = b; }, pick: async () => d.files,
    form: async (title, fields, _ok, note) => { d.forms.push({ title, note, list: fields[0].options.map((o) => o.label) }); return d.answer && { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...(typeof d.answer === 'function' ? d.answer(fields, title) : d.answer) }; },
    send: (l) => l.forEach((m) => x.tell(m)), request: async (b, match, decode) => { sent.push(u8(b)); return decode(x.tell(b).find(match)); } };
  /** Takes the place whose label fits. */
  const to = (re) => { d.answer = (fields) => { const f = fields.find((q) => q.key === 'place' || q.key === 'sound'); if (!f) return {}; const o = f.options.find((q) => re.test(q.label)); assert.ok(o, `${re} in ${f.options.map((q) => q.label)}`); return { [f.key]: o.value }; }; };
  return Object.assign(d, { api, sent, said, errors, to, st: () => stateOf(fresh()), open: async (b, i) => { d.data = await multisound.slots.fetch(api, b, i); }, writes: () => sent.filter((b) => [0x43, 0x44, 0x45, 0x1e].includes(b[4])) });
}
const SETS = { ONE: [[1000, 200, 0], [600, 599, 1]], TWO: [[900, 10, 2], [2000, 500, 3], [700, 0, 0]], TAIL: [[400, 100, 0]] };
/** banks: [[name, ...], ...]: multisounds of SETS one behind the other, with words that differ everywhere. */
function fill(x, banks) {
  x.tell(M.play(ctx)); x.wave.fill(0x800);
  banks.forEach((names, b) => {
    let start = 0; const list = names.map((name, i) => { const d = settings(name, SETS[name]), words = w3(d, 8), e = { name, words, start }; start += words; x.wave.set(values(words, 10 * b + i), b * WORDS + e.start); return { ...e, d }; });
    assert.equal(fnOf(x.tell(M.setList(ctx, b, list))[0]), 0x23); list.forEach((e, i) => assert.equal(fnOf(x.tell(M.msDump(ctx, P.codeOf(b, i), e.d))[0]), 0x23));
  });
}
const listOf = (x, b) => P.listOf(x.tell(M.list(ctx, b))[0]).entries, part = (x, b, from, n) => x.wave.slice(b * WORDS + from, b * WORDS + from + n);
/** All that a job can change. */
const all = (x) => ({ wave: x.wave.slice(), lists: [0, 1, 2, 3].map((b) => listOf(x, b)), ms: [0, 1, 2, 16, 17].map((c) => u8(x.ms(c) ?? [])) });
function equal(x, was, t) { eq(x.wave, was.wave, `${t}: the memory`); const now = all(x); assert.deepEqual(now.lists, was.lists, t); was.lists.forEach((l, b) => { if (b < 2) l.forEach((_, i) => { if (P.codeOf(b, i) < 3 || b) assert.ok(P.sameMultisound(now.ms[b * 3 + i], was.ms[b * 3 + i]), `${t}: settings`); }); }); }
const both = (name, f) => { test(`DSM-1 WAV: ${name}`, () => f(demo())); test(`DSM-1 WAV, the unit's own program: ${name}`, emu, () => f(real())); };

both('a multisound is saved and comes back as it was, to a free place, over one of its length, over the last one; Put back', async (x) => {
  fill(x, [['ONE', 'TWO', 'TAIL'], ['TWO', 'ONE']]); const start = all(x), want = part(x, 0, 1600, 3600), d = desk(x); await d.open(0, 1); await run('Save')(d.api); assert.deepEqual(d.errors, []); assert.equal(d.writes().length, 0, 'reading writes nothing'); equal(x, start, 'saved');
  const zip = await readZip(new BytesSource(d.zip, 'a.zip')); assert.deepEqual(zip.entries.map((e) => e.name), ['TWO-01.wav', 'TWO-02.wav', 'TWO-03.wav', 'TWO.json']);
  const w = parseWav((await zip.read(zip.entries[1])).slice().buffer); assert.equal(w.sampleRate, 48000); assert.equal(w.channels[0].length, 2000); assert.deepEqual([w.loop.start, w.loop.end], [500, 1999]);
  for (const [re, bank, slot, from] of [[/New multisound B1-MS4/, 0, 3, 5600], [/New multisound B4-MS1/, 3, 0, 0], [/Replace B2-MS1 TWO/, 1, 0, 0], [/Replace B1-MS3 TAIL/, 0, 2, 5200]]) {
    const e = desk(x); e.files = [file('TWO.zip', d.zip)]; e.to(re); assert.equal(await run('Import')(e.api), true); assert.deepEqual(e.errors, []); eq(part(x, bank, from, 3600), want, `${re}: the words`);
    assert.ok(P.sameMultisound(x.ms(P.codeOf(bank, slot)), start.ms[1])); assert.deepEqual(listOf(x, bank)[slot], { name: 'TWO', words: 3600, start: from }); assert.equal(e.st().ms, P.codeOf(bank, slot)); assert.match(e.said.at(-1), /same samples/);
    const other = x.wave.slice(); other.set(start.wave.subarray(bank * WORDS + from, bank * WORDS + from + 3600), bank * WORDS + from); eq(other, start.wave, 'nothing else'); const k = e.writes().map((m) => m[4]); assert.ok(k.lastIndexOf(0x43) < k.indexOf(0x44) && (!k.includes(0x45) || k.indexOf(0x45) < k.indexOf(0x44)), 'samples, list, settings');
    assert.ok(e.sent.every((m) => fnOf(m) !== null), 'only messages of the right form'); await run('Put back')(e.api); assert.deepEqual(e.errors, []);
    if (/New/.test(re.source)) x.wave.set(start.wave.subarray(bank * WORDS + from, bank * WORDS + from + 3600), bank * WORDS + from); // free memory is not put back
    equal(x, start, `${re} put back`); assert.equal(await run('Put back')(e.api), false);
  }
});

both('other sounds: a new multisound, or in the place of a sound of the open one', async (x) => {
  fill(x, [['ONE', 'TWO'], ['TAIL']]); const start = all(x), d = desk(x); d.files = [file('My "Kick" 1.wav', tone(4410, 44100, 2, { start: 441, end: 4409 }))]; d.to(/New multisound B2-MS2/); await run('Import')(d.api); assert.deepEqual(d.errors, []);
  const m = x.ms(17); assert.deepEqual(listOf(x, 1)[1], { name: P.msName(m).trimEnd(), words: 4800, start: 400 }); assert.deepEqual(sound(m, 0), { size: 4800, start: 0, loop: 480, len: 4320 }); assert.equal(P.RATES[m[SOUND_AT + 17] & 3], 48); assert.ok(part(x, 1, 400, 4800).some((v) => v > 0xa00)); await run('Put back')(d.api);
  await d.open(0, 1); d.files = [file('a.wav', tone(650, 24000, 1))]; d.to(/Replace sound 2 of B1-MS2/); await run('Import')(d.api); assert.deepEqual(d.errors, []); assert.deepEqual(d.forms.at(-1).list.filter((t) => /sound/.test(t) && /Replace/.test(t)), ['Replace sound 1 of B1-MS2 TWO', 'Replace sound 2 of B1-MS2 TWO', 'Replace sound 3 of B1-MS2 TWO']);
  assert.deepEqual(sound(x.ms(1), 1), { size: 2000, start: 900, loop: 900 + 649, len: 1 }); assert.ok(part(x, 0, 1600 + 900 + 650, 1350).every((v) => v === 0x800)); eq(part(x, 0, 0, 2500), start.wave.slice(0, 2500)); eq(part(x, 0, 4500, 700), start.wave.slice(4500, 5200));
  assert.ok(D.soundsIn(x.ms(1), 3600)); await run('Put back')(d.api); x.wave.set(start.wave.subarray(WORDS + 400, WORDS + 5200), WORDS + 400); equal(x, start, 'put back');
});

both('the unit copies a multisound and reverses a sound; Put back', async (x) => {
  fill(x, [['ONE', 'TWO'], ['TAIL']]); const start = all(x);
  for (const [i, re, bank, slot, to] of [[0, /B1-MS3/, 0, 2, 5200], [1, /B2-MS2/, 1, 1, 400], [0, /B3-MS1/, 2, 0, 0], [1, /B1-MS3/, 0, 2, 5200]]) {
    const d = desk(x), e = start.lists[0][i]; await d.open(0, i); d.to(re); assert.equal(await run('Copy')(d.api), true, d.errors.join()); eq(part(x, bank, to, e.words), start.wave.slice(e.start, e.start + e.words), `${re}`); assert.ok(P.sameMultisound(x.ms(P.codeOf(bank, slot)), start.ms[i]));
    assert.deepEqual(listOf(x, bank)[slot], { ...e, start: to }); assert.ok(d.sent.some((m) => fnOf(m) === 0x1e)); const rest = x.wave.slice(); rest.fill(0x800, bank * WORDS + to, bank * WORDS + to + e.words); eq(rest, start.wave, 'nothing else'); await run('Put back')(d.api); x.wave.fill(0x800, bank * WORDS + to, bank * WORDS + to + e.words); equal(x, start, 'put back');
  }
  const d = desk(x); await d.open(0, 1); d.to(/Sound 2: 2,000/); assert.equal(await run('Reverse')(d.api), true, d.errors.join()); eq(part(x, 0, 2500, 2000), start.wave.slice(2500, 4500).reverse()); assert.deepEqual(sound(x.ms(1), 1), { size: 2000, start: 900, loop: 900 + 1999, len: 1 });
  await run('Put back')(d.api); equal(x, start, 'reversed, put back');
});

test('DSM-1 WAV: refusals, stops and failures: no settings go, Put back restores', async () => {
  const x = demo(); fill(x, [['ONE', 'TWO'], ['TAIL']]); const start = all(x), d = desk(x); await assert.rejects(run('Save')(d.api), /First open/); await d.open(0, 1);
  d.files = [file('a.txt', [1])]; await assert.rejects(run('Import')(d.api), /No WAV/); d.files = [file('a.wav', tone(9, 32000, 1)), file('b.wav', tone(9, 32000, 1))]; await assert.rejects(run('Import')(d.api), /Select one sound/); d.files = [file('a.wav', tone(1900, 32000, 1))]; d.answer = null; assert.equal(await run('Import')(d.api), false); assert.equal(d.writes().length, 0);
  d.to(/Replace sound 2/); let n = 0;
  for (const [cut, re] of [[(b) => (b[4] === 0x43 && ++n === 2 ? [u8(msg(0x24))] : null), /refused/], [(b) => { if (b[4] !== 0x43) return null; const r = x.tell(b); x.wave[2600] = 0x123; return r; }, /read back different/], [(b) => { if (b[4] === 0x43 && d.writes().length === 2) d.api.g.job.stop(); return null; }, null]]) {
    d.errors.length = d.sent.length = 0; d.cut = cut; await run('Import')(d.api); d.cut = null; if (re) assert.match(d.errors[0] ?? '', re); else assert.deepEqual(d.errors, []);
    assert.ok(!d.writes().some((b) => b[4] === 0x44 || b[4] === 0x45)); await run('Put back')(d.api); equal(x, start, String(re));
  }
  // the unit changed while the dialog was open
  const go = d.answer; d.answer = (f, t) => { if (/^Send/.test(t)) x.tell(M.setList(ctx, 1, [])); return go(f, t); }; d.errors.length = d.sent.length = 0; await run('Import')(d.api); assert.match(d.errors[0], /changed in the meantime/); assert.equal(d.writes().length, 0);
  // full banks, and one that is not laid out as the unit does it
  for (const b of [0, 1, 2, 3]) x.tell(M.setList(ctx, b, [{ name: 'BIG', words: WORDS, start: 0 }])); const e = desk(x); e.files = [file('a.wav', tone(99, 32000, 1))]; await assert.rejects(run('Import')(e.api), /banks of the DSM-1 are full/); x.tell(M.setList(ctx, 0, [{ name: 'GAP', words: 50, start: 7 }])); await assert.rejects(run('Import')(e.api), /one behind the other/);
  assert.throws(() => W.readSide(new TextEncoder().encode('{"format":"korg-dsm1-multisound","version":2,"files":[]}')), /newer version/); assert.equal(W.readSide(u8([1])), null);
});

test('DSM-1 wave memory messages: only those inside a bank are built or passed on from a file', () => {
  for (const bad of [() => M.wave(ctx, 0, WORDS - 1, [1, 2]), () => M.wave(ctx, 4, 0, [1]), () => M.wave(ctx, 0, 0, []), () => M.pcm(ctx, 0, 5, 5), () => M.pcm(ctx, 0, 9, 5), () => M.copyWave(ctx, { bank: 0, start: 0 }, { bank: 1, start: 0 }, 100), () => M.reverseWave(ctx, 0, WORDS - 5, 6)]) assert.throws(bad);
  const good = u8(M.wave({ channel: 3 }, 2, WORDS - 3, [1, 0xfff, 0x800])); assert.equal(fnOf(good), 0x43); eq(P.wordsIn(good), [1, 0xfff, 0x800]); assert.equal(def.skipOnSend(good), null); assert.match(def.sendQuestion([good]), /samples in bank 3 of the DSM-1/); assert.deepEqual(def.rewriteOnSend(good, ctx), [M.play(ctx), M.wave(ctx, 2, WORDS - 3, [1, 0xfff, 0x800])]); assert.match(def.describe(good), /bank 3, 3 words/);
  const sum = good.slice(); sum[14] ^= 4; for (const m of [sum, u8([...good.slice(0, -4), 0xf7]), u8(msg(0x43, 4, ...T(0), ...T(1), 0, 0, 5)), u8(msg(0x14, 0, ...T(9), ...T(9))), u8(msg(0x1e, 2, 0, ...T(0), ...T(9), 0, 0)), u8(msg(0x1e, 3, 0, ...T(0), ...T(0))), u8(msg(0x1e, 1, 1, ...T(0), 0, ...T(0), ...T(100)))]) { assert.equal(fnOf(m), null); assert.match(def.skipOnSend(m), /wave memory/); }
  assert.ok(def.isRequest(u8(M.pcm(ctx, 0, 0, 5)))); assert.match(def.skipOnSend(u8(M.reverseWave(ctx, 0, 0, 5))), /operation/);
});

test('DSM-1, the unit\'s own program: what 14, 43 and 1E do at the edges, and at a slower clock', emu, () => {
  const x = real(), bytes = (at, n) => [...part(x, 0, at, n)], code = (m, l) => x.tell(m, l)[0]?.[4]; assert.equal(code(M.wave(ctx, 0, 0, [1])), 0x24, 'not outside Play mode'); x.tell(M.play(ctx)); x.wave.fill(0x800);
  assert.equal(code(M.wave(ctx, 3, WORDS - 700, values(700, 1))), 0x23); eq(part(x, 3, WORDS - 700, 700), values(700, 1)); eq(P.wordsIn(x.tell(M.pcm(ctx, 3, WORDS - 700, WORDS))[0]), values(700, 1));
  const ram = x.u.ram(0xa000, 0x3c00), wrong = M.wave(ctx, 0, 100, [1, 2, 3]); wrong[wrong.length - 2] ^= 1; assert.equal(code(wrong), 0x24); assert.deepEqual(bytes(100, 3), [1, 2, 3], 'a wrong sum is refused, but the words are in the memory');
  const cut = [...M.wave(ctx, 0, 200, [1, 2, 3, 4]).slice(0, 16), 0xf7]; assert.equal(code(cut), 0x24); assert.deepEqual(bytes(200, 4), [1, 2, 0x800, 0x800], 'a cut one: what came is written, the rest stays'); assert.equal(code(M.mode(ctx)), 0x42, 'and it goes on');
  assert.equal(code(msg(0x1e, 4, 0, 0)), 0x24); assert.equal(code(msg(0x1e, 1, 0, 0)), 0x24); const now = x.u.ram(0xa000, 0x3c00); assert.ok(now.filter((v, i) => v !== ram[i] && i < 0x1400 + 301 * 32 && i > 0x204).length === 0, 'programs, combinations and settings stay');
  x.u.mainClock(1); assert.equal(code(M.wave(ctx, 1, 0, values(3000, 2))), 0x23); eq(part(x, 1, 0, 3000), values(3000, 2), 'at 1 MHz (the unit has 6.144) not a word is lost');
  // an end that is not behind the start: it sends without an end and hears nothing (never sent by the editor)
  x.u.mainClock(6.144); x.u.sent(); x.u.voice.midiIn(msg(0x14, 0, ...T(9), ...T(9))); x.u.run(3000); x.u.voice.midiIn(M.mode(ctx)); x.u.run(3000); const a = x.u.sent(); assert.ok(a.length > 15000 && !a.includes(0xf7));
});

test('DSM-1, the unit\'s own program: imported multisounds reach its voices and its disk', emu, async () => {
  const x = real(), { u } = x; fill(x, [['ONE']]); const prog = P.initProgram(); prog[0] = 1; for (const m of [M.dump(ctx, prog), M.write(ctx, 0), M.combi(ctx, P.initCombi()), M.selectProgram(ctx, 0)]) { x.tell(m); u.run(300); }
  const d = desk(x); d.files = [file('Pad.wav', tone(3000, 32000, 1, { start: 640, end: 2999 }))]; d.to(/New multisound B1-MS2/); await run('Import')(d.api); assert.deepEqual(d.errors, []); u.run(400);
  const voices = () => u.vm.slice(0x7180, 0x7e00), heard = voices(); x.tell(M.combi(ctx, P.initCombi())); u.run(400); x.tell(M.value(ctx, 0, prog), 20); u.run(400); eq(heard, voices(), 'the voices have the place a new selection gives them');
  const keys = (s, ms = 400) => { for (const k of s.split(' ')) { u.press(k, 45); u.run(k[0] === 'F' ? 500 : 80); } u.run(ms); }; u.put(D.emptyDisk()); keys('F4 1 D1 7 C0'); keys('C1'); for (let i = 0; i < 60 && !/Saving Completed/.test(u.lcd().join(' ')); i++) u.run(500);
  const s = D.openDisk(u.image); assert.deepEqual(s.sets.map((q) => [q.name.toUpperCase(), q.words]), [['PAD', 3000]], u.lcd().join('/')); eq(D.wordsOf(s, s.sets[0]), part(x, 0, 1600, 3000)); assert.ok(P.sameMultisound(s.sets[0].d, x.ms(1)));
});
