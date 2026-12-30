// The Korg DSS-1's samples as WAV files and back (js/devices/defs/korg-dss1-wav.js), with the demo unit and, when its images
// are on this computer, with the unit's own system program 3.6 (tools/korg/dss1/check.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dss1.js';
import * as P from '../js/devices/defs/korg-dss1-params.js';
import * as W from '../js/devices/defs/korg-dss1-wav.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { installFakeDom } from './helpers/fakedom.js';
import { step } from './helpers/random.js';

installFakeDom();
const TOOL = '../tools/korg/dss1/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null, emu = { skip: !K?.have() };
const { M, fnOf, SOUND_AT, SOUND_SIZE } = P, [, multisound] = def.objects, { stateOf } = def._test, u8 = (x) => Uint8Array.from(x), ctx = { channel: 0 };
let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), eq = (a, b, m) => assert.ok(same(a, b), m ?? 'the same');
const run = (label) => multisound.actions.find((a) => a.label.startsWith(label)).run, file = (name, bytes) => ({ name, arrayBuffer: async () => u8(bytes).buffer });
const p = (k) => multisound.params.find((q) => q.key === k);

/** The two units behind one face: tell(bytes) -> its messages; the wave memory, a multisound's bytes, the list. */
const split = (b) => { const out = []; let at = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(u8(b.slice(at, i + 1))); at = i + 1; } }); return out; };
const demo = () => { const s = def.simulate(); return { tell: (b) => s.handle(u8(b)), wave: s.state.wave, bits: 0, ms: (n) => s.state.ms[n], s }; };
function real() {
  const u = new K.Unit(); u.play(); u.u.wave.fill(0x8000);
  return { u, tell: (b) => (b[4] === 0x13 ? split([...u.tell(b, 60)]) : split([...u.ask(b, 4000)])), wave: u.u.wave, bits: 2, ms: (n) => u8(u.ram(0xe000 + 349 * n, 349)), full: () => [u.ram(0xe000, 349 * 16), u.ram(0xbd08, 177)] };
}
const words = (x, from, n) => Uint16Array.from(x.wave.subarray(from, from + n), (v) => v >> x.bits);
function desk(x) {
  const subs = new Set(), sent = [], said = [], errors = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), d = { files: [], answer: {}, zip: null, form: null, cut: null, data: null, confirm: true };
  const answer = (b) => { sent.push(u8(b)); const r = d.cut?.(b) ?? x.tell(b); setTimeout(() => r.forEach((m) => [...subs].forEach((f) => f(m))), 0); };
  const g = { get ctx() { return fresh(); }, def, entry: { model: 'DSS-1' }, client: { drain: async () => {} }, transport: { send: answer, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } }, emit() {}, setBusy() {}, on: () => () => {}, setSlotName() {}, error: (e) => errors.push(e.message) };
  const api = { g, get ctx() { return fresh(); }, get data() { return d.data ?? P.initMultisound(); }, setData(v) { d.data = v; }, refresh() {}, toast: (t) => said.push(t), confirm: async () => d.confirm, save: (b) => { d.zip = b; }, pick: async () => d.files,
    form: async (title, fields, _ok, note) => { d.form = { title, fields, note, places: fields.find((f) => f.key === 'place')?.options.map((o) => o.label) }; return d.answer && { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...d.answer }; },
    send: (l) => l.forEach((m) => { sent.push(u8(m)); x.tell(m); }), request: async (b, match, decode) => { sent.push(u8(b)); return decode(x.tell(b).find(match)); } };
  return Object.assign(d, { api, sent, said, errors, st: () => stateOf(fresh()), open: async (n) => { d.data = await multisound.slots.fetch(api, 0, n); }, writes: () => sent.filter((b) => [0x43, 0x44, 0x45].includes(b[4])) });
}
/** A multisound with sounds of the given sizes, each with start, length and loop points of its own. */
function made(name, sizes, loop = 0) {
  const d = P.withMsName(P.initMultisound(), name), put = P.putWord24; let from = 0; put(d, 8, sizes.reduce((a, b) => a + b, 0)); d[11] = sizes.length | (loop << 6);
  sizes.forEach((n, i) => { const at = SOUND_AT + SOUND_SIZE * i; d.set([40 + 9 * i, 30 + 7 * i, 50 + i, 64 - i, 60 - i], at); put(d, at + 5, n); put(d, at + 8, from + i); put(d, at + 11, n - 2 * i); put(d, at + 14, from + 5 * i); put(d, at + 17, n - 7 * i); d[at + 20] = ((i & 1) << 6) | (i & 3); from += n; });
  d[12] = P.highestShift(d); return d;
}
/** Fills a unit with multisounds and random words. */
function fill(x, list) {
  x.tell(M.play(ctx)); assert.equal(fnOf(x.tell(M.setList(ctx, list.map((d) => ({ name: P.msName(d), words: P.word24(d, 8) }))))[0]), 0x23);
  list.forEach((d, i) => assert.equal(fnOf(x.tell(M.msDump(ctx, i, d))[0]), 0x23)); const n = list.reduce((a, d) => a + P.word24(d, 8), 0);
  for (let i = 0; i < n + 3000 && i < P.WORDS; i++) x.wave[i] = (rnd(4096) << 2) << x.bits;
  return list;
}
const listOf = (x) => P.listOf(x.tell(M.list(ctx))[0]), used = (d) => d.subarray(0, SOUND_AT + SOUND_SIZE * P.soundsOf(d));
const tone = (n, hz, ch, loop) => new Uint8Array(writeWav(Array.from({ length: ch }, () => Int16Array.from({ length: n }, (_, i) => 12000 * Math.sin(i / 11))), hz, loop));

