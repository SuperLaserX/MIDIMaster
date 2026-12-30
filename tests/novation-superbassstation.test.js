// Super Bass Station (js/devices/defs/novation-superbassstation*.js): the bytes of a program, reading from the panel, storing from program 50 on, what is
// never sent, the programs of the other Bass Stations, the translator. tests/novation-superbassstation-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/novation-superbassstation.js';
import rackDef from '../js/devices/defs/novation-bassstationrack.js';
import * as R from '../js/devices/defs/novation-bassstationrack-data.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/novation-superbassstation-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step } from './helpers/random.js';

const [program, settings] = def.objects, u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), param = (k) => P.PARAMS.find((p) => p.key === k), get = (o, k) => readParam(o, param(k));
let seed = 9; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return o === program ? P.usable(d) : d; };
function open(more = {}) {
  const sim = def.simulate(more), sent = [], said = [], data = {}, hear = [];
  const put = (b) => { sent.push(u8(b)); return sim.handle(u8(b)) || []; };
  const transport = { on: (_k, f) => { hear.push(f); return () => hear.splice(hear.indexOf(f), 1); } }, g = { objectData: data, client: { send: async (b) => { put(b); } }, transport }, ctx = { channel: 0 };
  T.on(g);
  return { sim, st: sim.state, sent, said, ctx, hear, put: (l) => l.forEach(put), api: (key) => ({ g, ctx, get data() { return data[key]; }, toast: (t) => said.push(t), send: (l) => l.forEach(put) }) };
}
const half = (b) => [...b].flatMap((x) => [x >> 4, x & 15]), other = (form, b) => u8([0xf0, 0, 0x20, 0x29, 1, form, 0x22, ...half(b), 0xf7]);

test('every setting alone in its bits, all with a text; every byte but the last is used', () => {
  for (const o of [program, settings]) {
    const used = new Uint8Array(o.size);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : P.upTo(p.max - p.min + 1).map((x) => x + p.min)) {
      const d = any(o), was = o.params.map((q) => readParam(d, q)), a = new Uint8Array(o.size), b = new Uint8Array(o.size).fill(255); writeParam(a, p, v); writeParam(b, p, v); a.forEach((x, i) => { used[i] |= x | (b[i] ^ 255); });
      writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), was[i], `${p.key} moves ${q.key}`); }); assert.ok(o.layout.some((l) => l.group === p.group), p.group);
    }
    assert.deepEqual(P.upTo(o.size).filter((i) => !used[i]), o === program ? [53] : [], o.key);
  }
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length); assert.ok(generatorOf(program)); assert.equal(P.bend(128), 0); assert.equal(P.bend(0), -255); assert.equal(P.bend(255), 255); for (let x = -255; x < 256; x++) assert.ok(Math.abs(P.bend(P.unbend(x)) - x) <= 2, x);
});

test('reading: when SAVE is pressed on the unit, SS the program and AS the memory', async () => {
  const x = open(), api = x.api('program'), wait = program.fetch(api); assert.match(x.said[0], /shows SS/); assert.equal(x.hear.length, 1); x.hear[0](x.sim.dump(false)[0]); assert.equal(hex(await wait), hex(x.st.edit)); assert.equal(x.hear.length, 0); assert.equal(x.sent.length, 0);
  const all = program.slots.fetch(api, 0, 57); assert.match(x.said[1], /shows AS/); x.hear[0](x.sim.dump()[0]); assert.equal(hex(await all), hex(x.sim.stored(107)));
  assert.equal(hex(await program.slots.fetch(api, 0, 149)), hex(x.sim.stored(199))); assert.equal(program.slots.names(0)[0], P.CATEGORIES[x.sim.stored(50)[0] - 1]); assert.equal(hex(await settings.fetch(api)), hex(P.initSettings()));
  const f = program.slots.fetch(api, 1, 7); await new Promise((r) => { setTimeout(r, 5); }); assert.equal(x.sim.program(), 7); x.hear[0](x.sim.dump(false)[0]); assert.equal(hex(await f), hex(x.sim.stored(7)));
  const w = program.fetch(api); x.hear[0](other(3, new Uint8Array(34))); await assert.rejects(w, /another Bass Station/); assert.equal(program.slots.names(1).length, 50);
  x.put(program.slots.recall(0, 149, x.ctx)); assert.equal(x.sim.program(), 199);
});

