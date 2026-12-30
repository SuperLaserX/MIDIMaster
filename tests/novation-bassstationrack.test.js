// Bass Station Rack (js/devices/defs/novation-bassstationrack*.js): the bytes of a program, reading through Poly Mode, storing from program 40 on, what is
// never sent, the translator. tests/novation-bassstationrack-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/novation-bassstationrack.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/novation-bassstationrack-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const [program, settings] = def.objects, u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let seed = 9; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return o === program ? P.usable(d) : d; };
function open(more = {}) {
  const sim = def.simulate(more), sent = [], said = [], data = {}, hear = [];
  const put = (b) => { sent.push(u8(b)); return sim.handle(u8(b)) || []; };
  const client = { send: async (b) => { put(b); }, request: async (b, o) => { const r = put(b).filter((m) => o.collect(null, m)); if (!r.length) throw new Error('No reply'); return { messages: r.map((raw) => ({ raw })) }; } };
  const transport = { on: (_k, f) => { hear.push(f); return () => hear.splice(hear.indexOf(f), 1); } }, g = { objectData: data, client, transport }, ctx = { channel: 0 };
  T.on(g);
  return { sim, st: sim.state, sent, said, ctx, hear, put: (l) => l.forEach(put), api: (key) => ({ g, ctx, get data() { return data[key]; }, toast: (t) => said.push(t), send: (l) => l.forEach(put) }) };
}

test('every setting alone in its bits, all with a text; every byte is used', () => {
  for (const o of [program, settings]) {
    const used = new Uint8Array(o.size);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : P.upTo(p.max - p.min + 1).map((x) => x + p.min)) {
      const d = any(o), was = o.params.map((q) => readParam(d, q)), a = new Uint8Array(o.size), b = new Uint8Array(o.size).fill(255); writeParam(a, p, v); writeParam(b, p, v); a.forEach((x, i) => { used[i] |= x | (b[i] ^ 255); });
      writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), was[i], `${p.key} moves ${q.key}`); }); assert.ok(o.layout.some((l) => l.group === p.group), p.group);
    }
    assert.equal(used.filter((x) => !x).length, 0, o.key);
  }
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length); assert.ok(generatorOf(program)); assert.equal(P.bend(128), 0); assert.equal(P.bend(0), -128); assert.equal(P.bend(255), 127); for (let x = -128; x < 128; x++) assert.ok(Math.abs(P.bend(P.unbend(x)) - x) <= 1);
});

test('reading: Poly Mode on and WRITE on Protect; WRITE on Enable gives the memory; else the panel', async () => {
  const x = open(), api = x.api('program'); assert.equal(hex(await program.fetch(api)), hex(x.st.edit)); assert.equal(program.notLive, false);
  assert.equal(hex(await program.slots.fetch(api, 0, 7)), hex(x.sim.stored(47))); assert.equal(hex(await program.slots.fetch(api, 1, 7)), hex(x.sim.stored(7))); assert.equal(x.st.program, 7);
  const y = open({ write: true }), b = y.api('program'), before = hex(y.st.mem); y.st.edit[9] = 1; await assert.rejects(program.fetch(b), /set it to Protect/); assert.equal(program.notLive, true); assert.match(program.note(y.ctx, b.g), /stay here/); assert.deepEqual(program.sendParam(program.params[0], 0, program.init(), y.ctx), []);
  assert.equal(hex(await program.slots.fetch(b, 0, 7)), hex(y.sim.stored(47))); await assert.rejects(program.slots.fetch(b, 1, 7), /Protect/); assert.equal(hex(y.st.mem), before); assert.ok(!y.sent.some((m) => hex(m) === hex(P.ASK_PROGRAM)));
  const w = open({ write: true }); w.st.mem[P.CURRENT] = 45; assert.equal(hex(await program.fetch(w.api('program'))), hex(w.sim.stored(45)));
  const z = open({ poly: false }), c = z.api('program'); await assert.rejects(program.fetch(c), /Poly Mode/); const wait = settings.fetch(c); await new Promise((r) => { setTimeout(r, 5); }); assert.equal(z.hear.length, 1); z.hear[0](z.sim.dump()[0]); assert.equal(hex(await wait), hex(z.st.mem.slice(P.SETTINGS, P.SETTINGS + 5))); assert.equal(z.hear.length, 0);
});