async function thereAndBack(x, y) {
  const a = fill(x, [made('KICK', [300, 200]), made('SET 2', [700, 0, 900, 512], 1), made('TAIL', [400])]), b = fill(y, [made('ONE', [1000]), made('TWO', [2112], 1), made('LAST', [150, 150])]);
  const d = desk(x); await d.open(1); await run('Save')(d.api); assert.deepEqual(d.errors, []); assert.ok(d.zip); assert.equal(d.writes().length, 0, 'reading writes nothing');
  const zip = await readZip(new BytesSource(d.zip, 'a.zip')); assert.deepEqual(zip.entries.map((e) => e.name), ['SET_2-01.wav', 'SET_2-03.wav', 'SET_2-04.wav', 'SET_2.json'], 'a sound without words has no file');
  const w = parseWav((await zip.read(zip.entries[2])).slice().buffer); assert.equal(w.sampleRate, 48000); assert.equal(w.channels[0].length, 512); assert.equal(w.loop.start, 15); assert.equal(w.loop.end, 15 + 512 - 21 - 1);
  const want = words(x, 500, 2112), before = { wave: u8(new Uint8Array(y.wave.slice(0, 6000).buffer)), ms: [0, 1, 2, 3].map((n) => u8(used(y.ms(n)))), list: listOf(y), full: y.full?.() };
  // a new multisound behind the others, or one of the same length, or the last one
  for (const [place, n, from] of [['0', 3, 3412], ['1', 1, 1000], ['2', 2, 3112]]) {
    const e = desk(y); e.files = [file('SET 2.zip', d.zip)]; e.answer = { place }; await run('Import')(e.api);
    assert.deepEqual(e.errors, []); assert.deepEqual(e.form.places, ['New multisound 04', 'Replace 02 TWO', 'Replace 03 LAST']);
    eq(words(y, from, 2112), want, `${place}: the words`); eq(used(y.ms(n)), used(a[1]), 'the settings'); assert.equal(e.st().ms, n);
    assert.deepEqual(listOf(y), Object.assign(before.list.map((q) => ({ ...q })), { [n]: { name: 'SET 2', words: 2112 } })); eq(words(y, 0, from), Uint16Array.from(new Uint16Array(before.wave.buffer).subarray(0, from), (v) => v >> y.bits), 'the words before it');
    [0, 1, 2].filter((i) => i !== n).forEach((i) => eq(used(y.ms(i)), used(b[i]), 'the others')); assert.match(e.said.at(-1), /same samples/);
    assert.ok(e.writes().every((m) => m[4] !== 0x43 || m.length <= 250), 'short enough for its queue'); const kinds = e.writes().map((m) => m[4]); assert.equal(kinds.lastIndexOf(0x43) < kinds.indexOf(0x44), true, 'the settings last'); assert.ok(e.sent.findIndex((m) => m[4] === 0x14) < e.sent.findIndex((m) => m[4] === 0x43), 'a copy first');
    await run('Put back')(e.api); assert.deepEqual(e.errors, []); eq(new Uint8Array(y.wave.slice(0, 6000).buffer), before.wave, `${place}: put back`); assert.deepEqual(listOf(y), before.list); [0, 1, 2].forEach((i) => eq(used(y.ms(i)), before.ms[i]));
    if (y.full) eq(y.full()[1].subarray(0, 34), before.full[1].subarray(0, 34)); assert.match(e.said.at(-1), /Put back/); await run('Put back')(e.api); assert.match(e.said.at(-1), /No samples were sent/);
  }
  assert.ok([...d.sent].every((m) => (m[0] & 0xf0) !== 0xc0 && fnOf(m) !== null), 'only messages of the right form');
}
test('DSS-1 WAV: saved and imported into another unit: the same words, settings and list; Put back', () => thereAndBack(demo(), demo()));
test('DSS-1 WAV: the same in the unit\'s own program', emu, () => thereAndBack(real(), real()));

