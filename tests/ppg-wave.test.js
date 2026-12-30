// PPG Wave 2.2, 2.3 and EVU (js/devices/defs/ppg-*.js): the packed program, combinations, messages, stores, live knobs, the translator.
// tests/ppg-wave-emu.test.js checks the same against the units' own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import w22 from '../js/devices/defs/ppg-wave22.js';
import w23 from '../js/devices/defs/ppg-wave23.js';
import evu from '../js/devices/defs/ppg-evu.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/ppg-wave-data.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step } from './helpers/random.js';

const DEFS = [w22, w23, evu], u8 = (m) => Uint8Array.from(m), topOf = (p) => (p.options ? p.options.at(-1)[0] : p.max);
let seed = 3; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = () => { const d = new Uint8Array(P.ONE); for (const p of P.programParams) p.set(d, rnd(topOf(p) + 1)); return d; };
const anyCombi = () => { const d = P.initCombi(); for (const p of P.combiParams) p.set(d, rnd(topOf(p) + 1)); return P.tidyCombi(d); };
function open(def) {
  const sim = def.simulate(), data = {}, said = [], sent = [], x = { sim, said, sent, spoil: null, yes: true };
  const g = { loadedKeys: new Set(), objectData: data, setObjectData: (k, d) => { data[k] = d; g.loadedKeys.add(k); }, setBusy() {}, emit() {}, error: (e) => said.push(e.message), client: {
    send: async (b) => { assert.equal(def.skipOnSend(u8(b)), null); sent.push(u8(b)); sim.handle(x.spoil ? x.spoil(u8(b)) : u8(b)); },
    request: async (b, { collect }) => { const list = (sim.handle(u8(b)) ?? []).filter((r) => collect(null, r)); if (!list.length) throw new Error('No reply in time'); return { messages: list }; },
  } };
  const ctx = () => ({ channel: 0, data, loaded: g.loadedKeys });
  Object.defineProperty(g, 'ctx', { get: ctx }); def._test.setOs(0, g); def._test.stateOf(g).g = g;
  return Object.assign(x, { g, ctx, api: (key) => ({ g, get ctx() { return ctx(); }, get data() { return data[key]; }, setData: (d) => g.setObjectData(key, d), toast: (t) => said.push(t), confirm: async (_t, text) => { said.push(text); return x.yes; }, send: (l) => l.forEach((b) => sent.push(u8(b))) }) });
}

test('a program: 105 settings, each alone in its bits; 13 spare bits stay', () => {
  assert.equal(P.programParams.length, 105); assert.equal(P.byKey.size, 105);
  let used = 0;
  for (const p of P.programParams) {
    const { min, max } = paramRange(p); assert.deepEqual([min, max], [0, topOf(p)], p.key); const zero = new Uint8Array(P.ONE); p.set(zero, max); used += zero.reduce((n, v) => n + v.toString(2).replaceAll('0', '').length, 0);
    for (let v = min; v <= max; v++) { const d = any(), was = P.programParams.map((q) => q.get(d)); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(formatParam(p, v)); P.programParams.forEach((q, i) => { if (q !== p) assert.equal(q.get(d), was[i], `${p.key} moved ${q.key}`); }); }
  }
  assert.equal(used, 13 + 2 * (P.LAYER_BITS - 2)); // (keyboard mode 9 has two of its four bits) const ones = new Uint8Array(P.ONE).fill(255); P.byKey.get('a_cutoff').set(ones, 0); assert.equal(ones.filter((v) => v !== 255).length, 2);
  for (const def of DEFS) { const { program } = def._test; for (const p of program.params) assert.ok(program.layout.some((l) => l.group === p.group), p.group); assert.ok(generatorOf(program)); }
  assert.equal(formatParam(P.byKey.get('a_rate'), 31), '62'); assert.equal(formatParam(P.byKey.get('a_emphasis'), 15), '60'); assert.equal(formatParam(P.byKey.get('a_cutoff'), 63), '63');
});

test('a combination: splits rise, unused ones are cleared, the unit\'s marks are set', () => {
  for (const p of P.combiParams) for (let v = 0; v <= topOf(p); v++) { const d = anyCombi(), was = P.combiParams.map((q) => q.get(d)); p.set(d, v); assert.equal(p.get(d), v); P.combiParams.forEach((q, i) => { if (q !== p) assert.equal(q.get(d), was[i]); }); }
  const d = P.initCombi(), set = (k, v) => P.combiParams.find((p) => p.key === k).set(d, v), get = (o, k) => P.combiParams.find((p) => p.key === k).get(o);
  set('b_split0', 24); set('b_split1', 12); set('b_split3', 40); const o = P.tidyCombi(d);
  assert.deepEqual([0, 1, 2, 3].map((k) => get(o, `b_split${k}`)), [24, 24, 0, 0]); assert.equal(o[0x1b], 2); assert.equal(o[0x1f], P.VALID);
});

