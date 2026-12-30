// The first Numa Compact: the editor's messages in the simulated unit and, where the update file is here, in the unit's own program
// (tools/studiologic/numa1_emu.mjs); library file and translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { SOUNDS, setting } from '../js/devices/defs/studiologic-numa-compact.js';

const T = def._test, { S, RANK } = T, [sound, unit] = def.objects;
const TOOL = new URL('../tools/studiologic/numa1_emu.mjs', import.meta.url);
const tool = existsSync(TOOL) ? await import(TOOL) : null, skip = !tool?.FILE && 'the update file is not here';
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const random = () => { const d = T.init(); for (const p of T.soundParams) d[p.offset] = p.min + rnd(p.max - p.min + 1); return d; };
/** What the page asks for, in the unit's order of the two sounds. */
const wanted = (d) => { const at = (i) => { const k = i + 1; return { sound: d[S[`sound${k}`]], on: true, volume: d[S[`volume${k}`]], reverb: d[S[`reverb${k}`]], effect: d[S[`effect${k}`]] }; }, two = d[S.on2]; return { parts: two ? (T.channelOf(d, 0) ? [at(1), at(0)] : [at(0), at(1)]) : [at(0)], ...Object.fromEntries(['volume', 'balance', 'wheel', 'reverb', 'effect'].map((k) => [k, d[S[k]]])) }; };
const same = (got, d) => { const w = wanted(d); assert.deepEqual({ ...got, parts: got.parts.filter((p) => p.on) }, w); };
const simState = (st) => ({ parts: st.parts.map((p) => ({ ...p })), volume: st.volume, balance: st.balance, wheel: st.wheel, reverb: st.reverb, effect: st.effect });

test('Send all sets the simulated unit, and each control alone does too', () => {
  const sim = def.simulate(), d = random(); T.sendAll(d).forEach((m) => sim.handle(m)); same(simState(sim.state), d);
  for (let n = 0; n < 400; n++) { const p = T.soundParams[rnd(T.soundParams.length)]; if (p.dynamic?.(d).hidden) continue; d[p.offset] = p.min + rnd(p.max - p.min + 1); sound.sendParam(p, d[p.offset], d).forEach((m) => sim.handle(m)); same(simState(sim.state), d); }
});
test('the page goes into its own file and back; the unit messages of a lock never go out', () => {
  const d = random(); assert.deepEqual([...sound.fromSyx(sound.toSyx(d))], [...d]); assert.ok(def.recognise(sound.toSyx(d)[0])); assert.ok(def.skipOnSend(sound.toSyx(d)[0]));
  assert.match(def.neverSend([0xf0, 0, 0x20, 0x1a, 0, 10, 1, 0, 0x7f, 0, 0, 0xf7]), /does not use/); assert.ok(def.neverSend(setting(8, 1))); assert.equal(def.neverSend(setting(20, 1)), null);
  assert.equal(def.neverSend([0xf0, 0, 0x20, 0x1a, 0, 10, 1, 0, 0, 0x37, 1, 0xf7]) !== null, true);
  for (const m of T.unitMsgs(T.initUnit().fill(60), T.unitParams)) assert.equal(def.neverSend(m), null);
});
test('translators: there and back, and from another keyboard', () => {
  const d = random(), c = sound.toCommon(d); assert.deepEqual([...sound.fromCommon(c, null).data], [...d]);
  const r = sound.fromCommon({ kind: 'performance', name: 'x', parts: [{ name: 'Grand Piano', on: true, level: 0.5 }, { name: 'Organ', on: true }, { name: 'Bass', on: true }] }, null);
  assert.equal(r.data[S.sound1], 0); assert.equal(r.data[S.volume1], 64); assert.ok(r.data[S.on2]); assert.match(r.report.dropped.join(), /two sounds/);
});

/** The settings in the unit's own memory. */
const own = (u) => ({ parts: [0, 1].map((n) => ({ sound: u.part(n, 0), on: !!u.part(n, 1), volume: u.part(n, 2), reverb: u.part(n, 9), effect: u.part(n, 8) })), volume: u.perf(2), balance: u.perf(5), wheel: u.perf(4), reverb: u.perf(13), effect: u.perf(14) });
test('OS 1.05: Send all and each control reach the settings of the unit', { skip, timeout: 280000 }, () => {
  for (const port of [0, 1]) {
    const u = new tool.Numa1(), send = (l) => l.forEach((m) => u.midi(m, port)), d = random(); send(T.sendAll(d)); same(own(u), d);
    for (let n = 0; n < 150; n++) { const p = T.soundParams[rnd(T.soundParams.length)]; if (p.dynamic?.(d).hidden) continue; d[p.offset] = p.min + rnd(p.max - p.min + 1); send(sound.sendParam(p, d[p.offset], d)); same(own(u), d); }
  }
});
test('OS 1.05: every pair of sounds takes the order that the editor works with', { skip, timeout: 280000 }, () => {
  const u = new tool.Numa1();
  for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) { u.midi([0xc0, SOUNDS[a][1]]); u.midi([0xc1, SOUNDS[b][1]]); assert.deepEqual([u.part(0, 0), u.part(1, 0)], RANK[b] > RANK[a] ? [b, a] : [a, b], `${a} and ${b}`); }
});
test('OS 1.05: presets, and the simulated unit does the same', { skip, timeout: 280000 }, () => {
  const u = new tool.Numa1(), sim = def.simulate();
  for (const i of [0, 7, 49]) { const m = sound.slots.recall('p', i); u.midi(m); sim.handle(m); assert.equal(u.global(2), i); assert.equal(sim.state.preset, i); }
  u.midi([0xcf, 50]); assert.equal(u.global(2), 49, 'there are 50');
});
test('OS 1.05: the unit settings reach the unit and its sound engine', { skip, timeout: 280000 }, () => {
  const u = new tool.Numa1(), d = T.initUnit(), AT = { 1: 1, 4: 4, 20: 0x29, 23: 0x2c }, eng = { 1: null };
  for (const p of T.unitParams) for (const v of [p.min, p.max]) {
    d[p.offset] = v; if (p.key === 'time') d[p.offset - 1] = 8;
    const out = unit.sendParam(p, v, d); if (p.key === 'kind' && !v) { assert.equal(out, null); continue; }
    out.forEach((m, k) => { const heard = u.midi(m), at = AT[m[9]] ?? m[9] + 0x15; assert.equal(u.global(at), m[10], `${p.key} ${k}`); if (eng[m[9]] === undefined && m[9] >= 10) assert.ok(heard.some((x) => x[1] === 0x41 && x[3] === at && x[4] === m[10]), `${p.key}: heard`); });
  }
  u.midi(setting(1, 57)); assert.equal(u.global(1), 69, 'out of range: not taken');
});
test('OS 1.05: notes on channel 16 play both sounds, on 1 and 2 one each', { skip }, () => {
  const u = new tool.Numa1(), d = random(); d[S.on2] = 1; T.sendAll(d).forEach((m) => u.midi(m));
  const play = (b) => u.midi(b).filter((x) => x[1] === 1).map((x) => x[2]);
  assert.deepEqual([play([0x9f, 60, 90]), play([0x90, 60, 90]), play([0x91, 60, 90]), play([0x92, 60, 90])], [[0, 1], [0], [1], []]);
});
