// The JamMan editor's messages, run through the unit's own V3 software (whole messages at its UART).
import test from 'node:test';
import assert from 'node:assert/strict';
import { JamMan, present } from '../tools/lexicon/emu/jamman.mjs';
import { params, powerOn, sendAll, timeControllers, wordsOf, _test } from '../js/devices/defs/lexicon-jamman.js';
import { writeParam } from '../js/core/model/memmap.js';

const { O } = _test, skip = !present() && 'no JamMan software here', P = Object.fromEntries(params.map((p) => [p.key, p]));
const A = { feedback: 0xe373, level: 0xe35d, mode: 0xe37f, knobs: 0xe348, out: 0xe347, sync: 0xe25a, beats: 0xe36b, reverse: 0xe244, hold: 0xe371, bypass: 0xe372, repeat: 0xe23a, rate: 0xe370 };
const words = (b) => b.ram[0xe216] | (b.ram[0xe217] << 8) | (b.ram[0xe218] << 16);
const make = () => { const b = new JamMan(); b.boot(7000); b.take(); return b; }, put = (b, msgs, ms = 260) => { for (const m of msgs) b.midi(m, ms); };

test('power-on, every setting and the whole sends', { skip }, () => {
  const b = make(), d = powerOn(); for (const k of ['mode', 'knobs', 'out', 'sync', 'reverse', 'feedback']) assert.equal(b.ram[A[k]], d[O[k]], k); assert.equal(words(b), 2500);
  for (const [k, l] of [['mode', [0, 2, 1]], ['beats', [1, 5, 127]], ['sync', [0, 1]], ['reverse', [1, 0]], ['knobs', [0, 1, 2, 3]], ['out', [1, 0]]]) for (const v of l) { put(b, [P[k].send(v, d, {})]); assert.equal(b.ram[A[k]], v, `${k} ${v}`); }
  for (const v of [0, 1, 5, 7, 8]) { put(b, [P.feedback.send(v, d, {})]); assert.equal(b.ram[A.feedback], Math.min(15, v * 2)); }
  put(b, [[0xb0, 1, 2]]); for (const v of [0, 1, 6, 7]) { put(b, [P.level.send(v, d, {})]); assert.equal(b.ram[A.level], v * 2); }
  for (const m of [0, 1, 2]) { d[O.mode] = m; d[O.divide] = 3; writeParam(d, P.time, 750); put(b, sendAll(d, {})); assert.equal(b.ram[A.mode], m); if (m === 1) assert.equal(words(b), Math.floor(wordsOf(timeControllers(Math.round(750 * 31.25))) / 3)); }
});
test('echo times and undocumented programs', { skip }, () => {
  const b = make();
  for (const ms of [2, 5, 80, 333, 500, 1999, 4321, 8000, 8388, 20000, 33554]) { const l = timeControllers(Math.min(1048575, Math.round(ms * 31.25))); put(b, l.map(([n, v]) => [0xb0, n, v]), 150); assert.equal(words(b), wordsOf(l), `${ms} ms`); }
  const on = (n, k, seen) => { for (const v of seen) { put(b, [[0xc0, n - 1]]); assert.equal(b.ram[A[k]], v, `program ${n}`); } };
  on(18, 'hold', [1, 0]); on(19, 'hold', [2, 0]); on(20, 'bypass', [255, 0]); on(2, 'bypass', [255, 0]); on(4, 'rate', [1, 0]); on(6, 'rate', [2, 0]); on(7, 'rate', [3, 0]);
  put(b, [[0xb0, 1, 2], [0xc0, 0], [0xc0, 0]]); on(4, 'reverse', [1, 0]); on(18, 'repeat', [1, 0, 1]); on(17, 'repeat', [0]);
});
test('knob moves come as controllers 2 and 3', { skip }, () => {
  const b = make(); put(b, [[0xb0, 5, 1]]); b.take(); b.knobs.select = 3; b.run(400); b.knobs.mode = 6; b.run(400); assert.deepEqual(b.take().filter((v) => v < 0xf8), [0xb0, 2, 3, 0xb0, 3, 6]);
});
test('other channels, SysEx, notes and other controllers change nothing; no value stops the unit', { skip }, () => {
  const b = make(), keys = Object.values(A), state = () => [...keys.map((a) => b.ram[a]), words(b)].join(), was = state();
  for (const m of [[0xb1, 1, 0], [0xc1, 1], [0xbf, 6, 4], [0xf0, 6, 2, 0, 0x23, 1, 0, 0, 0, 0xf7], [0xf0, 0xb0, 1, 0xf7], [0x90, 60, 100], [0xe0, 1, 2], [0xc0, 20], [0xc0, 127], [0xb0, 1, 3], [0xb0, 12, 1], [0xb0, 64, 127], [0xb0, 121, 0], [0xb0, 123, 0]]) { put(b, [m]); assert.equal(state(), was, m.map((v) => v.toString(16)).join(' ')); }
  for (const m of [[0xb0, 11, 0], [0xb0, 7, 0], [0xb0, 8, 0], [0xb0, 0, 0], [0xb0, 6, 127], [0xb0, 6, 0], [0xb0, 10, 0], [0xb0, 9, 127]]) { put(b, [m, [0xb0, 1, 2]]); assert.equal(b.ram[A.mode], 2); put(b, [[0xb0, 1, 1]]); assert.equal(b.ram[A.mode], 1); }
});
