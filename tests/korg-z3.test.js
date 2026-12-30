// Korg Z3 (js/devices/defs/korg-z3*.js): settings, memory formats, messages, sounds, programs, patch banks, files, the translator.
// tests/korg-z3-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-z3.js';
import tx81z from '../js/devices/defs/yamaha-tx81z.js';
import * as P from '../js/devices/defs/korg-z3-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const { M, AT, PAT, SOUND_PARAMS, PROGRAM_PARAMS, SOUND_KEY, PROGRAM_KEY, fnOf } = P, { sound, program, bank, stateOf } = def._test, u8 = (m) => Uint8Array.from(m), list = (out) => (Array.isArray(out[0]) ? out : [out]);
function open() {
  const sim = def.simulate(), data = {}, fresh = () => ({ channel: 0, names: {}, data, loaded: new Set() }), sent = [];
  const send = (out) => { let r = []; for (const m of list(out)) { sent.push(m[4]); r = sim.handle(u8(m)) ?? r; } return r; };
  return { sim, sent, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, send, request: async (b, match, decode) => { const r = send([b]).find(match); assert.ok(r, `answer to ${b.slice(4)}`); return decode(r); } } };
}
let seed = 9; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
const anySound = () => { const d = P.initSound(); for (const p of SOUND_PARAMS) d[p.offset] = rnd(p.max + 1); return P.withName(d, `S${rnd(1e6)}`); };
const anyProgram = () => { const d = P.initProgram(); for (const p of PROGRAM_PARAMS) d[p.offset] = rnd(P.topOf(p) + 1); return d; };
const set = (d, key, v, keys = SOUND_KEY) => { writeParam(d, keys.get(key), v); return d; };

test('80 + 8 settings of a sound and 55 of a program, each in its own byte', () => {
  for (const [ps, size, first] of [[SOUND_PARAMS, 80, 8], [PROGRAM_PARAMS, 55, 0]]) {
    assert.equal(ps.length, size); assert.equal(new Set(ps.map((p) => p.key)).size, size); assert.deepEqual(ps.map((p) => p.offset).sort((a, b) => a - b), P.upTo(size).map((i) => i + first));
    for (const p of ps) { const { min, max } = paramRange(p); for (let v = min; v <= max; v++) { const d = new Uint8Array(88); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(formatParam(p, v)); } }
  }
  for (const obj of def.objects) for (const p of obj.params) assert.ok(obj.layout.some((l) => l.group === p.group), p.group);
  assert.ok(generatorOf(sound)); assert.equal(P.nameOf(P.withName(P.initSound(), 'Bell é 12345')), 'Bell   1');
  assert.equal(formatParam(PROGRAM_KEY.get('s1_transpose'), 3), '+3'); assert.equal(program.multi.columns[3].label, 'Transpose'); assert.equal(P.initProgram()[PAT.transpose], 12); assert.equal(formatParam(PROGRAM_KEY.get('s6_channel'), 0), 'Off'); assert.match(SOUND_KEY.get('m1_mul').dynamic(P.initSound()).help, /1\.00/);
});

test('memory formats: 50 and 43 bytes; the messages', () => {
  for (let i = 0; i < 100; i++) { const d = anySound(), p = anyProgram(); assert.deepEqual(P.unpackSound(P.packSound(d)), d); assert.deepEqual(P.unpackProgram(P.packProgram(p)), p); assert.deepEqual(P.soundOf(u8(M.sound({}, d))), d); assert.deepEqual(P.programOf(u8(M.program({}, p))), p); }
  assert.deepEqual([M.sound({}, anySound()).length, M.program({}, anyProgram()).length, M.bank({}, bank.init()).length], [95, 61, 14]);
  const s = P.upTo(128).map(anySound), p = P.upTo(128).map(anyProgram), b = P.upTo(8).map(() => Uint8Array.from({ length: 8 }, () => rnd(128))), all = [M.sounds({}, s), M.programs({}, p), M.banks({}, b)].map(u8);
  assert.deepEqual(all.map((m) => m.length), [12806, 11014, 70]); assert.ok(all.every((m) => m.slice(1, -1).every((x) => x < 128)));
  assert.deepEqual(P.soundsOf(all[0]), s); assert.deepEqual(P.programsOf(all[1]), p); assert.deepEqual(P.banksOf(all[2]), b);
  assert.deepEqual(M.soundValue({ channel: 2 }, P.LFO_RATE, 200), [0xf0, 0x42, 0x32, 0x1d, 0x41, 11, 1, 72, 0xf7]);
  for (const f of [() => M.writeSound({}, 128), () => M.writeProgram({}, -1), () => M.writeBank({}, 8)]) assert.throws(f);
  const wild = P.tidyProgram(new Uint8Array(55).fill(127)); assert.equal(wild[PAT.bend], 12, 'a bend range over 12 upsets the unit');
});

