// Korg DVP-1 (js/devices/defs/korg-dvp1*.js, on korg-dw8000-def.js): settings, messages, programs, files, the translator.
// tests/korg-dvp1-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-dvp1.js';
import dw8 from '../js/devices/defs/korg-dw8000.js';
import { PARAMS, M, BY_KEY, G, USED_IN, OFF, SIZE, initProgram, tidy, fnOf, summary, noteName } from '../js/devices/defs/korg-dvp1-params.js';
import { readParam, writeParam, paramRange, paramBits } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; }, get = (d, k) => readParam(d, BY_KEY.get(k));
const [program] = def.objects, u8 = (m) => Uint8Array.from(m);
const valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
function open() {
  const sim = def.simulate(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), said = [];
  const send = (out) => { let r = []; for (const m of Array.isArray(out[0]) ? out : [out]) r = sim.handle(u8(m)) ?? r; return r; };
  return { sim, said, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send, toast: (t) => said.push(t), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r); return decode(r); } } };
}

test('the 38 settings: every value in its own bits, the panel numbers, nothing the panel cannot set', () => {
  assert.equal(PARAMS.length, 38); assert.equal(BY_KEY.size, 38); assert.equal(program.size, 24);
  const bits = new Set(); for (const p of PARAMS) for (let b = 0; b < paramBits(p); b++) { const at = `${p.offset}.${p.shift + b}`; assert.ok(!bits.has(at), at); bits.add(at); }
  const base = initProgram(); assert.deepEqual(tidy(base), base);
  for (const p of PARAMS) for (const v of valuesOf(p)) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`); }
  assert.deepEqual(PARAMS.filter((p) => p.panel).map((p) => p.panel), [11, 12, 13, 14, 15, 16, 21, 31, 32, 33, 34, 35, 36, 41, 42, 43, 44, 45, 46, 47, 48, 51, 52, 53, 54, 55, 56, 57, 58, 61, 62, 71, 72, 73, 74]);
  for (const p of PARAMS.filter((x) => x.panel)) assert.ok(p.help.endsWith(`Panel: ${p.panel}.`), p.key);
  const wild = tidy(new Uint8Array(SIZE).fill(127));
  assert.deepEqual(['shift', 'track', 'window', 'bendPitch', 'keyNote', 'coarse', 'fine', 'cEffect', 'note1'].map((k) => get(wild, k)), [-1, 0, 8, 12, 84, -1, 99, 3, -1]);
  assert.deepEqual([...wild].map((b, i) => b & ~[0x7f, 0x77, 0x7f, 0x3f, 0x1f, 15, 15, 15, 15, 15, 15, 0x1f, 0x1f, 0x7f, 0x7f, 0x3f, 3, 0x7f, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 15][i]), new Array(SIZE).fill(0), 'no spare bit');
  assert.deepEqual(get(tidy(set(initProgram(), { shift: -15 }).fill(0x10, 0, 1)), 'shift'), -15, 'the panel stops at 15 below');
  assert.equal(get(tidy(new Uint8Array(SIZE)), 'keyNote'), 24); assert.equal(noteName(24), 'C1'); assert.equal(noteName(61), 'C#4');
  assert.ok(generatorOf(program));
});

test('chord notes: bit 5 sounds the note, Off keeps what the unit has', () => {
  const p = BY_KEY.get('note3'), d = initProgram();
  assert.equal(readParam(d, p), OFF); assert.equal(d[20], 0); writeParam(d, p, OFF); assert.equal(d[20], 0, 'already off: untouched');
  writeParam(d, p, -12); assert.equal(d[20], 0x34); writeParam(d, p, 12); assert.equal(d[20], 0x2c); writeParam(d, p, 0); assert.equal(d[20], 0x20);
  writeParam(d, p, OFF); assert.equal(d[20], 0x13, 'the panel\'s own "--" below -12'); assert.equal(readParam(d, p), OFF);
  for (const b of [0x00, 0x0d, 0x13, 0x1f, 0x2d, 0x33]) { d[20] = b; assert.equal(readParam(d, p), OFF, b.toString(16)); assert.equal(tidy(d)[20], b & 0x1f); }
  assert.equal(p.options.length, 26); assert.equal(p.options[0][1], 'Off');
});

test('the page shows the groups the mode uses, as the panel does', () => {
  const shown = (mode) => [...new Set(PARAMS.filter((p) => !p.dynamic?.(set(initProgram(), { mode })).hidden).map((p) => p.group))];
  const always = [G.mode, G.chorus, G.unison], voice = [G.formant, G.bypass, G.pitchEg, G.dcaEg, G.mg, G.bend, G.porta];
  assert.deepEqual(shown(0).sort(), [...always, ...voice].sort()); assert.deepEqual(shown(2).sort(), [...always, ...voice, G.wave].sort());
  assert.deepEqual(shown(1).sort(), [...always, G.harm, G.chord].sort()); assert.deepEqual(shown(3).sort(), [...always, G.shift].sort());
  assert.ok(BY_KEY.get('mode').relayout); assert.deepEqual(Object.keys(USED_IN).length, 11);
  assert.deepEqual(program.layout.map((l) => l.group).sort(), Object.values(G).sort(), 'every group has its place');
});

test('messages: the channel in them, packed bytes whole, no write outside the 64 programs', () => {
  const ctx = { channel: 4 }, d = initProgram(), m = program.toSyx(d, ctx);
  assert.deepEqual([m.length, ...m.slice(0, 5)], [30, 0xf0, 0x42, 0x34, 9, 0x40]); assert.deepEqual(program.fromSyx([u8(m)]), d);
  set(d, { shift: -3, track: 2 }); assert.deepEqual(program.sendParam(BY_KEY.get('track'), 2, d, ctx), [0xf0, 0x42, 0x34, 9, 0x41, 0, 0x5d, 0xf7]);
  assert.equal(def.describe(u8(M.value(ctx, 0, 0x5d))), 'Formant Shift = -3, Formant KBD Track = 2 Full'); assert.equal(def.describe(u8(M.value(ctx, 23, 0x0a))), 'Mode = Int Wave, Chorus = On, Unison = Off');
  assert.equal(def.describe(u8(M.value(ctx, 17, 61))), 'Harmonize Key Note = C#4'); assert.equal(def.describe(u8(M.value(ctx, 19, 0x3f))), 'Chord Note 2 = -1');
  assert.deepEqual(program.slots.recall(0, 9, ctx), [0xc4, 9]); assert.deepEqual(M.which(ctx), [0xf0, 0x42, 0x44, 0xf7]);
  for (const n of [64, -1, NaN]) assert.throws(() => M.write(ctx, n));
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 9, 0x11, 64, 0xf7])), /outside/);
  assert.ok(def.recognise(u8(m)) && !dw8.recognise(u8(m))); assert.ok(!def.recognise(u8(dw8.objects[0].toSyx(dw8.objects[0].init(), {}))));
  for (const fn of [0x70, 0x78]) assert.equal(fnOf([0xf0, 0x42, 0x30, 9, fn, 0xf7]), null, 'the service functions are not the editor\'s');
  assert.equal(def.gapAfter(u8(M.value(ctx, 0, 1))), 40); assert.equal(def.gapAfter(u8(m)), 150); assert.equal(def.gapAfter(u8(M.select(ctx, 1))), 0);
  assert.equal(program.sendAll.memory, false, 'a whole program goes into the edit buffer: nothing in memory changes'); assert.equal(program.sendAll.question, undefined);
});

test('reading, storing, the WRITE switch, Read names, a complete dump and back', async () => {
  const x = open(), s = x.sim.state, { slots } = program, keep = s.programs.map((d) => d.slice()), names = [];
  assert.deepEqual(await slots.fetch(x.api, 0, 12), keep[12]);
  const d = set(initProgram(), { mode: 2, wave: 5, unisonOn: 1 }); x.api.send(slots.store(0, 20, x.ctx, d)); assert.deepEqual(s.programs[20], d); assert.ok(await slots.stored(x.api, 0, 20, d));
  s.protect = true; x.api.send(slots.store(0, 21, x.ctx, d)); assert.equal(await slots.stored(x.api, 0, 21, d), false); assert.equal(x.said[0], 'Is the WRITE switch of the DVP-1 on ENABLE?'); s.protect = false;
  await slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 64); assert.equal(names[20], 'Int Wave 6, unison'); assert.deepEqual(s.edit, d);
  assert.match(slots.note(), /Read names shows the mode instead/);
  const all = s.programs.map((p) => p.slice()), results = def.fullDump.map((step) => ({ step, messages: x.api.send((step.bytes ?? def.requests[0].bytes)(x.ctx)).filter(step.accept) }));
  await def.afterFullDump({ results, ctx: x.ctx, send: async (m) => x.api.send(m) });
  const msgs = results.flatMap((r) => r.messages); assert.equal(msgs.length, 129); assert.equal(def.libraryItems(msgs).length, 65); assert.match(def.sendQuestion(msgs), /11 to 88 \(64\) of the DVP-1/);
  assert.ok(def.fullDump.slice(1).every((step) => step.entry === 'Programs'));
  s.programs.forEach((p) => p.fill(0)); for (const m of msgs) for (const y of def.rewriteOnSend(m, x.ctx) ?? [m]) x.sim.handle(u8(y)); assert.deepEqual(s.programs, all);
  assert.equal(def.awaitOnSend(u8(M.write(x.ctx, 1))).ok(u8([0xf0, 0x42, 0x30, 9, 0x21, 0xf7])), true); assert.equal(fnOf([0xf0, 0x42, 0x30, 9, 0x22, 0xf7]), 0x22);
});

test('the simulator: its own channel only, ENABLE on 2 only, no value checked', () => {
  const x = open(), s = x.sim.state, ask = () => x.sim.handle(u8(M.request({ channel: s.ch }))), silent = (m) => assert.deepEqual(x.sim.handle(u8(m)), []);
  assert.deepEqual([...x.sim.handle(u8(M.which({})))[0]], [0xf0, 0x42, 0x30, 9, 0xf7]); silent(M.which({ channel: 3 }));
  silent(M.request({ channel: 3 })); silent([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); silent(M.value({}, 3, 1));
  x.sim.handle(u8([0xf0, 0x42, 0x30, 9, 0x41, 14, 0x7f, 0xf7])); assert.equal(s.edit[14], 0x7f, 'as the unit: stored as sent');
  const before = s.edit.slice(); x.sim.handle(u8([0xf0, 0x42, 0x30, 9, 0x41, 24, 5, 0xf7])); assert.deepEqual(s.edit, before);
  x.sim.handle(u8([0xc0, 70])); assert.equal(s.at, 6, 'program change 71 is program 17'); x.sim.handle(u8([0xc1, 9])); assert.equal(s.at, 6);
  s.all = false; assert.deepEqual(ask(), []); x.sim.handle(u8([0xc0, 1])); assert.equal(s.at, 6); s.all = true; assert.equal(ask().length, 1);
  s.ch = 5; silent(M.request({})); assert.equal(ask()[0][2], 0x35);
});

test('translator: itself exactly, from its common sound, from another instrument', () => {
  const d = set(initProgram(), { mode: 2, wave: 6, pPolarity: 1, pInt: 9, pAttack: 3, pDecay: 6, aAttack: 4, aRelease: 9, mgRate: 11, mgDelay: 2, mgPitch: 5, mgDca: 3, bendPitch: 7, porta: 4, chorusOn: 1, cEffect: 3, unisonOn: 1, note2: -5 });
  const c = program.toCommon(d); assert.deepEqual(program.fromCommon(c, program.init()).data, d); assert.equal(c.osc[0].wave, 'rom:DVP-1 Female "lu"'); assert.equal(c.voice.mode, 'unison');
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data;
  for (const k of ['mode', 'wave', 'pPolarity', 'pInt', 'pAttack', 'pDecay', 'aAttack', 'aRelease', 'mgRate', 'mgDelay', 'mgPitch', 'mgDca', 'bendPitch', 'porta', 'chorusOn', 'cEffect', 'unisonOn']) assert.equal(get(e, k), get(d, k), k);
  assert.deepEqual(program.toCommon(set(initProgram(), { mode: 1, note2: 4, note3: 7 })).osc.map((o) => o.coarse), [0, 4, 7], 'a chord as its notes');
  assert.deepEqual(program.toCommon(set(initProgram(), { mode: 3, coarse: -7, fine: 30 })).osc, [{ wave: 'rom:DVP-1 input', coarse: -7, fine: 30 }]);
  const r = program.fromCommon({ model: 1, kind: 'patch', name: 'X', voice: { mode: 'mono', bendUp: 24, portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw' }, { wave: 'square' }], filter: { cutoff: 0.5 },
    pitch: { envDepth: -0.5, env: { attack: 0.2, decay: 0.4 } }, amp: { env: { attack: 0.1, decay: 0.3, sustain: 0.5, release: 0.6 } }, lfo: [{ wave: 'square', rate: 0.5 }], velocity: { on: true, depths: {} }, effects: { modulation: { type: 'Flanger', level: 1 }, delay: { type: 'Delay' } } }, program.init());
  assert.deepEqual(['mode', 'bendPitch', 'porta', 'pPolarity', 'pInt', 'aAttack', 'aRelease', 'mgRate', 'chorusOn'].map((k) => get(r.data, k)), [2, 12, 8, 0, 8, 2, 9, 8, 0]);
  for (const w of [/1 more oscillator/, /the filter/, /flanger effect/, /the delay/, /velocity/]) assert.ok(r.report.dropped.some((s) => w.test(s)), String(w));
  for (const w of [/saw as the stored voice/, /one voice as five/, /bend range/, /attack and release only/, /square modulation/]) assert.ok(r.report.approximated.some((s) => w.test(s)), String(w));
  assert.deepEqual(tidy(r.data), r.data);
});

test('what the user reads: the list word, the setup on the unit, the notes', () => {
  assert.equal(summary(initProgram()), 'Vocoder'); assert.equal(summary(set(initProgram(), { mode: 1, note2: 3, note3: -5, chorusOn: 1 })), 'Harmonize 0 +3 -5, chorus');
  assert.equal(summary(set(initProgram(), { mode: 3, coarse: 7, fine: 0 })), 'Pitch Shift +7'); assert.equal(summary(new Uint8Array(3)), '');
  assert.deepEqual(def.unitSetup.map((u) => [u.name, u.value, u.where]), [['ENABLE', '2', 'PARAMETER, 8, 4'], ['CHANNEL', 'the channel selected here', 'PARAMETER, 8, 3'], ['WRITE switch', 'ENABLE', 'Front panel']]);
  for (const u of def.unitSetup) assert.match(u.need, /\.$/);
  assert.equal(def.deviceId, false); assert.equal(def.identity, false); assert.deepEqual(def.sysex, { manufacturer: [0x42], model: 9 }); assert.deepEqual(def.deviceIds, ['korg-dvp1']);
  assert.match(def.coverage, /^Edits all 38 settings of a program live\./); assert.equal(def.midiNotes.length, 5);
  for (const t of [...def.midiNotes, ...PARAMS.map((p) => p.help), ...def.unitSetup.flatMap((u) => [u.need, u.more])]) assert.ok(!/;|should|please|n't/i.test(t), t);
});