test('changes: a controller when it comes near enough, else the whole program', () => {
  const x = open(), d = any(program); x.put(program.sendAll.build(d)); assert.equal(hex(x.st.edit), hex(d)); let cc = 0;
  for (const p of program.params) { writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max - 1); const out = program.sendParam(p, 0, d, x.ctx); assert.equal(out.length, 1); if (out[0][0] === 0xb0) cc += 1; x.put(out); const want = P.usable(d); if (p.key !== 'semitone') x.st.edit.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= (out[0][0] === 0xb0 ? 1 : 0), `${p.key} ${i}`)); assert.equal(readParam(x.st.edit, param('semitone')), readParam(want, param('semitone'))); x.put([P.single(d)]); }
  assert.ok(cc > 35, cc);
});

test('a store needs the memory and keeps the rest; the settings too', async () => {
  const x = open({ write: true }), api = x.api('unit'), d = any(program); assert.throws(() => program.slots.store(0, 5, x.ctx, d), /read the memory/i); assert.throws(() => settings.sendAll.build(P.initSettings()), /Get from device/);
  const before = x.st.mem.slice(), read = settings.actions[0].run(api); x.hear[0](x.sim.dump()[0]); await read; assert.match(x.said.at(-1), /were read/);
  const out = program.slots.store(0, 5, x.ctx, d); assert.equal(def.skipOnSend(out[0]), null); assert.match(def.sendQuestion(out).text, /50 to 55/); x.put(out); before.set(P.usable(d), 5 * 54); assert.equal(hex(x.st.mem), hex(before));
  const s = settings.init(); writeParam(s, settings.params.find((p) => p.key === 'rx'), 9); x.put(settings.sendAll.build(s)); assert.equal(x.st.mem[0x1ffc], 9); assert.equal(hex(x.st.mem.slice(0, P.SETTINGS)), hex(before.slice(0, P.SETTINGS))); assert.equal(x.st.mem[P.CURRENT], before[P.CURRENT]); assert.ok(!x.st.damaged);
  x.put(open().sim ? [P.single(d)] : []); assert.throws(() => settings.sendAll.build(s), /Get from device/); // another port: nothing is kept
});

test('knobs and dumps of the unit reach the editor', () => {
  open(); const d = program.init(), hear = (raw, x = d) => program.receive(u8(raw), x, { channel: 0 }); assert.equal(hear([0xb0, 111, 100])[30], 201); assert.equal(hear([0xb1, 111, 100]), null); assert.equal(hear([0xb0, 3, 1]), null); assert.equal(hear([0xb0, 107, 10])[40], 20); assert.equal(hear([0xb0, 64, 127])[4] & 8, 8);
  assert.equal(hear([0xb0, 10, 30])[52], 30); assert.equal(hear([0xb0, 92, 30]), null); const e = u8(d); P.setIn(e, 'panBy', 1); assert.equal(hear([0xb0, 10, 30], e), null); assert.equal(hear([0xb0, 92, 120], e)[52], 99); const f = any(program); assert.equal(hex(hear(P.single(f))), hex(f));
});

test('what never goes out', () => {
  const m = P.memory(new Uint8Array(P.MEMORY)); assert.equal(m.length, 16392); assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(P.memory(new Uint8Array(P.MEMORY + 2))), /past the end/); assert.match(def.skipOnSend(P.memory(new Uint8Array(100))), /damaged/); assert.match(def.skipOnSend(P.memory([])), /damaged/);
  const s = P.single(program.init()); assert.equal(s.length, 116); assert.equal(def.skipOnSend(s), null); assert.match(def.skipOnSend(u8([...s.slice(0, 115), 0, 0, 0xf7])), /past the end/); assert.equal(def.skipOnSend(u8([0x90, 60, 1])), null);
  assert.match(def.skipOnSend(other(3, new Uint8Array(34))), /wrongly/); assert.match(def.skipOnSend(other(2, new Uint8Array(32))), /wrongly/); assert.equal(def.recognise(u8([0xf0, 0, 0x20, 0x29, 3, 4, 0x22, 0xf7])), false); assert.ok(def.gapAfter(m) >= 400);
});

