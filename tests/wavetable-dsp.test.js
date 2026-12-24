// The shared wavetable tools' DSP (queue row 72): FFT and harmonics, band-limited resampling, table shaping, and the
// processing tools (normalize, band-limit, morphs, keys, randomize, WaveEdit-style effects).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fft, bins, fromBins, harmonics, fromHarmonics, isPow2, nextPow2 } from '../js/core/wavetable/fft.js';
import * as T from '../js/core/wavetable/table.js';
import * as D from '../js/core/wavetable/dsp.js';

const TAU = 2 * Math.PI;
const sine = (L, k = 1, ph = 0, amp = 1) => Float32Array.from({ length: L }, (_, i) => amp * Math.sin((TAU * k * i) / L + ph));
const saw = (L) => Float32Array.from({ length: L }, (_, i) => 1 - (2 * i) / L);
const maxDiff = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

test('fft: forward and back, power-of-two checks', () => {
  assert.ok(isPow2(2048) && !isPow2(2047) && !isPow2(0));
  assert.equal(nextPow2(1000), 1024);
  const x = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.3) + 0.2 * Math.cos(i * 1.7));
  const re = Float64Array.from(x), im = new Float64Array(64);
  fft(re, im); fft(re, im, true);
  assert.ok(maxDiff(re, x) < 1e-9, 'inverse gives the signal back');
});

test('bins and harmonics: amplitude-normalised, also for lengths that are not a power of two', () => {
  for (const L of [256, 300]) {
    const x = Float32Array.from(sine(L, 3, 0, 0.5), (v) => v + 0.25);
    const b = bins(x, 8);
    assert.ok(Math.abs(b.re[0] - 0.25) < 1e-6, `DC (${L})`);
    assert.ok(Math.abs(Math.hypot(b.re[3], b.im[3]) - 0.5) < 1e-6, `harmonic 3 at its amplitude (${L})`);
    assert.ok(maxDiff(fromBins(bins(x, Math.floor(L / 2) + 1), L), x) < 1e-5, `round trip (${L})`);
  }
  const h = harmonics(sine(128, 1), 4);
  assert.ok(Math.abs(h.mag[1] - 1) < 1e-6);
  assert.ok(maxDiff(fromHarmonics(h.mag, h.phase, 128), sine(128, 1)) < 1e-6, 'magnitudes and phases rebuild the wave');
  assert.ok(maxDiff(fromHarmonics([0, 1], null, 64), sine(64, 1)) < 1e-6, 'phase null: sine phase');
});

test('resampleCycle: band-limited, exact for a cycle, no harmonics past the new Nyquist', () => {
  const s = sine(2048, 5, 0.3);
  assert.ok(maxDiff(T.resampleCycle(s, 256), sine(256, 5, 0.3)) < 1e-5, 'a sine keeps its shape at another length');
  const down = T.resampleCycle(saw(2048), 64);
  const h = harmonics(down, 33);
  assert.ok(h.mag[31] > 0.01 && h.mag[32] < 1e-9, 'harmonics up to 31 of 64 samples kept, the Nyquist bin dropped');
  const up = T.resampleCycle(down, 2048);
  assert.ok(harmonics(up, 1025).mag.slice(33).every((m) => m < 1e-6), 'going up adds nothing');
  assert.deepEqual([...T.resampleCycle(s, 2048)], [...s], 'the same length: a copy');
  // a raw 128-sample wave uses its Nyquist harmonic too: longer, it still passes through every sample
  const raw = Float32Array.from({ length: 128 }, (_, i) => ((i * 53) % 128) / 64 - 1);
  const long = T.resampleCycle(raw, 1024);
  assert.ok(maxDiff(raw, Float32Array.from({ length: 128 }, (_, i) => long[8 * i])) < 1e-6, 'lengthened through its own samples');
});

