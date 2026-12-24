// Yamaha QY300 editor (js/devices/defs/yamaha-qy300*.js): messages, demo unit, translators, songs. The checks against the unit's own
// operating system: yamaha-qy300-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/yamaha-qy300.js';
import * as S from '../js/devices/defs/yamaha-qy300-song.js';
import { writeMidi } from '../js/devices/defs/yamaha-qy700-smf.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const mix = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p]));
const send = (key, v) => { const d = D.init(); writeParam(d, P[key], v); return mix.sendParam(P[key], v, d, {}); };

test('QY300: messages', () => {
  assert.deepEqual(send('voice3', 4), [[0xb2, 0, 0], [0xc2, 4]]);
  assert.deepEqual(send('voice10', 25), [[0xc9, 25]], 'a kit has no bank');
  assert.deepEqual(send('pan1', 15), [[0xb0, 10, 120]]);
  assert.deepEqual(send('reverb1', 8), [[0xb0, 91, 114]]);
  assert.deepEqual(send('bend2', 12), [[0xb1, 101, 0], [0xb1, 100, 0], [0xb1, 6, 12], [0xb1, 38, 0], [0xb1, 101, 127], [0xb1, 100, 127]]);
  assert.deepEqual(send('master', 100), [[0xf0, 0x7f, 0x7f, 4, 1, 0, 100, 0xf7]]);
  assert.equal(P.bend10, undefined, 'channel 10 takes no RPN');
  assert.ok(def.neverSend([0xf0, 0x43, 0x13, 0x18, 0x5a, 0, 0xf7]) && def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 1, 0xf7]));
  assert.equal(def.neverSend(D.masterTune(99)), null);
});

test('QY300: Send all sets the demo unit as the page', () => {
  const d = D.init(), sim = D.simulate();
  D.PARAMS.forEach((p, i) => writeParam(d, p, p.options ? p.options[(i * 7) % p.options.length][0] : p.min + ((i * 13) % (p.max - p.min + 1))));
  for (const m of D.allMsgs(d)) sim.handle(m);
  for (const p of D.PARAMS) assert.equal(readParam(sim.state.data, p), readParam(d, p), p.key);
  for (let v = -100; v < 100; v++) { writeParam(d, P.fine1, v); for (const m of D.paramMsgs(P.fine1, d)) sim.handle(m); assert.equal(readParam(sim.state.data, P.fine1), v); }
  for (let v = -99; v < 100; v++) { writeParam(d, P.tune, v); for (const m of D.paramMsgs(P.tune, d)) sim.handle(m); assert.equal(readParam(sim.state.data, P.tune), v); }
});

test('QY300: translators', () => {
  const d = D.init(); writeParam(d, P.voice1, 40); writeParam(d, P.voice10, 40); writeParam(d, P.pan1, 2); writeParam(d, P.coarse4, -5);
  const c = mix.toCommon(d); assert.deepEqual(Array.from(mix.fromCommon(c, D.init()).data), Array.from(d));
  assert.equal(c.parts[0].name, 'Violin'); assert.equal(c.parts[9].name, 'Brush');
  delete c.extra; assert.deepEqual(Array.from(mix.fromCommon(c, D.init()).data), Array.from(d), 'by names alone');
  c.parts[0].rhythm = true; assert.match(mix.fromCommon(c, D.init()).report.dropped[0], /channel 10/);
});

const midi = () => writeMidi({ name: 'My Song Name', tempo: 300, meters: [{ measure: 0, meter: 0x14 }, { measure: 2, meter: 0x1c }], chords: [{ beat: 0, push: 0, root: 0, type: 1, bass: 12, bassType: 28 }],
  tracks: [0, 1, 9].map((channel) => ({ name: `T${channel}`, channel, events: [{ tick: 0, program: 5, flag: 0, bank: [0, 0] }, { tick: 0, note: 60, vel: 90, gate: 240 }, { tick: 1440, note: 62, vel: 91, gate: 1440 }], length: 4320 })) });
test('QY300: a MIDI file as a song', () => {
  const f = S.fromMidi(Uint8Array.from(midi()));
  assert.equal(f.name, 'My Song'); assert.equal(f.tempo, 255); assert.equal(f.sources.length, 3); assert.deepEqual(S.suggest(f.sources), [0, 1, -1, -1], 'no drums by itself');
  assert.ok(f.report.every((t) => !/QY700/.test(t)));
  const song = { ...S.newSong(), ...f, tracks: S.suggest(f.sources).map((i) => f.sources[i] ?? null) };
  assert.equal(S.measuresOf(song), 2);
  const [head, body] = S.songMessages(song);
  assert.ok(S.isSong(head) && S.isSong(body) && body.every((b, i) => b < 0x80 || i === 0 || i === body.length - 1));
  assert.equal(String.fromCharCode(...head.slice(6, 16)), 'LM  0086SQ'); assert.equal(String.fromCharCode(...head.slice(17, 25)), 'My Song ');
  assert.equal(String.fromCharCode(...head.slice(16 + 0x21, 16 + 0x23)), 'FF');
  // program, note with gate 48, 288 steps on, note with gate 288
  assert.equal(String.fromCharCode(...body.slice(16, 16 + 2 * 21)), 'F000FC05D0303C5AA220D2203E5BA220F2F001FC05');
});