test('a sound: the first change sends all of it, then one message each; a program takes the sounds away', async () => {
  const x = open(), s = x.sim.state, d = await sound.fetch(x.api), change = (key, v) => { set(d, key, v); const out = sound.sendParam(SOUND_KEY.get(key), v, d, x.ctx); x.api.send(out); return out; };
  assert.notDeepEqual(s.strings[0], undefined); s.strings[3] = anySound();
  const first = change('m1_tl', 77); assert.equal(first.sendKey, null, 'never replaced in the queue'); assert.equal(first[0][4], 0x40); assert.ok(s.strings.every((v) => v[AT.tl] === 77));
  assert.equal(change('lfs', 201)[4], 0x41); assert.equal(change('c2_wave', 5)[4], 0x41); for (const v of s.strings) assert.deepEqual(v, P.kept(d));
  for (const [k, v] of [['pmd', 0], ['pms', 3], ['ams', 2], ['amd', 0], ['pmd', 20], ['pmd', 0], ['amd', 9]]) change(k, v); assert.deepEqual([...d.slice(12, 16)], [0, 3, 9, 2]); assert.deepEqual(s.strings[2], d, 'the sensitivities follow');
  const again = (why) => assert.equal(change('fb', rnd(8))[0][4], 0x40, why);
  sound.receive([0xc3, 5], d, x.ctx); again('the unit went to another program');
  const p = await program.fetch(x.api); set(p, 's2_sound', 9, PROGRAM_KEY); x.api.send(program.sendParam(PROGRAM_KEY.get('s2_sound'), 9, p, x.ctx)); assert.deepEqual(s.strings[1], s.sounds[9]); again('a sound number loads the sounds');
  set(p, 's2_level', 3, PROGRAM_KEY); assert.deepEqual(program.sendParam(PROGRAM_KEY.get('s2_level'), 3, p, x.ctx), [0xf0, 0x42, 0x30, 0x1d, 0x59, 50, 3, 0xf7]); assert.equal(change('fb', 1)[4], 0x41, 'a level does not');
  x.api.send(program.slots.recall(0, 4, x.ctx)); assert.deepEqual(s.program, s.programs[4]); again('a program change');
  assert.equal(sound.nameField.send(d, x.ctx)[0][4], 0x40); assert.deepEqual(sound.receive(u8(M.sound({}, d)), null, x.ctx), d);
});

test('sounds: read once, played by sending, stored', async () => {
  const x = open(), s = x.sim.state, { slots } = sound, names = [];
  await slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[2], 'Pluck');
  x.sent.length = 0; const d = await slots.fetch(x.api, 0, 40); assert.deepEqual(P.kept(d), P.kept(s.sounds[40])); assert.deepEqual(x.sent, [0x40], 'the list is not read again'); assert.ok(s.strings.every((v) => v[0] === d[0]));
  await slots.play(x.api, 0, 41); assert.deepEqual(s.strings[5], P.kept(s.sounds[41]));
  const e = anySound(); x.api.send(slots.store(0, 41, x.ctx, e)); assert.deepEqual(s.sounds[41], P.kept(e)); x.sent.length = 0; assert.deepEqual(await slots.fetch(x.api, 0, 41), P.kept(e)); assert.deepEqual(x.sent, [0x40]);
  sound.receive(u8([0xf0, 0x42, 0x30, 0x1d, 0x26, 0xf7]), e, x.ctx); assert.equal(stateOf(x.ctx).sounds, null, 'after a refusal it reads again');
});