test('messages: the dump, damaged ones, what never goes out', () => {
  const m = u8(P.upTo(P.SIZE).map(() => rnd(256))), raw = P.dump(m); assert.equal(raw.length, 10205); assert.ok(raw.slice(1, -1).every((v) => v < 128)); assert.deepEqual(P.memoryOf(raw), m);
  assert.deepEqual(P.knobMsg(2, 0, 100), [0xf0, 0x29, 0x22, 3, 1, 100, 0xf7]); assert.deepEqual(P.select(0, 0), []); assert.deepEqual(P.select(3, 99), [[0xc3, 98]]);
  for (const def of DEFS) {
    const { setOs, OS } = def._test, skip = (b) => def.skipOnSend(u8(b)); setOs(OS.v8);
    assert.equal(skip(raw), null); assert.equal(skip(P.REQUEST), null); assert.equal(skip([0x90, 60, 1]), null); assert.match(skip(raw.slice(0, 900)), /damaged/);
    for (const [b, why] of [[[0xf0, 0x29, 1, 0x0e, 0xf7], /clears/], [[0xf0, 0x29, 1, 0x0a, 0xf7], /RAM/], [[0xf0, 0x7e, 0x7f, 6, 1, 0xf7], /not for a PPG/], [P.knobMsg(0, 3, 1), /restarts V8/]]) assert.match(skip(b), why);
    setOs(OS.ppg); assert.equal(skip(P.knobMsg(0, 3, 1)), null); assert.match(skip(raw), /does not take/); setOs(OS.none);
    assert.equal(def.identity, false); assert.ok(def.recognise(raw)); assert.ok(!def.recognise([0xf0, 0x42, 0x30, 1, 0xf7])); assert.match(def.describe(raw), /all programs/); assert.match(def.describe(P.knobMsg(0, 3, 100)), /Cutoff 50/); assert.match(def.sendQuestion([raw]).text, /replaces all/);
    const M = def._test.L, items = def.libraryItems([P.dump(P.initMemory(M)), raw.slice(0, 700)]); assert.equal(items.length, 2 + M.count + (M.combis ? P.COMBIS : 0)); assert.equal(items.at(-1).object, null);
    assert.ok(def.gapAfter(raw) >= 3000 && def.gapAfter(u8(P.REQUEST)) > 12000);
  }
});

test('V8: a store reads the unit first, changes one place, reads it back and selects it', async () => {
  for (const def of DEFS) {
    const x = open(def), { program, combi, stateOf, L, osNow, OS } = def._test, api = x.api('program'), d = any(); x.sim.state.memory[3] ^= 1; const was = x.sim.state.memory.slice(); // changed on the panel meanwhile
    assert.deepEqual(await program.slots.fetch(api, 0, 5), P.programAt(was, 5)); assert.equal(osNow(), OS.v8, 'found by its dump');
    assert.deepEqual(program.slots.store(0, 9, x.ctx(), d), []); assert.equal(await program.slots.stored(api), true);
    assert.deepEqual(x.sim.state.memory, P.withProgram(was, 9, d)); assert.equal(x.sim.state.program, 9); assert.equal(x.sent.length, 2);
    if (combi) { const c = anyCombi(), n = x.sent.length; combi.slots.store(0, 18, x.ctx(), c); program.slots.store(0, 86, x.ctx(), d); await combi.slots.stored(api); assert.equal(x.sent.length, n + 2, 'two stores, one dump'); assert.deepEqual(await combi.slots.fetch(api, 0, 18), c); assert.deepEqual(P.programAt(x.sim.state.memory, 86), d); }
    assert.equal(program.notLive, true); assert.deepEqual(program.sendParam(P.byKey.get('a_cutoff'), 5, d, x.ctx()), []);
    assert.equal(stateOf(x.g).broken, false); assert.equal(L.count, program.slots.count);
  }
});