test('tables: create, check, resize frames (pick / blend) and length, quantize and words', () => {
  const t = T.createTable({ name: 'x', frameLength: 64, frames: 5, fill: (k) => new Float32Array(64).fill(k / 4) });
  assert.equal(T.checkTable(t), t);
  assert.throws(() => T.checkTable({ frameLength: 64, frames: [new Float32Array(64), new Float32Array(32)] }));
  assert.throws(() => T.checkTable({ frameLength: 32, frames: [new Float32Array(64)] }), /frame length/);
  const picked = T.resizeFrames(t, 3, 'pick');
  assert.deepEqual(picked.frames.map((f) => f[0]), [0, 0.5, 1]);
  const blended = T.resizeFrames(t, 9, 'blend');
  assert.ok(Math.abs(blended.frames[1][0] - 0.125) < 1e-7, 'read between frames');
  assert.equal(T.resizeLength(T.sineTable(2048), 512).frameLength, 512);
  assert.ok(Math.abs(T.frameAt(t, 1.5)[0] - 0.375) < 1e-7);
  assert.equal(T.frameAt(t, 1.6, false)[0], 0.5, 'no blend: the nearest');
  assert.deepEqual([...T.toWords(Float32Array.of(-1, 0, 0.5, 1, 2), 12)], [-2048, 0, 1024, 2047, 2047]);
  assert.deepEqual([...T.quantizeFrame(Float32Array.of(0.30001), 8)], [Math.round(0.30001 * 128) / 128]);
  assert.deepEqual([...T.fromWords([-32768, 16384], 16)], [-1, 0.5]);
  assert.equal(T.peakOf([Float32Array.of(0.2, -0.9), Float32Array.of(0.5)]), Float32Array.of(0.9)[0]);
});

test('normalize, gain, offset, invert, reverse, rotate, cycle, align', () => {
  const a = sine(64, 1, 0, 0.25), b = sine(64, 2, 0, 0.5);
  const [na, nb] = D.normalize([a, b]);
  assert.ok(Math.abs(T.peakOf([nb]) - 1) < 1e-6 && Math.abs(T.peakOf([na]) - 0.5) < 1e-6, 'one gain for the table keeps the balance');
  const each = D.normalize([a, b], { per: 'frame', level: 0.5 });
  assert.ok(each.every((f) => Math.abs(T.peakOf([f]) - 0.5) < 1e-6));
  assert.ok(Math.abs(T.peakOf([D.gain(a, 6.0206)]) - 0.5) < 1e-4);
  const off = D.removeDC(Float32Array.from(a, (v) => v + 0.3));
  assert.ok(Math.abs(off.reduce((s, v) => s + v, 0)) < 1e-4);
  assert.equal(D.invert(Float32Array.of(0.5))[0], -0.5);
  assert.deepEqual([...D.reverse(Float32Array.of(1, 2, 3))], [3, 2, 1]);
  assert.ok(maxDiff(D.rotate(sine(64), 16), sine(64, 1, Math.PI / 2)) < 1e-6, 'a quarter turn');
  const ramp = Float32Array.from({ length: 64 }, (_, i) => i / 64);
  const closed = D.closeCycle(ramp);
  assert.ok(Math.abs(closed[63] + (closed[63] - closed[62]) - closed[0]) < 1e-6, 'the cycle runs on into its start');
  assert.ok(maxDiff(D.alignPhase(sine(256, 1, 1.1)), sine(256)) < 1e-3, 'lined up to sine phase');
});

test('spectrum tools: band-limit, high-pass, smooth, odd / even, harmonic shift keeps the magnitudes', () => {
  const x = saw(256);
  const bl = harmonics(D.bandLimit(x, 10), 20);
  assert.ok(bl.mag[10] > 0.05 && bl.mag[11] < 1e-6);
  const soft = harmonics(D.bandLimit(x, 16, { soft: true }), 20);
  assert.ok(soft.mag[15] < bl.mag[10] && soft.mag[17] < 1e-6, 'a soft edge');
  assert.ok(harmonics(D.highPass(x, 4), 6).mag.slice(0, 4).every((m) => m < 1e-6));
  assert.ok(harmonics(D.smooth(x, 0.8), 40).mag[30] < harmonics(x, 40).mag[30] / 4);
  const odd = harmonics(D.keepHarmonics(x, 'odd'), 6).mag, even = harmonics(D.keepHarmonics(x, 'even'), 6).mag;
  assert.ok(odd[2] < 1e-6 && odd[3] > 0.1 && even[3] < 1e-6 && even[1] > 0.1 && even[2] > 0.1);
  const sh = harmonics(D.harmonicShift(x, 0.25), 20).mag, base = harmonics(x, 20).mag;
  assert.ok(sh.every((m, k) => Math.abs(m - base[k]) < 1e-6), 'the same sound');
});

