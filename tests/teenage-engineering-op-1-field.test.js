// Teenage Engineering OP-1 field (teenage-op1-field.js) against the tables "incoming midi messages" and "incoming midi control change messages"
// of the maker's guide 1.7.0, written down here once more. They prove the document, not the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, tempoOf, simulate } from '../js/devices/defs/teenage-op1-field.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const ctx = { channel: 4 }, by = (o, key) => o.params.find((p) => p.key === key), msg = (p, v) => p.send(v, ctx).slice(0, 3);
const TABLE = { sound: { param1: 46, param2: 47, param3: 48, param4: 49, env1: 50, env2: 51, env3: 52, env4: 53, fx1: 54, fx4: 57, lfo1: 58, lfo4: 61, mode: 93 }, mixer: { mfx1: 70, mfx4: 73, comp1: 74, comp4: 77, low: 90, mid: 91, high: 92 }, tape: { record: 78, tempo: 80, metronome: 81, sustain: 64 } };
const PRESS = { sound: { Randomize: [62, 127], 'Reset patch': [63, 127] }, tape: { Play: [105, 127], Stop: [104, 127], 'Previous bar': [82, 127], 'Next bar': [83, 127], 'To start': [84, 127], 'To end': [85, 127], 'Loop in': [86, 127], 'Loop out': [87, 127], Loop: [88, 127], 'Octave down': [79, 0], 'Octave up': [79, 127], 'Notes off': [123, 0] } };

test('every controller of the guide, on its number and channel', () => {
  const used = new Set();
  for (const [page, rows] of Object.entries(TABLE)) for (const [key, n] of Object.entries(rows)) assert.deepEqual(msg(by(T[page], key), 127), [0xb4, n, 127], key);
  for (const o of def.objects) for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [0, 1, 127]) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); const m = p.send(v, ctx); if ((m[0] & 0xf0) === 0xb0) used.add(m[1]); }
  for (const t of [1, 2, 3, 4]) for (const [k, n] of [['volume', 7], ['mute', 9], ['pan', 10]]) assert.deepEqual(msg(by(T.mixer, k + t), 127), [0xb0 + t - 1, n, 127]);
  const sent = []; const api = { ctx, send: (m) => sent.push([...m]), confirm: async () => true };
  return (async () => {
    for (const [page, rows] of Object.entries(PRESS)) for (const [label, [n, v]] of Object.entries(rows)) { sent.length = 0; await T[page].actions.find((a) => a.label === label).run(api); assert.deepEqual(sent, [[0xb4, n, v]], label); used.add(n); }
    const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i); assert.deepEqual([...used].sort((a, b) => a - b), [7, 9, 10, ...span(46, 64), ...span(70, 88), ...span(90, 93), 102, 104, 105, 123], 'all of the guide, and nothing else');
  })();
});
test('slots: program 0-7 synth, 8-15 drum; CC 102 on channel 1-8', () => {
  const p = by(T.tape, 'program'), s = by(T.tape, 'slot'); assert.deepEqual(p.send(1, ctx), [0xc4, 0]); assert.equal(formatParam(p, 9), 'Drum 1'); assert.deepEqual(p.send(16, ctx), [0xc4, 15]); assert.deepEqual(p.send(0, ctx), []); assert.deepEqual(s.send(8, ctx), [0xb7, 102, 127]);
});
test('tempo: the three ranges of the guide', () => {
  assert.deepEqual([0, 5, 6, 120, 121, 127].map(tempoOf), [40, 50, 52, 166, 168, 180]); const p = by(T.tape, 'tempo'); for (let v = 0; v < 128; v++) assert.equal(p.parse(formatParam(p, v)), v); assert.equal(p.parse('120'), 74); assert.equal(p.parse('fast'), null);
});
test('in drum mode the controls carry the names of the drum sampler', () => {
  const name = (key, mode) => { const p = by(T.sound, key), d = T.sound.init(); d[0] = mode; return { ...p, ...p.dynamic?.(d) }.label; };
  assert.deepEqual(['param1', 'param2', 'param3', 'param4', 'env1', 'env2', 'env3', 'env4'].map((k) => name(k, 127)), ['Pitch', 'Loop in', 'Loop out', 'Play mode', 'Attack', 'Gain', 'Release', 'Smooth']); assert.equal(name('env2', 0), 'Decay');
});
test('nothing is sent as a whole, and randomize and reset ask first', async () => {
  for (const o of def.objects) assert.ok(!o.sendAll && !o.toSyx && o.history === false); const sent = []; for (const a of T.sound.actions) await a.run({ ctx, send: (m) => sent.push(m), confirm: async () => false }); assert.equal(sent.length, 0);
  const sim = simulate(); sim.handle([0xb2, 7, 9]); sim.handle([0xb9, 7, 9]); sim.handle([0xc0, 3]); assert.deepEqual([[...sim.state.cc], sim.state.slot, sim.state.other.length], [[['7.3', 9]], 3, 1]); assert.equal(def.describe([0xb0, 80, 0]), 'OP-1 field Tempo: 40 BPM');
});
