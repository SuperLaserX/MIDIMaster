// Moog Mother-32: its messages, the pattern as notes and as a MIDI file, the demo unit. Its own firmware runs in tests/moog-mother-32-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import m32, { initPattern, takes, patternToMidi, patternFromMidi, STEPS, REST, SIZE, internals } from '../js/devices/defs/moog-mother-32.js';
import { formatParam } from '../js/core/model/memmap.js';

const [pattern, controls, global] = m32.objects, ctx = { channel: 2 }, { PATTERN, CONTROLS, SETTINGS } = internals;
const by = (k) => PATTERN.find((p) => p.key === k), hidden = (k, d) => !!by(k).dynamic(d).hidden;
const api = (data, answers = []) => { const a = { ctx, data, sent: [], asked: [], told: [], needsConnection: () => true, send: (m) => { a.sent.push(...m); }, confirm: async (t, x) => { a.asked.push([t, x]); return answers.shift() ?? true; }, toast: (t) => a.told.push(t), form: async () => ({ by: '-5' }) }; return a; };
const make = (list) => { const d = initPattern(); d[0] = list.length - 1; list.forEach(([n, k], s) => { d[1 + 2 * s] = n; d[2 + 2 * s] = k ?? 0; }); return d; };

test('every setting has its place, its help or its note', () => {
  assert.equal(PATTERN.length, 1 + 3 * STEPS); assert.equal(new Set(PATTERN.map((p) => p.key)).size, PATTERN.length);
  const d = initPattern(); assert.equal(d.length, SIZE);
  for (const s of [1, 2, 17, 32]) { by(`note${s}`).set(d, 60 + s); by(`accent${s}`).set(d, 1); if (s > 1) by(`tie${s}`).set(d, 1); assert.deepEqual([by(`note${s}`).get(d), by(`accent${s}`).get(d), by(`tie${s}`).get(d)], [60 + s, 1, s > 1 ? 1 : 0]); }
  by('note2').set(d, -1); assert.equal(d[3], REST); assert.ok(hidden('accent2', d) && hidden('tie2', d) && hidden('tie3', d) && hidden('tie1', d)); assert.ok(!hidden('tie4', d));
  assert.equal(formatParam(by('note1'), -1), 'Rest'); assert.equal(by('note1').parse('C4'), 60); assert.equal(by('note1').parse('rest'), -1); assert.equal(by('note1').parse('x'), null);
  for (const v of [0, 48, 61, 120]) assert.equal(by('note1').parse(by('note1').format(v)), v);
  for (const p of [...CONTROLS, ...SETTINGS]) assert.ok(p.help, p.key);
});

test('messages: the numbers are those that go over the cable', () => {
  assert.deepEqual(pattern.slots.recall(0, 0, ctx), [[0xc2, 1]]); assert.deepEqual(pattern.slots.recall(7, 7, ctx), [[0xc2, 64]]);
  assert.deepEqual(global.sendParam(SETTINGS[0], 0, null, ctx), [[0xc2, 71]]); assert.deepEqual(global.sendParam(SETTINGS[0], 15, null, ctx), [[0xc2, 86]]);
  assert.deepEqual(global.sendParam(SETTINGS[1], 7, null, ctx), [[0xb2, 101, 0], [0xb2, 100, 0], [0xb2, 6, 7], [0xb2, 101, 127], [0xb2, 100, 127]]);
  assert.deepEqual(controls.sendAll.build(controls.init(), ctx).map((m) => m[1]), [1, 2, 4, 7, 5, 65, 64]);
  assert.equal(CONTROLS[0].format(127), '5.00 V'); assert.equal(CONTROLS[0].format(0), '-5.00 V'); assert.equal(CONTROLS[0].parse('2.5'), 95);
  assert.match(m32.describe([0xc2, 9]), /bank 2, pattern 1/); assert.match(m32.describe([0xc0, 72]), /Clock/); for (const v of [0, 65, 70, 87]) assert.equal(m32.describe([0xc0, v]), null);
  assert.ok(m32.noSysex && !m32.recognise([0xf0, 4, 0x14, 0x17, 0xf7]));
});

test('a pattern as notes: accents by velocity, a tie holds the key, rests are asked for', () => {
  const d = make([[REST], [60, 1], [62, 2], [62, 3], [REST], [REST], [50, 2]]);
  assert.deepEqual(takes(d, ctx), [{ rests: 1 }, { notes: [[0x92, 60, 120], [0x92, 62, 64], [0x82, 60, 0], [0x92, 62, 120], [0x82, 62, 0], [0x82, 62, 0]] }, { rests: 2 }, { notes: [[0x92, 50, 64], [0x82, 50, 0]] }]);
  assert.equal(takes(initPattern(), ctx).length, 1); assert.equal(takes(initPattern(), ctx)[0].notes.length, 32);
});

test('Record into the unit asks first, asks for the rests, and stops when told', async () => {
  const d = make([[48], [REST], [50]]), run = pattern.actions[0].run;
  let a = api(d); assert.equal(await run(a), true); assert.equal(a.asked.length, 2); assert.match(a.asked[0][1], /SHIFT \+ RESET \+ PATTERN/); assert.match(a.asked[1][1], /once/); assert.equal(a.sent.length, 4); assert.match(a.told[0], /RUN\/STOP/);
  a = api(d, [false]); assert.equal(await run(a), false); assert.equal(a.sent.length, 0);
  a = api(d, [true, false]); assert.equal(await run(a), false); assert.equal(a.sent.length, 2);
  a = api(d); await controls.actions.find((x) => x.label === 'Transpose').run(a); assert.deepEqual(a.sent, [[0x92, 43, 64], [0x82, 43, 0]]);
});

test('MIDI files both ways', () => {
  const d = make([[60, 1], [62, 2], [62, 3], [REST], [50], [120, 2]]); assert.deepEqual([...patternFromMidi(patternToMidi(d))], [...d]);
  const full = make(Array.from({ length: 32 }, (_, i) => [i % 7 === 4 ? REST : 30 + i, i % 7 === 4 ? 0 : (i % 2) | (i && i % 7 !== 5 && i % 3 === 0 ? 2 : 0)])); assert.deepEqual([...patternFromMidi(patternToMidi(full))], [...full]);
  assert.equal(patternFromMidi(patternToMidi(make([[REST]]))), null); assert.equal(patternFromMidi(Uint8Array.from([1, 2])), null);
});

test('the demo unit takes them', () => {
  const s = m32.simulate(), d = make([[60, 1], [62, 2], [50]]);
  for (const x of takes(d, ctx)) for (const m of x.notes) s.handle(m);
  assert.deepEqual(s.state.steps, [{ note: 60, accent: true, tie: false, gate: 8 }, { note: 62, accent: false, tie: true, gate: 4 }, { note: 50, accent: false, tie: false, gate: 4 }]);
  for (const m of [...global.sendAll.build(Uint8Array.from([9, 5]), ctx), ...pattern.slots.recall(2, 3, ctx), ...controls.sendAll.build(Uint8Array.from([1, 2, 3, 4, 5, 127, 0]), ctx)]) s.handle(m);
  assert.deepEqual([s.state.assign, s.state.bend, s.state.pattern, [...s.state.controls]], [9, 5, 19, [1, 2, 3, 4, 5, 127, 0]]);
  s.handle([0xfa]); s.handle([0x90, 55, 1]); assert.equal(s.state.transpose, 7); assert.equal(s.state.steps.length, 3);
});