test('changes and the whole program play; a store needs the memory and keeps the rest', async () => {
  const x = open(), api = x.api('program'), d = any(program); await program.fetch(api); x.put(program.sendAll.build(d)); assert.equal(hex(x.st.edit), hex(d)); for (const p of program.params) { writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max); x.put(program.sendParam(p, 0, d, x.ctx)); assert.equal(hex(x.st.edit), hex(P.usable(d)), p.key); }
  assert.throws(() => program.slots.store(0, 5, x.ctx, d), /read the memory/i); x.st.write = true; const before = x.st.mem.slice(); await settings.actions[0].run(x.api('unit')); assert.match(x.said.at(-1), /were read/);
  const out = program.slots.store(0, 5, x.ctx, d); assert.equal(def.skipOnSend(out[0]), null); assert.match(def.sendQuestion(out).text, /40 to 45/); x.put(out); assert.equal(await program.slots.stored(api, 0, 5, d), true); assert.equal(await program.slots.stored(api, 0, 6, d), false);
  before.set(P.usable(d), 5 * 34); assert.equal(hex(x.st.mem), hex(before));
  const s = settings.init(); writeParam(s, settings.params.find((p) => p.key === 'rx'), 9); x.put(settings.sendAll.build(s)); assert.equal(x.st.mem[P.SETTINGS + 4], 9); assert.equal(hex(x.st.mem.slice(0, P.SETTINGS)), hex(before.slice(0, P.SETTINGS))); assert.ok(!x.st.damaged);
  open(); assert.throws(() => settings.sendAll.build(s), /Get from device/); // another port: nothing is kept
});

test('knobs and dumps of the unit reach the editor', () => {
  open(); const d = program.init(), hit = program.receive(u8([0xb0, 111, 100]), d, { channel: 0 }); assert.equal(hit[15], 201); assert.equal(program.receive(u8([0xb1, 111, 100]), d, { channel: 0 }), null); assert.equal(program.receive(u8([0xb0, 20, 1]), d, { channel: 0 }), null);
  writeParam(d, program.params.find((p) => p.key === 'source'), 0); assert.equal(program.receive(u8([0xb0, 107, 10]), d, { channel: 0 })[11], 20); writeParam(d, program.params.find((p) => p.key === 'source'), 1); assert.equal(program.receive(u8([0xb0, 107, 10]), d, { channel: 0 })[0x19], 20);
  const e = any(program); assert.equal(hex(program.receive(P.single(e), d, { channel: 0 })), hex(e));
});

test('what never goes out: wrong lengths would write over the tuning values', () => {
  const m = P.memory(new Uint8Array(P.MEMORY)); assert.equal(m.length, 4100); assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(P.memory(new Uint8Array(P.MEMORY + 2))), /tuning/); assert.match(def.skipOnSend(P.memory(new Uint8Array(100))), /length/); assert.match(def.skipOnSend(m.slice(0, 7 + 11).length ? u8([...m.slice(0, 18), 0xf7]) : m), /damaged|length/);
  const s = P.single(program.init()); assert.equal(s.length, 76); assert.equal(def.skipOnSend(s), null); assert.match(def.skipOnSend(u8([...s.slice(0, 75), 0, 0, 0xf7])), /past the end/); assert.equal(def.skipOnSend(P.ASK_PROGRAM), null); assert.equal(def.skipOnSend(u8([0x90, 60, 1])), null);
  assert.match(def.skipOnSend(u8([0xf0, 0, 0x20, 0x29, 1, 2, 0x11, 0xf7])), /keyboard/); assert.match(def.skipOnSend(u8([0xf0, 0, 0x20, 0x29, 1, 3, 0x33, 0xf7])), /damaged/); assert.equal(def.recognise(u8([0xf0, 0, 0x20, 0x29, 3, 3, 0x22, 0xf7])), false);
  assert.ok(def.gapAfter(s) >= 40); assert.ok(def.gapAfter(m) > 1300); assert.equal(def.gapAfter(P.ASK_PROGRAM), 0);
});