test('V8: a send that arrives wrong is sent again, then refused until Put back', async () => {
  const def = w22, x = open(def), { program, memory, rewrite, stateOf } = def._test, api = x.api('memory'), before = x.sim.state.memory.slice();
  let left = 1; x.spoil = (b) => { if (b.length > 9 && left-- > 0) b[90] ^= 1; return b; };
  assert.equal(await rewrite(api, { change: (m) => P.withProgram(m, 0, any()) }), true); assert.equal(x.sent.length, 2);
  const now = x.sim.state.memory.slice(); left = 9; assert.equal(await rewrite(api, { change: (m) => P.withProgram(m, 0, any()) }), false); assert.ok(stateOf(x.g).broken); x.spoil = null;
  program.slots.store(0, 1, x.ctx(), any()); await assert.rejects(program.slots.stored(api), /Put back/);
  await memory.actions[1].run(api); assert.deepEqual(x.sim.state.memory, now); assert.equal(stateOf(x.g).broken, false); assert.notDeepEqual(now, before);
  const m = P.initMemory(def._test.L); x.g.setObjectData('memory', m); await memory.actions[0].run(api); assert.deepEqual(x.sim.state.memory, m); assert.match(x.said.join(' '), /replaces all 100 programs/);
});

test('PPG\'s own software: knobs go out one by one, nothing is read; older software: four controllers', async () => {
  for (const def of DEFS) {
    const x = open(def), { program, unit, setOs, OS, L } = def._test, api = x.api('program'); x.sim.state.os = 'v6';
    await assert.rejects(program.fetch(api), /did not answer\. Only software V8/); setOs(OS.ppg, x.g); x.g.objectData.unit = u8([OS.ppg, 127, L.combis ? 5 : 0, 0]); assert.equal(program.notLive, false);
    await assert.rejects(program.fetch(api), /sends no programs/); const d = any(); x.g.objectData.program = d; await program.actions[0].run(api);
    for (const p of P.programParams.filter((q) => q.knob !== undefined)) { const bank = p.side === 'b' ? 1 : L.combis ? 5 : 0; assert.equal(x.sim.state.knobs[bank][p.knob], p.get(d) * p.factor, p.key); }
    assert.deepEqual(program.sendParam(P.byKey.get('a_uw'), 1, d, x.ctx()), [], 'no message sets a switch');
    setOs(OS.old, x.g); assert.deepEqual(program.sendParam(P.byKey.get('a_cutoff'), 63, d, x.ctx()), [[0xb0, 4, 126]]); assert.deepEqual(program.sendParam(P.byKey.get('a_emphasis'), 3, d, x.ctx()), []);
    const by = (k) => unit.params.find((p) => p.key === k); assert.deepEqual(by('volume').send(9, x.ctx()), [[0xb0, 7, 9]]); assert.deepEqual([1, 2, 17, 18, 19].map((v) => by('mode').send(v, x.ctx())[0].slice(1)), [[125, 0], [127, 0], [127, 15], [126, 0], [126, 8]]);
    setOs(OS.none, x.g);
  }
});

test('translator: exact between the three, sensible to and from others', () => {
  for (const def of DEFS) for (const to of DEFS) for (let i = 0; i < 10; i++) { const d = any(); assert.deepEqual(to._test.program.fromCommon(def._test.program.toCommon(d), P.initProgram()).data, d); }
  const p = w22._test.program, get = (d, k) => P.byKey.get(k).get(d), other = dw.objects[0], r = p.fromCommon(other.toCommon(other.init()), p.init()); assert.ok(r.report.mapped.length > 5); assert.ok(other.fromCommon(p.toCommon(any()), other.init()).data);
  const made = p.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', coarse: 0, level: 1 }, { wave: 'saw', coarse: 12, level: 1 }, { wave: 'noise', level: 1 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 1, envDepth: 0.5 }, amp: { env: { attack: 0, decay: 1, sustain: 0.5, release: 0 } }, lfo: [{ wave: 'square', rate: 1 }], pitch: { lfo1: 0.5 } }, p.init());
  assert.deepEqual(['a_wavesOsc', 'a_wavesSub', 'a_sw', 'a_detune', 'a_cutoff', 'a_emphasis', 'a_shape', 'a_mo', 'a_decay2', 'keyboard'].map((k) => get(made.data, k)), [62, 63, 1, 6, 32, 15, 3, 1, 31, 0]); assert.match(made.report.dropped.join(), /noise/);
  const own = p.fromCommon({ ...p.toCommon(P.setLayers(P.initProgram(), { env1Waves: 9, wavesOsc: 20 })), extra: {} }, p.init()); assert.equal(get(own.data, 'wavetable'), 6); assert.equal(get(own.data, 'a_wavesOsc'), 20);
  const M = (def) => def._test.memory, m = P.initMemory(P.MODELS.w23), a = M(w22).fromCommon(M(w23).toCommon(m)); assert.match(a.report.dropped.join(), /combinations/); assert.deepEqual(M(evu).fromCommon(M(w23).toCommon(m)).data, m);
  const c = anyCombi(); assert.deepEqual(evu._test.combi.fromCommon(w23._test.combi.toCommon(c)).data, c);
});