test('programs and patch banks: read, stored, their words in the lists; string 6 sent again', async () => {
  const x = open(), s = x.sim.state, p = await program.slots.fetch(x.api, 0, 7); assert.deepEqual(p, s.programs[7]); assert.deepEqual(s.program, p);
  const e = anyProgram(), out = program.slots.store(0, 90, x.ctx, e); assert.deepEqual(out.map((m) => m[4]), [0x49, 0x59, 0x0a]); assert.deepEqual(out[1].slice(5, 7), [12, e[12]]); x.api.send(out); assert.deepEqual(s.programs[90], e);
  const words = [], ctx = { names: { sound: new Map([['0:3', 'Air'], ['0:10', 'Glas 11']]) } }; await program.slots.scanBank({ ...x.api, ctx, request: x.api.request }, 0, (i, w) => { words[i] = w; }); assert.equal(words[3], '1-4 Air | 5-6 Glas 11'); assert.equal(words[1], 'Sound 2');
  const b = await bank.slots.fetch(x.api, 0, 2); assert.deepEqual([...b], [16, 17, 18, 19, 20, 21, 22, 23]); b[0] = 99; const o = bank.sendParam(bank.params[0], 99, b, x.ctx); assert.equal(o.sendKey, 'bank:all'); x.api.send(o); assert.deepEqual(s.bank, b);
  x.api.send(bank.slots.store(0, 5, x.ctx, b)); assert.deepEqual(s.banks[5], b); assert.deepEqual(await bank.fetch(x.api), b);
  assert.equal(program.multi.count, 6); assert.equal(program.multi.on(0, set(P.initProgram(), 's1_channel', 0, PROGRAM_KEY)), false);
});

test('files: a complete dump, single sounds, what is sent back', () => {
  const x = open(), s = x.sim.state, msgs = def.fullDump.map((step) => { const r = x.api.send(def.requests.find((q) => q.label === step.request).bytes(x.ctx)); assert.ok(step.accept(r[0])); assert.ok(step.entry); return r[0]; });
  const items = def.libraryItems(msgs); assert.equal(items.length, 264); assert.equal(items[2].name, 'Pluck'); assert.match(def.sendQuestion(msgs), /all 128 sounds and all 128 programs and all 8 patch banks/);
  const was = structuredClone({ a: s.sounds, b: s.programs, c: s.banks }); s.sounds = was.a.map(() => P.initSound()); s.programs = was.b.map(() => P.initProgram()); s.banks = was.c.map(() => bank.init());
  const go = (l) => { for (const m of l) for (const y of def.rewriteOnSend(u8(m), x.ctx) ?? [m]) { const r = x.sim.handle(u8(y)), w = def.awaitOnSend(u8(y)); if (fnOf(u8(y)) !== 0x59) assert.ok(r.some((z) => w.answer(z) && w.ok(z)), String(y[4])); } };
  go(msgs); assert.deepEqual({ a: s.sounds, b: s.programs, c: s.banks }, was);
  s.sounds[33] = P.initSound(); s.programs[5] = P.initProgram(); s.banks[7] = bank.init(); for (const k of [33, 128 + 5, 256 + 7]) go(items[k].msgs); assert.deepEqual({ a: s.sounds, b: s.programs, c: s.banks }, was);
  assert.equal(def.libraryItems(items[33].msgs.map(u8))[0].label, 'Sound 34'); assert.match(def.sendQuestion(items[33].msgs.map(u8)), /sound 34 /); assert.equal(def.sendQuestion([u8(M.sound({}, anySound()))]), null);
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x1d, 0x0f, 8, 0xf7])), /outside/); assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x1d, 0x40, 0, 0xf7])), /damaged/); assert.ok(def.skipOnSend(u8(M.soundValue({}, 40, 1)))); assert.equal(def.skipOnSend(msgs[0]), null);
  const other = def.rewriteOnSend(u8(M.sound({ channel: 5 }, was.a[1])), { channel: 2, data: {} }); assert.equal(other[0][2], 0x32, 'on the channel selected now');
  assert.equal(def.describe(u8(M.soundValue({}, P.LFO_RATE, 200))), 'LFO Rate = 200'); assert.equal(def.describe(u8(M.programValue({}, 31, 0))), 'String 1 Playing Bend Range = Chromatic'); assert.equal(def.describe(u8(M.writeBank({}, 1))), 'write into patch bank 2');
  assert.equal(def.recognise(u8([0xf0, 0x42, 0x30, 0x13, 0x10, 0xf7])), false); for (const o of def.objects) { const d = o.init(); assert.deepEqual(o.fromSyx([u8(o.toSyx(d, {}))]), d); }
});

