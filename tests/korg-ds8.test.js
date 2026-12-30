// Korg DS-8 (js/devices/defs/korg-ds8*.js): settings, memory formats, messages, modes, programs, combinations, files, the translator.
// tests/korg-ds8-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-ds8.js';
import dw8 from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/korg-ds8-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const { PARAMS, BY_KEY, COMBI_PARAMS, COMBI_KEY, FX, KBD } = P, [program, combination] = def.objects, { X, stateOf } = def._test, { M, fnOf } = X;
const u8 = (m) => Uint8Array.from(m), list = (out) => (Array.isArray(out[0]) ? out : [out]), get = (d, k) => readParam(d, BY_KEY.get(k)), set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; };
function open() {
  const sim = def.simulate(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), said = [];
  const send = (out) => { let r = []; for (const m of list(out)) r = sim.handle(u8(m)) ?? r; return r; };
  return { sim, said, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send, toast: (t) => said.push(t), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r, `answer to ${b.slice(4)}`); return decode(r); } } };
}
let seed = 5; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
const anyProgram = () => { const d = P.initProgram(); d[FX] = rnd(6); for (const p of PARAMS) if (p.key !== 'fxMode') d[p.offset] = rnd(P.topOf(p, d) + 1); return P.tidy(P.withName(d, `P ${rnd(1e6)}`)); };

test('74 settings, each in its own byte; the effect by its mode; the name', () => {
  assert.equal(PARAMS.length, 74); assert.equal(BY_KEY.size, 74); assert.equal(new Set(PARAMS.map((p) => p.offset)).size, 74); assert.equal(new Set(PARAMS.map((p) => p.no)).size, 74);
  const base = P.initProgram(); assert.deepEqual(P.tidy(base), base); assert.ok(generatorOf(program));
  for (const p of PARAMS) { if (p.group === P.G.fx) continue; const { min, max } = paramRange(p); for (let v = min; v <= max; v++) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.deepEqual(P.tidy(d), d, p.key); } }
  const shown = (m) => { const d = set(base.slice(), { fxMode: m }); return PARAMS.filter((p) => p.dynamic && !p.dynamic(d).hidden).map((p) => `${p.dynamic(d).label} ${P.numberOf(p, d)}`).join(', '); };
  assert.equal(shown(0), 'Time 121, Feedback 122, Modulation Frequency 123, Modulation Intensity 124, Level 125'); assert.equal(shown(1), 'Time 121, Feedback 122, Level 123');
  assert.equal(shown(3), 'Time 121, Level 122'); assert.equal(shown(5), 'Manual 121, Speed 122, Depth 123, Level 124');
  const d = set(base.slice(), { fxMode: 4 }); assert.deepEqual([...d.slice(FX, FX + 6)], [4, 6, 29, 15, 31, 14]); assert.equal(get(d, 'fxFeedback'), 14); assert.equal(formatParam(BY_KEY.get('fxTime'), 6), '1 ms');
  assert.deepEqual([P.FX_TIMES.length, P.FX_TIMES[127], P.FX_TIMES[111]], [128, 850, 450]);
  assert.equal(P.nameOf(P.withName(base, 'Bell é 12345')), 'Bell   123'); const wild = P.tidy(new Uint8Array(84).fill(255)); assert.equal(wild[FX], 5); assert.deepEqual(P.tidy(wild), wild);
});

test('memory formats: a program in 66 bytes, a combination in 38, seven bytes in eight', () => {
  for (let i = 0; i < 50; i++) { const d = anyProgram(); assert.deepEqual(P.unpackProgram(P.packProgram(d)), d); assert.deepEqual(P.from7(P.to7(d)), d); }
  for (const k of [0, 1, 2, 3]) { const d = P.setKeyboard(new Uint8Array(47), k, 3); assert.deepEqual(P.tidyCombi(d), d); assert.deepEqual(P.unpackCombi(P.packCombi(d)), d); }
  const all = Array.from({ length: 100 }, anyProgram), m = u8(M.all({}, all)); assert.equal(m.length, 7550); assert.deepEqual(X.programsOf(m), all); assert.equal(M.combis({}, Array(10).fill(P.initCombi())).length, 446);
  assert.ok(m.slice(1, -1).every((b) => b < 128));
});

