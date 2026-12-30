// The Yamaha RX15 editor and the tape recordings of the RX11, RX15 and RX21. Against the units' own OSs: yamaha-rx15-emu.test.js and theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-rx15.js';
import * as F from '../js/devices/defs/yamaha-rx15-format.js';
import * as F11 from '../js/devices/defs/yamaha-rx11-format.js';
import { tapeSamples, tapeWav, readTape } from '../js/devices/defs/yamaha-rx-tape.js';
import { writeWav, floatToInt16 } from '../js/core/wav.js';
import { step } from './helpers/random.js';

const { R, E } = T, wav = (x, rate = 44100) => writeWav((Array.isArray(x) ? x : [x]).map(floatToInt16), rate);
const full = () => {
  const m = F.empty();
  for (let i = 0; i < 100; i += 3) m.patterns[i] = F.withHits({ beats: 1 + (i % 9), unit: i % 7, bars: 1 + (i % 4), data: null }, Array.from({ length: i % 23 }, (_, k) => ({ tick: (k * 7) % 48, inst: (k * 5 + i) % 13, acc: k % 3 === 0 })));
  m.songs[0] = { rows: [{ pattern: 3 }, { tempo: -20 }, { pattern: 99 }, { to: 1, times: 7 }, { tempo: 5 }] }; m.songs[9] = { rows: [{ pattern: 0 }] };
  return m;
};
function editor() {
  const said = [], g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 }; return { g, ctx, said, api: { g, ctx, get data() { return g.objectData.memory ?? F.build(F.empty()); }, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}

test('the memory comes apart and goes together the same; too much is told', () => {
  const m = full(), b = F.build(m), x = F.parse(b);
  assert.equal(b.length, F.TAPE.size); assert.deepEqual(F.build(x), b); assert.deepEqual(x.patterns, m.patterns); assert.deepEqual(x.songs, m.songs);
  const all = Array.from({ length: 13 }, (_, inst) => ({ tick: 12, inst, acc: inst % 2 === 0 })); assert.deepEqual(F.hitsOf(F.withHits(F.emptyPattern(), all)), all);
  m.songs[1] = { rows: Array(800).fill({ pattern: 1 }) }; assert.throws(() => F.build(m), /do not fit/);
  assert.equal(new Set(F.PADS).size, 13); assert.equal(F.NOTES.length, 13);
});

test('a recording is read at other speeds and rates, upside down, on either channel, quiet, with noise and through a filter', () => {
  const b = F.build(full()), marks = F.TAPE.marks, plain = tapeSamples(b, marks), read = (x, rate) => assert.deepEqual(readTape(wav(x, rate), b.length, 'RX15'), b);
  read(plain); for (const rate of [22050, 48000]) read(tapeSamples(b, marks, rate), rate);
  for (const k of [0.92, 1.08]) read(plain, Math.round(44100 * k));
  read(plain.map((v) => -v)); read([new Float32Array(plain.length), plain.map((v) => v * 0.04)]);
  let seed = 1; const noise = () => { seed = step(seed); return seed / 0x40000000 - 1; };
  read(plain.map((v) => 0.5 * v + 0.05 * noise() + 0.1));
  let low = 0, dc = 0; read(plain.map((v) => { low += (v - low) * 0.45; dc += (low - dc) * 0.01; return low - dc; }));
  const wob = new Float32Array(plain.length); for (let i = 0; i < wob.length; i++) { const p = i + 60 * Math.sin(i / 9000), a = Math.floor(p); wob[i] = a >= 0 && a + 1 < plain.length ? plain[a] * (1 - (p - a)) + plain[a + 1] * (p - a) : 0; } read(wob);
});

test('what is wrong with a file is said', () => {
  const b = F.build(full()), x = tapeSamples(b, F.TAPE.marks);
  assert.throws(() => readTape(wav(new Float32Array(44100)), b.length, 'RX15'), /No RX15 recording/);
  assert.throws(() => readTape(wav(x.slice(0, 44100 * 12)), b.length, 'RX15'), /ends too early/);
  const bad = Float32Array.from(x); bad.fill(0.5, 44100 * 12, 44100 * 12 + 60); assert.throws(() => readTape(wav(bad), b.length, 'RX15'), /damaged/);
  const other = F11.build(F11.empty()); assert.deepEqual(readTape(tapeWav(other, F11.TAPE.marks), F11.TAPE.size, 'RX11'), other);
});

test('pages: a recording opens, edits wait, Save puts them into a new one', async () => {
  const e = editor(), { api, g } = e, G = def.groove, saved = []; let file = tapeWav(F.build(full()), F.TAPE.marks);
  R.files.pick = async () => (file ? new Uint8Array(file) : null); R.files.save = async (w, name) => saved.push([w, name]);
  // without a recording: an empty memory to draw in
  const p = G.patterns.open(api, 'U', 5); p.events = [{ part: 'D', tick: 0, note: 45, vel: 110, gate: 6 }]; G.patterns.keep(api, 'U', 5, p);
  assert.match(G.batch.empty(api), /No recording/); assert.deepEqual(G.batch.pending(api).map((x) => x.label), ['Pattern 05']);
  await G.batch.refresh(api); assert.equal(G.batch.empty(api), null); assert.equal(G.batch.pending(api).length, 1, 'the edit stays on top');
  assert.deepEqual(G.songs.open(api, 0).steps.map((x) => x.pattern), [3, 201, 99, 200, 201]);
  const s = G.songs.open(api, 2); s.steps = [{ pattern: 5, a: 1 }]; G.songs.keep(api, 2, s);
  assert.deepEqual(await G.batch.send(api), []); assert.equal(saved[0][1], 'RX15-tape.wav');
  const m = F.parse(readTape(saved[0][0], F.TAPE.size)), was = full(); assert.deepEqual(F.hitsOf(m.patterns[5]), [{ tick: 0, inst: 8, acc: true }]); assert.deepEqual(m.songs[2].rows, [{ pattern: 5 }]);
  assert.deepEqual(m.patterns[99], was.patterns[99]); assert.equal(G.batch.pending(api).length, 0);
  file = null; await assert.rejects(E.read(api), (err) => err.cancelled);
  const save = R.memory.actions.find((a) => a.label === 'Save a tape recording'); await save.run(api); assert.deepEqual(F.parse(readTape(saved[1][0], F.TAPE.size)).songs[2].rows, [{ pattern: 5 }]);
  // a memory from the library goes under the changes, on every page
  const q = G.patterns.open(api, 'U', 6); q.events = [{ part: 'D', tick: 0, note: 52, vel: 40, gate: 6 }]; G.patterns.keep(api, 'U', 6, q);
  g.setObjectData('memory', F.build(F.empty())); assert.deepEqual(G.batch.pending(api).map((x) => x.label), ['Pattern 06']); assert.equal(G.songs.open(api, 0).steps.length, 0);
  await G.batch.send(api); const last = F.parse(readTape(saved[2][0], F.TAPE.size)); assert.deepEqual(F.hitsOf(last.patterns[6]), [{ tick: 0, inst: 6, acc: false }]); assert.equal(F.isEmpty?.(last.patterns[99]) ?? last.patterns[99].data, F.isEmpty ? true : null);
  assert.ok(R.memory.actions.every((a) => a.sends === false)); assert.equal(R.memory.toSyx, undefined);
  const c = R.memory.toCommon(g.objectData.memory); assert.deepEqual(R.memory.fromCommon(c, F.build(F.empty())).data, g.objectData.memory);
});