test('files: a complete dump, single programs and the ones of the keyboard', () => {
  const x = open({ write: true }), step = def.fullDump[0], m = x.sim.handle(step.bytes())[0]; assert.ok(step.accept(m)); const items = def.libraryItems([m]); assert.equal(items.length, 62); assert.equal(items[1].label, 'Program 40'); assert.equal(hex(items[60].data), hex(x.sim.stored(99))); assert.match(def.sendQuestion([m]).text, /all user programs and the settings/);
  const keys = u8([0xf0, 0, 0x20, 0x29, 1, 2, 0x22, ...new Array(64).fill(0), 0xf7]), got = program.fromSyx([keys]); assert.equal(got.length, 34); assert.equal(got[3], 0x55); assert.equal(got[0x11], 16); assert.equal(def.skipOnSend(keys), null); assert.match(def.describe(keys), /keyboard/); assert.match(def.describe(m), /all programs/); assert.equal(hex(settings.fromSyx([m])), hex(x.st.mem.slice(P.SETTINGS, P.SETTINGS + 5)));
});

test('the common format: the same settings between two units, a sound of another synth both ways', () => {
  for (let i = 0; i < 40; i++) { const d = any(program); assert.equal(hex(program.fromCommon(program.toCommon(d), program.init()).data), hex(d)); }
  const d = program.init(), get = (o, k) => readParam(o, P.PARAMS.find((p) => p.key === k)); for (const [k, v] of Object.entries({ wave2: 0, widthBy2: 1, width2: 200, range2: 2, semitone: 7, detune: 150, mix: 140, sync: 1, resonance: 120, filterLfo: 160, env1: 200, env2: 200, lfo1: 140, lfo2: 140, portamento: 50, trigger: 1, velocity1: 90, attack2: 30 })) P.setIn(d, k, v);
  for (const slope of [0, 1]) {
    P.setIn(d, 'slope', slope); const c = structuredClone(program.toCommon(d)); delete c.extra; assert.equal(c.filter.slope, slope ? 12 : 24); const { data: back } = program.fromCommon(c, program.init());
    for (const k of ['wave1', 'wave2', 'range2', 'semitone', 'mix', 'sync', 'slope', 'cutoff', 'resonance', 'filterLfo', 'filterEnv', 'env1', 'lfo2', 'portamento', 'trigger', 'attack1', 'attack2', 'sustain2', 'velocity1', 'speed', 'lfoWave', 'bendRange']) assert.ok(Math.abs(get(back, k) - get(d, k)) <= 1 || (/^(lfo\d|env\d|filterLfo|filterEnv)$/.test(k) && Math.abs(P.bend(get(back, k)) - P.bend(get(d, k))) <= 1), `${k} ${get(d, k)} ${get(back, k)}`); assert.ok(Math.abs(P.detuneCents(back[1]) - P.detuneCents(d[1])) < 4); assert.ok(Math.abs(back[0x18] - 200) <= 1);
  }
  const from = dw.objects[0], o = program.fromCommon(from.toCommon(from.init()), program.init()); assert.equal(o.data.length, 34); assert.ok(o.report.mapped.length > 5); assert.ok(from.fromCommon(program.toCommon(d), from.init()).data);
  const s = any(settings); assert.equal(hex(settings.fromCommon(settings.toCommon(s), settings.init()).data), hex(s));
});