async function newSounds(x) {
  const list = fill(x, [made('ONE', [1000]), made('TWO', [600, 2000, 700])]), d = desk(x); if (x.u) { x.u.u.press('F5', 45); x.u.u.run(300); } // from another mode
  d.files = [file('My "Kick" 1.wav', tone(4410, 44100, 2, { start: 441, end: 4409 }))]; await run('Import')(d.api); assert.deepEqual(d.errors, []);
  assert.deepEqual(d.form.places, ['New multisound 03']); const m = x.ms(2), n = P.word24(m, 8);
  assert.equal(n, 4800, '48 kHz, the nearest at or above'); assert.deepEqual([P.msName(m), P.soundsOf(m), readParam(m, p('loop')), readParam(m, p('rate0')), readParam(m, p('loopStart0')), readParam(m, p('loopStart0')) + readParam(m, p('loopLength0')), readParam(m, p('size0'))], ['MY KICK', 1, 1, 3, 480, 4800, 4800]);
  const got = words(x, 4300, n); assert.ok(got.every((v) => !(v & 3)), '12 bits'); assert.ok(Math.max(...got) > 11000 && Math.min(...got) < 5400); assert.deepEqual(listOf(x).map((e) => e.name), ['ONE', 'TWO', 'MY KICK']);
  // a sound of the open multisound: only those it fits in, silence behind it, the others stay
  await d.open(1); const was = x.wave.slice(0, 9100); d.files = [file('a.wav', tone(650, 24000, 1))]; d.answer = { place: '1' }; await run('Import')(d.api); assert.deepEqual(d.errors, []);
  assert.deepEqual(d.form.places, ['New multisound 04', 'Replace sound 2 of 02 TWO', 'Replace sound 3 of 02 TWO']);
  const t = x.ms(1); assert.deepEqual(['start1', 'length1', 'loopStart1', 'loopLength1', 'size1', 'rate1', 'transpose1', 'tune1'].map((k) => readParam(t, p(k))), [0, 650, 0, 650, 2000, 1, 1, -13]);
  assert.equal(P.word24(t, SOUND_AT + SOUND_SIZE + 8), 600, 'start counts from the multisound'); assert.ok(words(x, 1600 + 650, 1350).every((v) => v === 0x2000)); eq(x.wave.slice(0, 1600), was.slice(0, 1600)); eq(x.wave.slice(3600, 9100), was.slice(3600));
  for (const s of [0, 2]) eq(t.subarray(SOUND_AT + SOUND_SIZE * s, SOUND_AT + SOUND_SIZE * (s + 1)), list[1].subarray(SOUND_AT + SOUND_SIZE * s, SOUND_AT + SOUND_SIZE * (s + 1)));
  return x;
}
test('DSS-1 WAV: new sounds: a new multisound, or in the place of a sound', () => newSounds(demo()));
test('DSS-1 WAV: new sounds in the unit\'s own program: its page and its voices agree', emu, async () => {
  const x = await newSounds(real()), { u } = x; u.play();
  const prog = P.initProgram(); prog[P.BY_KEY.get('ms1').offset] = 1; prog[P.BY_KEY.get('ms2').offset] = 2; u.ask(M.dump(ctx, prog)); u.u.run(300);
  const at = (a) => { const r = u.ram(a, 11), w = (i) => r[i] | (r[i + 1] << 8) | ((r[i + 2] & 15) << 16); return [w(2), w(5), w(8)]; }; // what the voices get: start, end, loop start
  assert.equal(at(0xb610 + 11)[0], 1600, 'sound 2 of multisound 2 begins behind multisound 1 and sound 1'); assert.deepEqual(at(0xb6c0), [4300, 4300 + 4800, 4300 + 480]);
  u.u.press('F4', 45); u.u.run(300); for (const k of ['1', 'A+', 'ENTER', '4']) { u.u.press(k, 45); u.u.run(250); }
  assert.match(u.lcd().join(' '), /SOUND START\/LENG\s+S\.S000000 S\.L000650/, 'the unit shows the start from the sound\'s own first word, as the editor');
});
test('DSS-1 WAV: up to the last word of the memory, in the unit\'s own program', emu, async () => {
  const x = real(), big = made('BIG', [P.WORDS - 3000]); x.tell(M.setList(ctx, [{ name: 'BIG', words: P.WORDS - 3000 }])); x.tell(M.msDump(ctx, 0, big)); x.wave[0] = 0x1230; x.wave[P.WORDS - 3001] = 0x4560;
  const d = desk(x); d.files = [file('end.wav', tone(3000, 32000, 1))]; await run('Import')(d.api); assert.deepEqual(d.errors, []); assert.deepEqual([x.wave[0], x.wave[P.WORDS - 3001], P.word24(x.ms(1), 8)], [0x1230, 0x4560, 3000]); assert.notEqual(x.wave[P.WORDS - 1], 0x8000); assert.notEqual(x.wave[P.WORDS - 2], 0x8000);
  d.files = [file('more.wav', tone(4000, 32000, 1))]; d.answer = { rate: '0' }; await assert.rejects(run('Import')(d.api).then(() => { throw new Error(`taken: ${d.form.places}`); }), /taken: Replace sound 1 of 02 END/); assert.equal(P.word24(x.ms(1), SOUND_AT + 11), 3000, 'at 24 kHz it fits the sound it replaces');
  d.files = [file('long.wav', tone(9000, 32000, 1))]; await assert.rejects(run('Import')(d.api), /at most/);
});

