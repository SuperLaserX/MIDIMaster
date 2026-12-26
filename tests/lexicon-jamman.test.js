// Lexicon JamMan remote: messages, echo times, the mode's programs, the simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test, params, powerOn, sendAll, timeControllers, tempoWords, wordsOf, describe, PROGRAMS, simulate } from '../js/devices/defs/lexicon-jamman.js';
import { writeParam } from '../js/core/model/memmap.js';

const { O } = _test, P = Object.fromEntries(params.map((p) => [p.key, p])), ctx = { channel: 2 };
const change = (d, key, v) => { writeParam(d, P[key], v); const m = P[key].send(v, d, ctx); P[key].after?.(d, v, ctx); return m; };

test('single settings on the chosen channel', () => {
  const d = powerOn();
  assert.deepEqual(change(d, 'mode', 0), [0xb2, 1, 0]); assert.deepEqual(change(d, 'beats', 7), [0xb2, 0, 7]); assert.deepEqual(change(d, 'sync', 0), [0xb2, 2, 0]);
  assert.deepEqual(change(d, 'divide', 3), [0xb2, 6, 3]); assert.deepEqual(change(d, 'feedback', 8), [0xc2, 16]); assert.deepEqual(change(d, 'level', 7), [0xc2, 15]);
  assert.deepEqual(change(d, 'reverse', 1), [0xb2, 3, 1]); assert.deepEqual(change(d, 'knobs', 3), [0xb2, 4, 3]); assert.deepEqual(change(d, 'out', 1), [0xb2, 5, 1]); assert.equal(change(d, 'memory', 1), null);
});
test('echo times: within 1 ms of the wanted time, valid controllers', () => {
  for (let ms = 2; ms < 33555; ms = Math.ceil(ms * 1.07)) {
    const x = Math.min(1048575, Math.round(ms * 31.25)), l = timeControllers(x);
    assert.ok(l.every(([n, v]) => n >= 6 && n <= 11 && v >= 0 && v <= 127), `${ms}`); assert.ok(Math.abs(wordsOf(l) - x) <= 32, `${ms}: ${wordsOf(l)} for ${x}`);
  }
  assert.equal(tempoWords(60, 24, 1), 16368);
});
test('tempo and note give the time; the memory limits it', () => {
  const d = powerOn(); d[O.mode] = 1; change(d, 'bpm', 100); assert.equal(P.time.get(d), 600); change(d, 'note', 4); assert.equal(P.time.get(d), 300); change(d, 'bpm', 300); assert.equal(P.time.get(d), 100);
  writeParam(d, P.time, 20000); assert.equal(P.time.get(d), 8389); change(d, 'memory', 1); writeParam(d, P.time, 20000); assert.equal(P.time.get(d), 20000);
});
test('a mode change resets what the unit resets; the whole send starts with the mode and asks when it clears loops', () => {
  const d = powerOn(); change(d, 'feedback', 4); change(d, 'time', 500); change(d, 'mode', 1); assert.equal(P.time.get(d), 80); assert.equal(d[O.feedback], 0);
  const all = def.objects[0].sendAll; assert.equal(all.question(d), null); d[O.mode] = 2; assert.match(all.question(d), /clears/); for (const m of [0, 1, 2]) { d[O.mode] = m; assert.deepEqual(sendAll(d, ctx)[0], [0xb2, 1, m]); }
});
test('simulator, names, knob moves', () => {
  const s = simulate(), d = powerOn(); writeParam(d, P.time, 1234); d[O.divide] = 2; for (const m of sendAll(d, {})) s.handle(m); assert.ok(Math.abs(s.state.words * 2 - 1234 * 31.25) < 34); assert.deepEqual(s.state.programs, [9]);
  s.handle([0xb1, 1, 0]); assert.equal(s.state.mode, 1); assert.equal(describe([0xc0, 0]), 'JamMan program 1 (Loop: Tap, Echo: Tap, Sample: Tap)'); assert.equal(describe([0xb0, 6, 2]), 'JamMan divide the echo time 2'); assert.equal(describe([0xb0, 12, 2]), null);
  assert.ok(PROGRAMS.every((p) => p.length === 20)); d[O.knobs] = 0; const r = _test.receive([0xb0, 2, 0], d); assert.equal(r[O.modeKnob], 0); assert.equal(r[O.mode], 2); assert.equal(P.modeKnob.format(8), 'Echo'); assert.equal(P.modeKnob.format(1), 'Punch-in loop, 24'); assert.equal(P.modeKnob.format(15), 'Phrased loop, 24'); assert.equal(_test.receive([0xb1, 2, 0], d), null);
});