test('live changes: the mode first, then one message each; following the unit', () => {
  const x = open(), s = x.sim.state, d = P.initProgram(), p = BY_KEY.get('timbre1'), turn = (k, v) => { writeParam(d, BY_KEY.get(k), v); return program.sendParam(BY_KEY.get(k), v, d, x.ctx); };
  let out = turn('timbre1', 77); assert.equal(out.sendKey, null, 'never replaced in the queue'); assert.deepEqual(out.map((m) => m[4]), [0x7f, 0x4e, 0x4a, 0x40, 0x4e]);
  x.api.send(out); assert.deepEqual([s.mode, s.kbd], [1, 0]); assert.deepEqual(s.edit, d);
  out = turn('timbre1', 78); assert.deepEqual(out, [0xf0, 0x42, 0x30, 0x13, 0x41, 32, 78, 0, 0xf7]); x.api.send(out);
  for (const [k, v] of [['pStart', -5], ['fxMode', 3], ['fxTime', 40], ['fxLevel', 3], ['mgWave', 2], ['a2Vel', 7]]) x.api.send(turn(k, v)); assert.deepEqual(s.edit, d);
  assert.equal(program.sendParam(BY_KEY.get('fxSpeed'), 1, d, x.ctx), null, 'Doubling has no Speed');
  // the unit reports: Program mode, a panel edit with its keys, the slider
  program.receive(u8(M.mode(x.ctx, 0)), d, x.ctx); assert.deepEqual(turn('timbre1', 5).map((m) => m[4]), [0x4e, 0x41], 'only the mode');
  let e = program.receive(u8(M.value(x.ctx, 33, 9)), d, x.ctx); assert.equal(get(e, 't1Int'), 9);
  e = program.receive([0xb0, 96, 0], e, x.ctx); assert.equal(get(e, 't1Int'), 10); e = program.receive([0xb0, 97, 0], e, x.ctx); assert.equal(get(e, 't1Int'), 9); e = program.receive([0xb0, 6, 127], e, x.ctx); assert.equal(get(e, 't1Int'), 15);
  assert.equal(program.receive([0xb0, 7, 3], e, x.ctx), null); assert.equal(p.key, 'timbre1');
  // a refusal: everything again
  stateOf(x.ctx).cleared = -1e9; program.receive(u8([0xf0, 0x42, 0x30, 0x13, 0x24, 0xf7]), d, x.ctx); assert.equal(turn('timbre1', 6).length, 5);
  assert.deepEqual(program.receive(u8(M.dump(x.ctx, d)), e, x.ctx), d); assert.equal(program.nameField.send(d, x.ctx).at(-1)[4], 0x40);
});

test('programs: read, store, memory protect, names; from any mode', async () => {
  const x = open(), s = x.sim.state, { slots } = program, keep = s.programs.map((d) => d.slice());
  s.mode = 4; s.stuck = true; s.kbd = 2; assert.deepEqual(await program.fetch(x.api), keep[0]); assert.deepEqual([s.mode, s.kbd], [0, 0]);
  assert.deepEqual(await slots.fetch(x.api, 0, 12), keep[12]);
  const d = anyProgram(); s.kbd = 1; x.api.send(slots.store(0, 20, x.ctx, d)); assert.deepEqual(s.programs[20], d); assert.ok(await slots.stored(x.api, 0, 20, d));
  s.protect = true; x.api.send(slots.store(0, 21, x.ctx, d)); assert.equal(await slots.stored(x.api, 0, 21, d), false); assert.match(x.said[0], /MEMORY PROTECT/);
  const names = []; await slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 100); assert.equal(names[20], P.nameOf(d)); assert.equal(names[0], 'Glass Keys');
  s.exclusive = false; await assert.rejects(program.fetch(x.api));
  for (const n of [100, -1, NaN]) assert.throws(() => M.write({}, n)); assert.throws(() => M.writeCombi({}, 10));
});

test('combinations: keyboard modes, the voices, program lists, live and stored', async () => {
  const x = open(), s = x.sim.state, C = (k) => COMBI_KEY.get(k), d = await combination.fetch(x.api), shown = () => COMBI_PARAMS.filter((p) => !p.dynamic?.(d, x.ctx).hidden).length;
  const put = (k, v) => { writeParam(d, C(k), v); x.api.send(combination.sendParam(C(k), v, d, x.ctx)); };
  put('keyboard', 0); assert.equal(shown(), 2, 'the mode and one program'); put('keyboard', 1); assert.equal(shown(), 16); put('keyboard', 2); assert.equal(shown(), 22); put('keyboard', 3); assert.equal(shown(), 54);
  assert.deepEqual([...d.slice(14, 22)], Array(8).fill(1)); assert.equal(C('voices1').dynamic(d).max, 1); put('voices2', 0); put('voices1', 2); put('channel3', 9); put('ctlOn4', 0); put('program5', 128 + 7);
  assert.deepEqual(s.combi, d); assert.equal(d[1], 0xf7); assert.equal(formatParam(C('split1'), 35), 'B3'); assert.equal(formatParam(C('split1'), 84), 'C8');
  assert.equal(combination.sendParam(C('pan1'), 1, d, x.ctx).length, 1, 'in Combination mode, one message');
  x.api.send(combination.slots.store(0, 4, x.ctx, d)); assert.ok(await combination.slots.stored(x.api, 0, 4, d)); assert.deepEqual(await combination.slots.fetch(x.api, 0, 4), d);
  assert.equal(C('program1').dynamic(d, { names: { program: new Map([['0:3', 'Air']]) } }).options[3][1], '03 Air'); assert.equal(C('program1').options.length, 200);
  const names = []; await combination.slots.scanBank(x.api, 0, (i, n) => names.push(n)); assert.equal(names.length, 10); assert.match(names[4], /^Multi: /);
  const wild = P.tidyCombi(new Uint8Array(47).fill(255)); assert.equal(wild.slice(14, 22).reduce((a, b) => a + b), 8, 'eight voices'); assert.equal(wild[KBD], 3);
});