test('DSS-1 WAV: refusals, failures and stops change nothing that Put back does not restore', async () => {
  const x = demo(); fill(x, [made('ONE', [1000]), made('TWO', [3000])]); const start = x.wave.slice(0, 9000), d = desk(x), clean = (t) => { eq(x.wave.slice(0, 9000), start, t); assert.equal(listOf(x).length, 2); };
  await d.open(0); d.confirm = false; await run('Save')(d.api); assert.equal(d.zip, null); d.confirm = true; await run('Save')(d.api);
  d.files = [file('a.txt', [1])]; await assert.rejects(run('Import')(d.api), /No WAV/); d.files = [file('a.wav', tone(99, 32000, 1)), file('b.wav', tone(99, 32000, 1))]; await assert.rejects(run('Import')(d.api), /Select one sound/);
  d.files = [file('a.wav', tone(99, 32000, 1))]; d.answer = null; await run('Import')(d.api); assert.equal(d.writes().length, 0); d.answer = {};
  const zip = await readZip(new BytesSource(d.zip, 'a')), parts = []; for (const e of zip.entries) parts.push(file(e.name, await zip.read(e)));
  d.files = [parts.at(-1), file('other.wav', tone(99, 32000, 1)), file('x.wav', tone(9, 32000, 1))]; await assert.rejects(run('Import')(d.api), /Not in the selection: ONE-01.wav/);
  d.files = [parts.at(-1), file('ONE-01.wav', tone(999, 32000, 1))]; await assert.rejects(run('Import')(d.api), /Another length/); clean('refused');
  // the unit refuses a part, or a word comes back wrong: told, no settings sent, Put back restores
  for (const [cut, re] of [[(b) => (b[4] === 0x43 && b[5] ? [u8([0xf0, 0x42, 0x30, 11, 0x24, 0xf7])] : null), /refused the samples/], [(b) => { if (b[4] === 0x43) { const r = x.tell(b); x.wave[4100] = 0x2abc; return r; } return null; }, /1 words? w[a-z]+ read back different/]]) {
    d.files = [file('a.wav', tone(2500, 32000, 1))]; d.cut = cut; d.errors.length = 0; d.sent.length = 0; await run('Import')(d.api); d.cut = null;
    assert.match(d.errors[0] ?? '', re); assert.ok(!d.writes().some((b) => b[4] === 0x44 || b[4] === 0x45)); await run('Put back')(d.api); clean('put back');
  }
  // Stop in the middle of sending: no settings are sent, Put back restores
  d.errors.length = 0; d.sent.length = 0; d.said.length = 0; d.cut = (b) => { if (b[4] === 0x43 && d.writes().length === 2) d.api.g.job.stop(); return null; }; await run('Import')(d.api); d.cut = null;
  assert.deepEqual(d.errors, []); assert.deepEqual(d.writes().map((b) => b[4]), [0x43, 0x43]); assert.ok(d.writes().every((b) => b.at(-1) === 0xf7)); assert.ok(!same(x.wave.slice(0, 9000), start)); await run('Put back')(d.api); clean('stopped, put back');
  // the unit changed while the dialog was open: nothing is sent
  const form = d.api.form; d.api.form = async (...a) => { if (/^Send/.test(a[0])) x.tell(M.setList(ctx, [{ name: 'NEW', words: 5 }, { name: 'TWO', words: 3000 }])); return form(...a); };
  d.errors.length = 0; d.sent.length = 0; await run('Import')(d.api); assert.match(d.errors[0], /changed in the meantime/); assert.equal(d.writes().length, 0); clean('changed');
  for (const bad of [() => M.wave(ctx, P.WORDS - 1, [1, 2]), () => M.wave(ctx, -1, [1]), () => M.wave(ctx, 0, [])]) assert.throws(bad); assert.equal(def.skipOnSend(u8(M.wave(ctx, 0, [1]))), 'wave data', 'a file\'s own wave data stay held back');
  assert.throws(() => W.readSide(new TextEncoder().encode('{"format":"korg-dss1-multisound","version":2,"files":[]}')), /newer version/); assert.equal(W.readSide(u8([1])), null);
  const odd = made('ODD', [100]); P.putWord24(odd, 8, 50); assert.throws(() => W.soundsIn(odd), /do not agree/); const long = made('LONG', [100]); P.putWord24(long, 8, 130); // words behind the last sound
  const v = Uint16Array.from({ length: 130 }, () => rnd(16384)), back = await W.openPicked(W.multisoundFiles(long, v, 'LONG')); eq(back.values, v); eq(back.d, long);
});
