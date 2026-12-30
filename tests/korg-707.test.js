// Korg 707 (js/devices/defs/korg-707*.js): what differs from the DS-8 (tests/korg-ds8.test.js has the shared parts).
// tests/korg-707-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-707.js';
import ds8 from '../js/devices/defs/korg-ds8.js';
import * as P from '../js/devices/defs/korg-707-params.js';
import * as D from '../js/devices/defs/korg-ds8-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { PARAMS, BY_KEY, COMBI_PARAMS, COMBI_KEY, KBD, AT } = P, [program, combination] = def.objects, { X, stateOf } = def._test, { M } = X;
const u8 = (m) => Uint8Array.from(m), list = (out) => (Array.isArray(out[0]) ? out : [out]), get = (d, k) => readParam(d, BY_KEY.get(k)), set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; };
function open() {
  const sim = def.simulate(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), said = [];
  const send = (out) => { let r = []; for (const m of list(out)) r = sim.handle(u8(m)) ?? r; return r; };
  return { sim, said, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send, toast: (t) => said.push(t), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r, `answer to ${b.slice(4)}`); return decode(r); } } };
}
let seed = 5; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const anyProgram = () => { const d = new Uint8Array(P.SIZE); for (const p of PARAMS) d[p.offset] = rnd(P.topOf(p) + 1); return P.tidy(P.withName(d, `P ${rnd(1e6)}`)); };

test('71 settings, each in its own byte and number; the 707\'s own places', () => {
  assert.equal(PARAMS.length, 71); for (const of of [(p) => p.offset, (p) => p.no]) assert.equal(new Set(PARAMS.map(of)).size, 71);
  assert.ok(PARAMS.every((p) => p.offset < P.NAME || p.offset > P.NAME + 9)); assert.ok(!PARAMS.some((p) => /effect/i.test(p.group)));
  const at = (k) => [BY_KEY.get(k).no, BY_KEY.get(k).offset];
  assert.deepEqual([at('t1Track'), at('t1A'), at('t2R'), at('a1Track'), at('a2R'), at('mgWave'), at('mgTA'), at('bendPitch'), at('modSpeed'), at('atLevel2'), at('octave')],
    [[34, 0x15], [35, 0x16], [46, 0x20], [49, 0x22], [61, 0x2c], [64, 0x43], [68, 0x47], [80, 0x48], [84, 0x4c], [99, 0x50], [120, 0x42]]);
  const base = P.initProgram(); for (const p of PARAMS) { const { min, max } = paramRange(p); for (let v = min; v <= max; v++) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.deepEqual(P.tidy(d), d, p.key); } }
  assert.deepEqual([0, 1, 2, 13].map((v) => formatParam(BY_KEY.get('bendPitch'), v)), ['0', '0.5', '1', '12']);
});

test('memory formats: programs in 66 bytes, combinations in 38, both in one bank', () => {
  for (let i = 0; i < 50; i++) { const d = anyProgram(), m = P.packProgram(d); assert.deepEqual(P.unpackProgram(m), d); assert.deepEqual([...m.slice(60)], [0, 1, 0, 1, 0xaa, 0xaa]); }
  for (const k of [0, 1, 2, 3]) { const d = P.setKeyboard(new Uint8Array(51), k, 3); assert.deepEqual(P.tidyCombi(d), d); assert.deepEqual(P.unpackCombi(P.packCombi(d)), d); }
  const all = Array.from({ length: 100 }, anyProgram), combis = Array.from({ length: 10 }, (_, i) => P.setKeyboard(new Uint8Array(51), i & 3, i)), m = u8(M.all({}, all, combis));
  assert.equal(m.length, 7990); assert.equal(m[3], 0x1a); assert.deepEqual(X.programsOf(m), all); assert.deepEqual(X.combisIn(m), combis); assert.equal(M.combi({}, combis[0]).length, 70); assert.ok(!ds8.recognise(m));
});