test('files: a complete dump, single sounds, what is sent back', async () => {
  const x = open(), s = x.sim.state, msgs = def.fullDump.map((step) => { const r = x.api.send(def.requests.find((q) => q.label === step.request).bytes(x.ctx)); assert.ok(step.accept(r[0])); return r[0]; });
  const items = def.libraryItems(msgs); assert.equal(items.length, 110); assert.equal(items[7].name, 'Wood Tap'); assert.match(def.sendQuestion(msgs), /all 100 programs and all 10 combinations/);
  const all = s.programs, combis = s.combis; s.programs = all.map(() => P.initProgram()); s.combis = combis.map(() => P.initCombi());
  const go = (list_) => { for (const m of list_) for (const y of def.rewriteOnSend(m, x.ctx) ?? [m]) { const r = x.sim.handle(u8(y)), w = def.awaitOnSend(u8(y)); assert.ok(w && w.answer(r[0]) && w.ok(r[0])); } };
  go(msgs); assert.deepEqual(s.programs, all); assert.deepEqual(s.combis, combis);
  s.mode = 1; go(items[33].msgs); go(items[105].msgs); assert.match(def.sendQuestion(items[33].msgs), /program 33 /); const back = def.libraryItems(items[33].msgs); assert.equal(back[0].label, 'Program 33');
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x13, 0x11, 100, 0xf7])), /outside/); assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x13, 0x40, 0, 0xf7])), /damaged/); assert.ok(def.skipOnSend(u8(M.value({}, 1, 1))));
  assert.ok(!def.recognise(u8(dw8.objects[0].toSyx(dw8.objects[0].init(), {})))); assert.equal(def.describe(u8(M.value({}, 32, 40))), 'Timbre EG 1 Timbre = 40'); assert.equal(def.describe(u8(M.value({}, 8, 60))), 'Pitch EG Start Level = -3');
  assert.deepEqual(program.fromSyx([u8(program.toSyx(all[3], {}))]), all[3]); assert.deepEqual(combination.fromSyx([u8(combination.toSyx(combis[3], {}))]), combis[3]);
});

test('translator: itself exactly, and by way of the common sound', () => {
  for (let i = 0; i < 20; i++) { const d = anyProgram(); assert.deepEqual(program.fromCommon(program.toCommon(d), program.init()).data, d); }
  const d = set(P.withName(P.initProgram(), 'Two Saws'), { pitch1: 2, pitch2: 4, type1: 0, spectrum1: 2, type2: 0, spectrum2: 5, level2: 40, timbre1: 60, t1Int: 9, t1A: 4, t1S: 6, a1A: 3, a1R: 9, mgPitch: 9, mgRate: 30, portaTime: 12, assign: 1, a1Vel: 5, fxMode: 1 });
  const c = program.toCommon(d); assert.deepEqual(c.osc.map((o) => [o.wave, o.coarse]), [['saw', 12], ['square', 24]]);
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data;
  for (const k of ['pitch1', 'pitch2', 'type1', 'spectrum1', 'type2', 'spectrum2', 'level1', 'level2', 'timbre1', 't1Int', 't1A', 't1S', 'a1A', 'a1R', 'mgPitch', 'mgRate', 'portaTime', 'assign', 'a1Vel', 'fxLevel']) assert.equal(get(e, k), get(d, k), k);
  assert.equal(P.nameOf(e), 'Two Saws');
  const r = program.fromCommon({ model: 1, kind: 'patch', name: 'X', osc: [{ wave: 'sine' }, { wave: 'rom:Nylon' }, { wave: 'saw' }], filter: { cutoff: 0.5, resonance: 0.6 }, lfo: [{ wave: 'random' }], effects: { reverb: { type: 'Hall', level: 0.5 }, delay: { type: 'Delay', level: 0.4 } } }, program.init());
  assert.equal(get(r.data, 'timbre1'), 0); assert.ok(r.report.approximated.some((t) => /Nylon/.test(t))); for (const w of [/resonance/, /oscillator/, /random/, /Hall/]) assert.ok(r.report.dropped.some((t) => w.test(t)), String(w));
  for (const k of [0, 1, 2, 3]) {
    const co = P.setKeyboard(new Uint8Array(47), k, 2), x = combination.toCommon(co); assert.deepEqual(combination.fromCommon(x, combination.init()).data, co);
    const y = combination.fromCommon({ ...x, extra: undefined }, combination.init()).data; assert.equal(y[KBD], k); if (k === 3) assert.deepEqual(y.slice(14, 30), co.slice(14, 30)); if (k === 2) assert.deepEqual(y.slice(10, 12), co.slice(10, 12));
  }
});