test('morphs and keys: crossfade, spectral, spread with steps, reverse, ping-pong', () => {
  const a = sine(128, 1), b = sine(128, 1, Math.PI); // the same sine, opposite phase
  const mid = D.crossfade(a, b, 0.5);
  assert.ok(T.peakOf([mid]) < 1e-6, 'a crossfade of opposite phases cancels');
  const smid = D.spectralMorph(a, b, 0.5);
  assert.ok(T.peakOf([smid]) > 0.99, 'a spectral morph keeps the level');
  const m = D.morph(sine(64, 1), sine(64, 3), 5, 'linear');
  assert.equal(m.length, 5);
  assert.ok(maxDiff(m[0], sine(64, 1)) < 1e-6 && maxDiff(m[4], sine(64, 3)) < 1e-6);
  const keys = [{ at: 0, frame: new Float32Array(8).fill(0) }, { at: 1, frame: new Float32Array(8).fill(1) }, { at: 0.5, frame: new Float32Array(8).fill(-1) }];
  assert.deepEqual(D.spread(keys, 5, 'linear').map((f) => f[0]), [0, -0.5, -1, 0, 1]);
  assert.deepEqual(D.spread(keys, 5, 'step').map((f) => f[0]), [0, 0, -1, -1, 1]);
  assert.throws(() => D.spread([], 3));
  const fr = [0, 1, 2, 3].map((v) => new Float32Array(2).fill(v));
  assert.deepEqual(D.reverseOrder(fr).map((f) => f[0]), [3, 2, 1, 0]);
  assert.deepEqual(D.pingPong(fr).map((f) => f[0]), [0, 1, 2, 3, 2, 1]);
});

test('randomize: seeded, phases keep the sound, noise adds', () => {
  const fr = [saw(256), sine(256, 2)];
  const r1 = D.randomize(fr, { seed: 7, amount: 0.5 }), r2 = D.randomize(fr, { seed: 7, amount: 0.5 }), r3 = D.randomize(fr, { seed: 8, amount: 0.5 });
  assert.deepEqual([...r1[0]], [...r2[0]], 'the same seed, the same result');
  assert.ok(maxDiff(r1[0], r3[0]) > 1e-3);
  const ph = D.randomize(fr, { how: 'phases', amount: 1, seed: 3 })[0];
  assert.ok(maxDiff(ph, fr[0]) > 0.05);
  const hm = harmonics(ph, 40).mag, base = harmonics(fr[0], 40).mag;
  assert.ok(hm.every((m, k) => Math.abs(m - base[k]) < 1e-5), 'turned phases: the magnitudes stay');
  assert.ok(maxDiff(D.randomize(fr, { how: 'samples', amount: 0.3 })[1], fr[1]) > 0.01);
});

test('WaveEdit-style effects: twelve, in order, amount 0 leaves the frame, results clipped, drawn across frames', () => {
  assert.deepEqual(D.EFFECTS.map((e) => e.id), ['preGain', 'phaseShift', 'harmonicShift', 'comb', 'ringMod', 'chebyshev', 'sampleHold', 'quantize', 'slew', 'lowPass', 'highPass', 'postGain']);
  const x = Float32Array.from(sine(256, 1, 0.2, 0.8));
  for (const e of D.EFFECTS) {
    const z = D.applyEffect(x, e.id, 0);
    assert.ok(maxDiff(z, x) < 1e-5, `${e.id} at 0 leaves it`);
    const y = D.applyEffect(x, e.id, 0.7);
    assert.equal(y.length, 256);
    assert.ok(y.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), `${e.id}: finite, within full scale`);
  }
  assert.ok(maxDiff(D.applyEffect(x, 'chebyshev', 0.5), x) > 0.1, 'folding changes the shape');
  const fr = Array.from({ length: 5 }, () => Float32Array.from(x));
  const across = D.effectAcross(fr, 'postGain', { from: 0, to: 1, first: 1, last: 3 });
  assert.ok(maxDiff(across[0], x) < 1e-6 && maxDiff(across[4], x) < 1e-6, 'frames outside the range untouched');
  assert.ok(maxDiff(across[1], x) < 1e-6, 'the first gets the first amount');
  assert.ok(Math.abs(T.peakOf([across[3]]) - 0.8 * 10 ** (-24 / 20)) < 1e-3, 'the last gets the last amount');
});

test('octave copies: half the length, only the harmonics that fit', () => {
  const c = D.octaveCopy(saw(1024), 1);
  assert.equal(c.length, 512);
  const h = harmonics(c, 257).mag;
  assert.ok(h[200] > 0.001 && h[256] < 1e-9);
  assert.throws(() => D.octaveCopy(saw(4), 2));
});