test('live changes, programs and combinations, through the modes of the 707', async () => {
  const x = open(), s = x.sim.state, d = P.initProgram(), turn = (k, v) => { writeParam(d, BY_KEY.get(k), v); return program.sendParam(BY_KEY.get(k), v, d, x.ctx); };
  for (const mode of [0, 1, 2, 3, 4]) { s.mode = mode; s.stuck = mode & 1; Object.assign(stateOf(x.ctx), { mode: null }); x.api.send(turn('timbre1', 40 + mode)); assert.deepEqual(s.edit, d, `from mode ${mode}`); assert.equal(s.mode, 1); s.mode = mode; assert.deepEqual(await program.fetch(x.api), d); s.mode = mode; await combination.fetch(x.api); assert.equal(s.mode, 4); }
  program.receive(u8(M.mode(x.ctx, 3)), d, x.ctx); assert.deepEqual(turn('octave', 2).map((m) => m[4] * 256 + m[5]), [0x4e02, 0x4e00, 0x4e01, 0x4178]); x.api.send(turn('octave', 2));
  const e = anyProgram(); x.api.send(program.slots.store(0, 20, x.ctx, e)); assert.deepEqual(s.programs[20], e); assert.ok(await program.slots.stored(x.api, 0, 20, e));
  s.protect = true; assert.equal(await program.slots.stored(x.api, 0, 21, e), false); assert.match(x.said[0], /MEMORY PROTECT INT of the 707 off \(function 5\)/); s.protect = false;
  const c = await combination.fetch(x.api), put = (k, v) => { writeParam(c, COMBI_KEY.get(k), v); x.api.send(combination.sendParam(COMBI_KEY.get(k), v, c, x.ctx)); };
  const shown = () => COMBI_PARAMS.filter((p) => !p.dynamic?.(c, x.ctx).hidden).length; put('keyboard', 0); const single = shown(); put('keyboard', 3); assert.ok(shown() > 50 && single < 5);
  put('volume3', 20); put('program3', 41); assert.deepEqual(s.combi, c); assert.deepEqual([c[AT.volume + 2], c[AT.program + 2]], [20, 41]); assert.deepEqual([...c.slice(AT.voices, AT.voices + 8)], Array(8).fill(1));
  x.api.send(combination.slots.store(0, 4, x.ctx, c)); assert.ok(await combination.slots.stored(x.api, 0, 4, c)); const wild = P.tidyCombi(new Uint8Array(51).fill(255)); assert.equal(wild.slice(AT.voices, AT.voices + 8).reduce((a, b) => a + b), 8); assert.equal(wild[KBD], 3);
});

test('a complete dump is one message; the library\'s entries go back one by one', () => {
  const x = open(), s = x.sim.state; assert.equal(def.fullDump.length, 1);
  const [dump] = x.api.send(def.requests.find((q) => q.label === def.fullDump[0].request).bytes(x.ctx)); assert.ok(def.fullDump[0].accept(dump)); const items = def.libraryItems([dump]); assert.equal(items.length, 110); assert.equal(items[105].object, 'combination');
  assert.match(def.sendQuestion([dump]), /all 100 programs and all 10 combinations/); const all = s.programs, combis = s.combis; s.programs = all.map(() => P.initProgram()); s.combis = combis.map(() => P.initCombi());
  for (const y of def.rewriteOnSend(dump, x.ctx)) assert.equal(x.sim.handle(u8(y))[0][4], 0x23); assert.deepEqual(s.programs, all); assert.deepEqual(s.combis, combis);
  assert.equal(def.describe(u8(M.value({}, 120, 2))), 'Octave Octave = High'); assert.equal(def.describe(u8(M.value({}, 34, 2))), 'Timbre EG 1 Keyboard Track = 2');
});

test('translator: itself exactly, the DS-8\'s programs, and by way of the common sound', () => {
  for (let i = 0; i < 20; i++) {
    const d = anyProgram(); assert.deepEqual(program.fromCommon(program.toCommon(d), program.init()).data, d);
    const there = ds8.objects[0].fromCommon(program.toCommon(d), ds8.objects[0].init()), back = program.fromCommon(ds8.objects[0].toCommon(there.data), program.init());
    assert.ok(there.report.dropped.some((t) => /Octave/.test(t))); assert.ok(back.report.dropped.some((t) => /effect/.test(t)));
    for (const p of PARAMS) if (D.BY_KEY.has(p.key) && p.key !== 'bendPitch') { assert.equal(readParam(there.data, D.BY_KEY.get(p.key)), get(d, p.key), p.key); assert.equal(get(back.data, p.key), get(d, p.key), p.key); }
    assert.equal(P.nameOf(back.data), P.nameOf(d)); const b = P.BENDS[get(d, 'bendPitch')]; assert.equal(P.BENDS[get(back.data, 'bendPitch')], b === 0.5 ? 1 : b);
  }
  const d = set(P.withName(P.initProgram(), 'High Two'), { octave: 2, bendPitch: 1, timbre1: 60 }), c = program.toCommon(d); assert.equal(c.voice.octave, 1); assert.equal(c.voice.bendUp, 0.5);
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data; for (const k of ['octave', 'bendPitch', 'timbre1', 'pitch1', 'pitch2']) assert.equal(get(e, k), get(d, k), k);
  for (const k of [0, 1, 2, 3]) { const co = P.setKeyboard(new Uint8Array(51), k, 2); co[AT.volume] = 21; const y = combination.fromCommon({ ...combination.toCommon(co), extra: undefined }, combination.init()).data; assert.equal(y[KBD], k); assert.equal(y[AT.volume], 21); assert.deepEqual(combination.fromCommon(combination.toCommon(co), combination.init()).data, co); }
});