test('translator: itself exactly; by way of a TX81Z voice and of the common sound', () => {
  for (let i = 0; i < 30; i++) { const d = anySound(), p = anyProgram(); assert.deepEqual(sound.fromCommon(sound.toCommon(d), sound.init()).data, d); assert.deepEqual(program.fromCommon(program.toCommon(p), program.init()).data, p); }
  const voice = tx81z.objects.find((o) => o.key === 'voice'), same = [P.ALG, P.FB, P.LFO_WAVE, P.PMS, P.AMS, ...['wave', 'mul', 'fine', 'dt1', 'dt2', 'ar', 'd1r', 'sl', 'd2r', 'rr', 'ks', 'ame', 'shift'].flatMap((k) => P.upTo(4).map((i) => AT[k] + i))];
  for (let i = 0; i < 30; i++) {
    const d = anySound(); for (let o = 0; o < 4; o++) { d[AT.rr + o] ||= 1; if (!d[AT.mul + o]) d[AT.fine + o] &= 7; if (d[AT.dt1 + o] === 4) d[AT.dt1 + o] = 0; }
    const c = sound.toCommon(d); delete c.extra.z3; const back = sound.fromCommon(voice.toCommon(voice.fromCommon(c, voice.init()).data), sound.init());
    for (const k of same) assert.equal(back.data[k], d[k], `setting ${k}`); for (let o = 0; o < 4; o++) assert.ok(Math.abs(back.data[AT.tl + o] - d[AT.tl + o]) <= (d[AT.tl + o] < 80 ? 1 : 3), `level ${d[AT.tl + o]}`);
    assert.equal(P.nameOf(back.data), P.nameOf(d)); assert.ok(back.report.mapped.length);
  }
  const r = sound.fromCommon({ model: 1, kind: 'patch', name: 'Saw lead', osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }], ampEnv: { a: 0.01, d: 0.3, s: 0.6, r: 0.2 }, voice: { mode: 'mono', portamento: 0.3, bendUp: 2 } }, sound.init());
  assert.equal(P.nameOf(r.data), 'Saw lead'); assert.deepEqual(P.tidySound(r.data), r.data); assert.ok(r.report.dropped.length || r.report.approximated.length);
  const m = program.fromCommon({ kind: 'performance', parts: [{ channel: 3, level: 1, transpose: 24 }, { on: false }, ...P.upTo(7).map((i) => ({ channel: i, level: 0.5 }))], effects: { reverb: { level: 0.4 }, chorus: { level: 0.4 } } }, program.init());
  assert.equal(m.data[PAT.channel], 4); assert.equal(m.data[PAT.transpose], 24); assert.equal(m.data[PAT.reverb], 1); assert.ok(m.report.dropped.some((t) => /2 parts/.test(t))); assert.ok(m.report.dropped.some((t) => /reverb/.test(t))); assert.ok(m.report.approximated.some((t) => /24 semitones as 12/.test(t)));
});
