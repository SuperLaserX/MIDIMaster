// Korg volca sample (korg-volca-sample*.js): link, live knobs, pattern, messages, the sound that loads samples and patterns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-volca-sample.js';
import * as S from '../js/devices/defs/korg-volca-sample-data.js';
import * as W from '../js/devices/defs/korg-volca-sample-sound.js';
import { wavOfSample, toUnit, numberFor } from '../js/devices/defs/korg-volca-sample-page.js';
import { readSyro } from '../js/devices/defs/korg-syro.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseWav } from '../js/core/wav.js';
import { differs, dice, volcaWav } from './helpers/korg-volca-unit.js';

const { partsObject: parts, patternObject: pattern } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what), by = (o, key) => o.params.find((p) => p.key === key);
const some = (seed) => { const d = S.initPattern(), r = dice(seed); for (const p of pattern.params) { const lo = p.options ? 0 : p.min ?? 0, hi = p.options ? p.options.length - 1 : p.max; writeParam(d, p, lo + r(hi - lo + 1)); } return d; };

test('MIDI IN only: nothing is asked for', () => {
  const l = def.link({ output: 'volca' }); assert.ok(!l.can.includes('reply') && l.can.includes('sysex') && l.can.includes('cc')); for (const o of def.objects) assert.ok(!o.fetch && !o.slots, o.key); assert.equal(pattern.notLive, true);
});
test('every setting is written and read at its own place', () => {
  for (const o of [parts, pattern]) {
    const r = dice(5), keys = new Set(), start = o.init();
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(), lo = p.options ? 0 : p.min ?? 0, hi = p.options ? p.options.length - 1 : p.max;
      for (const v of [lo, hi, lo + r(hi - lo + 1)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
      writeParam(d, p, readParam(start, p)); same(start, d, p.key);
    }
  }
});
test('speed: the scale of the knob and whole semitones', () => {
  const d = S.initPattern(), v = by(pattern, 'p3speed'), st = by(pattern, 'p3steps'), o = S.at(3, S.O.knobs + 2), text = () => ({ ...v, ...v.dynamic(d) }).format(readParam(d, v));
  assert.equal(d[o], 192); assert.equal(text(), '0 st'); writeParam(d, v, 127); assert.equal(text(), '+46.5 st'); writeParam(d, st, 1); assert.equal(d[o], 127); assert.equal(text(), '+63 st'); writeParam(d, v, 60); assert.equal(d[o], 60); assert.equal(text(), '-4 st'); writeParam(d, st, 0); assert.equal(d[o], 188);
});
test('a knob goes as its control change on the channel of the part', () => {
  const d = parts.init(), p = by(parts, 'p9hicut'); writeParam(d, p, 5); assert.deepEqual(parts.sendParam(p, 5, d), [0xb9, 42, 5]); assert.equal(parts.sendAll.build(d).length, 120);
  const sim = def.simulate(); for (const p2 of parts.params) writeParam(d, p2, 1 + p2.offset); for (const m of parts.sendAll.build(d)) sim.handle(m); same(d, sim.state.parts);
});
test('a pattern there and back: message, file, Head Library, the knobs of Parts', () => {
  const d = some(3), [m] = pattern.sendAll.build(d), sim = def.simulate(); same(d, S.parse(m).data); assert.equal(S.parse(m).n, null); sim.handle(m); same(d, sim.state.pattern); same(d, pattern.fromSyx([m])); assert.ok(def.recognise(m));
  same(d, pattern.fromCommon(JSON.parse(JSON.stringify(pattern.toCommon(d)))).data); assert.ok(pattern.fromCommon({ kind: 'sequence' }).report.dropped.length);
  const live = S.partsOf(S.initPattern()); same(S.initParts(), live); same(S.initPattern(), S.putParts(S.initPattern(), live));
});
test('only a whole pattern as the one being played goes out', () => {
  const [m] = pattern.sendAll.build(S.initPattern()), stored = Uint8Array.from([...m.slice(0, 6), 0x4c, 4, ...m.slice(7)]);
  assert.equal(def.skipOnSend(m), null); assert.equal(def.skipOnSend([0xb0, 7, 1]), null); same(m, def.rewriteOnSend(stored)[0]);
  for (const b of [stored, m.slice(0, -5), [0xf0, 0x42, 0x30, 0, 1, 0x2d, 0x10, 0xf7], [0xf0, 0x42, 0x30, 0, 1, 0x2d, 0x0e, 0xf7], [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]) assert.equal(typeof def.skipOnSend(b), 'string');
});
test('the sound: samples and a pattern, block by block', () => {
  const r = dice(4), pcm = Int16Array.from({ length: 700 }, () => r(65536) - 32768), d = some(8), wav = W.soundWav([{ sample: 7, pcm, rate: 31250 }, { sample: 99, clear: true }, { pattern: 9, data: d }]), l = readSyro(wav), h = l.filter((x) => x.header).map((x) => x.header), v = (x) => new DataView(x.buffer);
  assert.equal(h.length, 3); assert.ok(h.every((x) => String.fromCharCode(...x.slice(0, 16)) === 'KORG SYSTEM FILE' && v(x).getUint32(16, true) === 0xff0033b8));
  assert.deepEqual(h.map((x) => [x[20], x[21], v(x).getUint32(24, true), v(x).getUint16(30, true)]), [[0x11, 7, 1400, 0x4000], [0x11, 99, 0, 0x4000], [0x20, 9, S.PATTERN, 0]]);
  const data = l.filter((x) => x.data).map((x) => x.data); assert.equal(data.length, 6 + 11); const all = Uint8Array.from(data.slice(0, 6).flatMap((x) => [...x])), a = new DataView(all.buffer); pcm.forEach((s, i) => assert.equal(a.getInt16(2 * i, true), s));
  same(d, data.slice(6).flatMap((x) => [...x]).slice(0, S.PATTERN)); assert.ok(Math.abs(W.secondsOf(W.soundSteps([{ sample: 1, clear: true }])) - (wav.length > 0 ? (10000 + 3000 + 49) * 8 / 44100 : 0)) < 0.01);
  assert.throws(() => W.soundSteps([{ sample: 100, pcm, rate: 31250 }]), /0 to 99/); assert.equal(W.blocksOf(0), 0); assert.equal(W.blocksOf(2038), 1); assert.equal(W.blocksOf(2039), 2);
});
test('WAV files: a sample saved and imported again is the same, higher rates come down', async () => {
  const r = dice(6), s = { n: 3, rate: 22050, pcm: Int16Array.from({ length: 900 }, () => r(65536) - 32768) }, w = parseWav(wavOfSample(s).buffer), back = await toUnit({ channels: w.channels, rate: w.sampleRate }, 'mix'); assert.equal(back.rate, 22050); same(s.pcm, back.pcm);
  const down = await toUnit({ channels: [new Float32Array(44100).map((_, i) => Math.sin(i / 20) / 2)], rate: 44100 }, 'mix'); assert.equal(down.rate, 31250); assert.ok(Math.abs(down.pcm.length - 31250) < 3);
  assert.equal(numberFor('42 kick.wav', new Set()), 42); assert.equal(numberFor('42 kick.wav', new Set([42, 0])), 1); assert.equal(numberFor('808.wav', new Set([0])), 1); assert.equal(numberFor('x', new Set(S.upTo(100))), -1);
});
test('the factory patterns from the update sound', { skip: volcaWav('sample') ? false : 'no update here' }, async () => {
  const t = await S.firmware.open(volcaWav('sample')); assert.equal(t?.length, 20 * S.PATTERN);
  for (const n of S.upTo(20)) { const p = t.slice(n * S.PATTERN, (n + 1) * S.PATTERN), e = Uint8Array.from(p); for (const x of pattern.params) writeParam(e, x, readParam(e, x)); same(p, e, `pattern ${n + 1} rewritten by the editor`); }
});