test('files: a complete dump, single programs and the ones of the Rack and the keyboard', () => {
  const x = open(), m = x.sim.dump()[0], items = def.libraryItems([m]); assert.equal(items.length, 152); assert.equal(items[1].label, 'Program 50'); assert.equal(hex(items[150].data), hex(x.sim.stored(199))); assert.match(def.sendQuestion([m]).text, /all user programs and the settings/); assert.equal(hex(settings.fromSyx([m])), hex(P.initSettings()));
  const r = R.initProgram(); R.setIn(r, 'slope', 1); R.setIn(r, 'sync', 1); R.setIn(r, 'trigger', 2); R.setIn(r, 'speed', 77); const got = program.fromSyx([other(3, r)]);
  for (const [a, b] of Object.entries({ wave1: 'wave1', range2: 'range2', mix: 'mix', sync: 'sync', trigger: 'trigger', speed1: 'speed', speed2: 'speed', cutoff: 'cutoff', width2: 'width2', attack2: 'attack2', bend1: 'bendRange', wheelPitch: 'wheelPitch' })) assert.equal(get(got, a), readParam(r, R.PARAMS.find((p) => p.key === b)), a);
  assert.ok(P.twelve(got) && R.twelve(r)); assert.equal(get(got, 'arpRate'), 0); assert.equal(get(got, 'pan'), 64); assert.equal(get(got, 'track'), 0); assert.match(def.describe(other(3, r)), /Rack/);
  const [item] = def.libraryItems([other(2, new Uint8Array(32))]); assert.equal(item.label, 'Program of the keyboard'); assert.equal(item.msgs.length, 0); assert.equal(item.data.length, 54); assert.equal(rackDef.isOwn(P.single(program.init())), false); assert.equal(def.isOwn(R.single(r)), false);
});

test('the common format: the same settings between two units, other Bass Stations and synths both ways', () => {
  for (let i = 0; i < 40; i++) { const d = any(program); assert.equal(hex(program.fromCommon(program.toCommon(d), program.init()).data), hex(d)); }
  const d = program.init(); for (const [k, v] of Object.entries({ wave2: 0, widthBy2: 1, width2: 200, range2: 2, semitone: 7, detune: 200, mix: 140, sync: 1, sub: 90, noise: 70, resonance: 120, filterLfo: 160, env1: 200, env2: 200, lfo1: 140, lfo2: 140, portamento: 50, trigger: 1, velocity1: 90, attack2: 30, track: 100, wave2l: 3, chorusType: 1, chorusDepth: 60, drive: 30 })) P.setIn(d, k, v);
  for (const slope of [0, 1]) {
    P.setIn(d, 'slope', slope); const c = structuredClone(program.toCommon(d)); delete c.extra; assert.equal(c.filter.slope, slope ? 24 : 12); const { data: back } = program.fromCommon(c, program.init());
    for (const k of ['wave1', 'wave2', 'range2', 'semitone', 'mix', 'sync', 'sub', 'noise', 'slope', 'cutoff', 'resonance', 'track', 'filterLfo', 'filterEnv', 'env1', 'lfo2', 'portamento', 'trigger', 'attack1', 'attack2', 'sustain2', 'velocity1', 'speed1', 'speed2', 'wave1l', 'wave2l', 'bend1', 'bend2', 'chorusType', 'chorusDepth', 'drive']) assert.ok(Math.abs(get(back, k) - get(d, k)) <= 1, `${k} ${get(d, k)} ${get(back, k)}`); assert.equal(P.detuneCents(back[16]), P.detuneCents(d[16])); assert.ok(Math.abs(back[39] - 200) <= 1);
  }
  const rack = rackDef.objects[0], down = rack.fromCommon(program.toCommon(d), rack.init()); assert.equal(down.data.length, 34); assert.ok(down.report.dropped.length); assert.equal(R.twelve(down.data), P.twelve(d)); assert.equal(program.fromCommon(rack.toCommon(rack.init()), program.init()).data.length, 54);
  const from = dw.objects[0], o = program.fromCommon(from.toCommon(from.init()), program.init()); assert.ok(o.report.mapped.length > 5); assert.ok(from.fromCommon(program.toCommon(d), from.init()).data); const s = any(settings); assert.equal(hex(settings.fromCommon(settings.toCommon(s), settings.init()).data), hex(s));
});
