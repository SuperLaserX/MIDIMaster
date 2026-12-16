// Wavetable generators (queue row 72): every generator gives clean, band-limited frames of the asked size; the classic
// shapes; the formula's guard; parameters clamped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/core/wavetable/generate.js';
import { harmonics } from '../js/core/wavetable/fft.js';
import { peakOf } from '../js/core/wavetable/table.js';

const maxDiff = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

test('every generator: the frames and length asked, finite, band-limited, not silent', () => {
  for (const g of G.GENERATORS) {
    for (const L of [128, 2048]) {
      const fr = G.generate(g.id, {}, { frames: 5, frameLength: L });
      assert.equal(fr.length, 5, g.id);
      assert.ok(fr.every((f) => f.length === L), `${g.id}: ${L} samples`);
      assert.ok(fr.every((f) => f.every(Number.isFinite)), `${g.id}: finite`);
      const p = peakOf(fr);
      assert.ok(p > 0.05 && p < 2, `${g.id} at ${L}: peak ${p}`);
      const top = harmonics(fr[fr.length - 1], L / 2 + 1).mag[L / 2];
      assert.ok(top < 1e-6, `${g.id} at ${L}: nothing at Nyquist`);
    }
    assert.ok(g.label && g.group && g.help && Array.isArray(g.params), `${g.id}: described`);
  }
});

test('classic shapes: band-limited series of the right harmonics; the morph starts and ends on its shapes', () => {
  const L = 256;
  const sq = harmonics(G.shape('square', L), 8).mag, tri = harmonics(G.shape('triangle', L), 8).mag, saw = harmonics(G.shape('saw', L), 8).mag;
  assert.ok(sq[2] < 1e-6 && Math.abs(sq[3] - 4 / (3 * Math.PI)) < 1e-6);
  assert.ok(tri[2] < 1e-6 && Math.abs(tri[3] - 8 / (9 * Math.PI ** 2)) < 1e-6);
  assert.ok(Math.abs(saw[2] - 1 / Math.PI) < 1e-6);
  const sine = G.shape('sine', L);
  assert.ok(Math.abs(sine[64] - 1) < 1e-6, 'sine phase');
  const fr = G.generate('shapes', { path: 'sine,saw' }, { frames: 4, frameLength: L });
  const g = 1 / peakOf([G.shape('saw', L)]); // the table is kept within full scale: one gain for all
  assert.ok(maxDiff(fr[0], sine.map((v) => v * g)) < 1e-6 && maxDiff(fr[3], G.shape('saw', L).map((v) => v * g)) < 1e-6);
  assert.ok(Math.abs(peakOf(fr) - 1) < 1e-6);
  const pw = harmonics(G.pulse(L, 0.25), 6).mag;
  assert.ok(pw[4] < 1e-6 && pw[1] > 0.4, 'a 25% pulse has no 4th harmonic');
});

test('sweeps change across the table; harmonics count follows its range', () => {
  const h = G.generate('harmonics', { from: 1, to: 8 }, { frames: 8, frameLength: 256 });
  assert.ok(harmonics(h[0], 4).mag[2] < 1e-6, 'the first frame: the fundamental only');
  assert.ok(harmonics(h[7], 10).mag[8] > 0.05 && harmonics(h[7], 10).mag[9] < 1e-6);
  const fm = G.generate('fm', { to: 5 }, { frames: 3, frameLength: 256 });
  assert.ok(maxDiff(fm[0], G.shape('sine', 256)) < 1e-3, 'index 0: a sine');
  assert.ok(maxDiff(fm[2], fm[0]) > 0.3);
  const a = G.generate('random', { seed: 5 }, { frames: 4, frameLength: 128 }), b = G.generate('random', { seed: 5 }, { frames: 4, frameLength: 128 });
  assert.deepEqual([...a[3]], [...b[3]], 'seeded');
});

test('formula: examples run; anything but maths is refused; parameters are clamped', () => {
  for (const [f] of G.FORMULA_EXAMPLES) assert.doesNotThrow(() => G.compileFormula(f), f);
  const f = G.compileFormula('sin(2*pi*x) * (1 - t) + 1e-3');
  assert.ok(Math.abs(f(0.25, 0, 0, 1, () => 0) - 1.001) < 1e-12);
  assert.equal(G.compileFormula('x^2')(0.5, 0, 0, 1), 0.25, '^ is a power');
  for (const bad of ['', 'alert(1)', 'x.constructor', 'this', 'process.exit()', "'a'", 'x[0]', 'globalThis', 'sin(', 'Function("")', '`x`']) {
    assert.throws(() => G.compileFormula(bad), undefined, bad);
  }
  const g = G.generate('pwm', { from: 500, to: -9 }, { frames: 2, frameLength: 64 });
  assert.equal(g.length, 2, 'out-of-range widths clamped to 1..99');
  assert.deepEqual(G.defaults('pwm'), { from: 50, to: 3 });
  assert.throws(() => G.generate('nope'), /No generator/);
});
