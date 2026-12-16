// Wavetable files (queue row 72): the frame length a WAV states (clm, srge, a smpl loop) or a guess, cutting,
// stretching, resynthesis from a long sample, AIFF and raw, and writing a table back as a WAV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/core/wavetable/files.js';
import { harmonics } from '../js/core/wavetable/fft.js';
import { createTable } from '../js/core/wavetable/table.js';
import { shape } from '../js/core/wavetable/generate.js';

const TAU = 2 * Math.PI;
const maxDiff = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const ramps = (L, n) => createTable({ name: 'ramps', frameLength: L, frames: n, fill: (k) => Float32Array.from({ length: L }, (_, i) => ((i / L) * 2 - 1) * ((k + 1) / n)) });

/** A WAV with extra chunks after fmt (16-bit mono). */
function wavWith(samples, chunks = [], rate = 44100) {
  const parts = [];
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const chunk = (id, body) => [...id].map((c) => c.charCodeAt(0)).concat(u32(body.length), body, body.length & 1 ? [0] : []);
  parts.push(...chunk('fmt ', [1, 0, 1, 0, ...u32(rate), ...u32(rate * 2), 2, 0, 16, 0]));
  for (const [id, body] of chunks) parts.push(...chunk(id, body));
  const data = [];
  for (const v of samples) { const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767))); data.push(s & 255, (s >> 8) & 255); }
  parts.push(...chunk('data', data));
  return Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat(u32(parts.length + 4), [...'WAVE'].map((c) => c.charCodeAt(0)), parts)).buffer;
}
const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];

test('frame length: a clm chunk wins, then srge, then a loop; a guess otherwise, never assumed', () => {
  const s = new Float32Array(4096);
  const clm = [...'<!>512 10000000 wavetable (x)'].map((c) => c.charCodeAt(0));
  let snd = F.readSound(wavWith(s, [['clm ', clm]]));
  assert.deepEqual(F.frameLengthOf(snd), { length: 512, from: 'clm', guessed: false, frames: 8, left: 0 });
  snd = F.readSound(wavWith(s, [['srge', [...u32(1), ...u32(256)]]]));
  assert.equal(F.frameLengthOf(snd).length, 256);
  assert.equal(F.frameLengthOf(snd).from, 'srge');
  const smpl = new Array(60).fill(0);
  smpl.splice(28, 4, ...u32(1)); smpl.splice(44, 4, ...u32(0)); smpl.splice(48, 4, ...u32(1023));
  snd = F.readSound(wavWith(s, [['smpl', smpl]]));
  assert.deepEqual([F.frameLengthOf(snd).length, F.frameLengthOf(snd).from], [1024, 'loop']);
  snd = F.readSound(wavWith(new Float32Array(256 * 3)));
  assert.deepEqual([F.frameLengthOf(snd).length, F.frameLengthOf(snd).from, F.frameLengthOf(snd).guessed], [256, 'guess', true]);
  snd = F.readSound(wavWith(new Float32Array(1024 * 5)));
  assert.equal(F.frameLengthOf(snd).length, 1024, 'the longest that divides');
  snd = F.readSound(wavWith(new Float32Array(600)));
  assert.deepEqual([F.frameLengthOf(snd).length, F.frameLengthOf(snd).from], [600, 'cycle'], 'nothing divides a short sound: one cycle');
  const bad = F.readSound(wavWith(s, [['clm ', [...'<!>1000'].map((c) => c.charCodeAt(0))]]));
  assert.equal(F.frameLengthOf(bad).from, 'guess', 'a stated length that is not a power of two is not used');
});

test('a table written as WAV reads back: frames, length (clm), 16-bit and float; one frame gets a loop', () => {
  const t = ramps(256, 6);
  const wav32 = F.tableToWav(t, { bits: 32 });
  const snd = F.readSound(wav32);
  assert.equal(snd.format, 'wav');
  assert.equal(F.wavChunks(wav32).clmText.startsWith('<!>256 '), true);
  const { frames, info } = F.readFrames(snd, { how: 'frames', length: 256 });
  assert.equal(info.from, 'clm');
  assert.equal(frames.length, 6);
  frames.forEach((f, k) => assert.ok(maxDiff(f, t.frames[k]) < 1e-7, `frame ${k} exact in float`));
  const back16 = F.readFrames(F.readSound(F.tableToWav(t, { bits: 16 })), { length: 256 }).frames;
  assert.ok(maxDiff(back16[5], t.frames[5]) < 1 / 16000);
  const one = F.tableToWav({ ...t, frames: [t.frames[0]] });
  assert.deepEqual(F.wavChunks(one).loop, { start: 0, end: 255 });
  const wavs = F.framesToWavs(t);
  assert.equal(wavs.length, 6);
  assert.equal(wavs[0].name, '01-ramps.wav');
});

test('reading frames: cut at another length (band-limited), as one cycle, stretched, picked evenly when too many', () => {
  const t = ramps(2048, 4);
  const snd = F.readSound(F.tableToWav(t));
  const r = F.readFrames(snd, { how: 'frames', length: 512 });
  assert.equal(r.frames.length, 4);
  assert.equal(r.frames[0].length, 512);
  assert.ok(harmonics(r.frames[0], 257).mag[256] < 1e-9, 'band-limited to the new length');
  assert.equal(F.readFrames(snd, { how: 'frames', cut: 1024, length: 1024 }).frames.length, 8, 'cut by a chosen length');
  assert.equal(F.readFrames(snd, { how: 'cycle', length: 256 }).frames.length, 1);
  const st = F.readFrames(snd, { how: 'stretch', frames: 3, length: 128 });
  assert.deepEqual([st.frames.length, st.frames[2].length], [3, 128]);
  const many = Float32Array.from({ length: 64 * 10 }, (_, i) => Math.floor(i / 64));
  const picked = F.cutFrames(many, 64, { max: 4 });
  assert.deepEqual(picked.map((f) => f[0]), [0, 3, 6, 9], 'evenly through the sound');
  assert.deepEqual(F.cutFrames(many, 64, { max: 3, how: 'first' }).map((f) => f[0]), [0, 1, 2]);
  assert.throws(() => F.cutFrames(new Float32Array(10), 64), /shorter/);
});

test('resynthesis: a long sample\'s cycles taken at its pitch, lined up', () => {
  const rate = 48000, hz = 220, n = rate;
  const sweepHarm = (u) => 1 + Math.floor(u * 6); // more harmonics as it goes
  const x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    ph += hz / rate;
    const u = i / n;
    let v = 0;
    for (let k = 1; k <= sweepHarm(u); k++) v += Math.sin(TAU * k * ph) / k;
    x[i] = v * 0.5;
  }
  const r = F.resynthesize(x, rate, { frames: 6, length: 256 });
  assert.ok(Math.abs(r.hz - hz) < 1, `pitch found (${r.hz.toFixed(2)} Hz)`);
  assert.equal(r.frames.length, 6);
  const h0 = harmonics(r.frames[0], 10).mag, h5 = harmonics(r.frames[5], 10).mag;
  assert.ok(h0[1] > 0.4 && h0[3] < 0.05, 'the start: few harmonics');
  assert.ok(h5[5] > 0.05, 'the end: more harmonics');
  const p1 = harmonics(r.frames[2], 2).phase[1], p2 = harmonics(r.frames[4], 2).phase[1];
  assert.ok(Math.abs(Math.sin(p1 - p2)) < 0.05, 'fundamentals lined up');
  assert.throws(() => F.resynthesize(new Float32Array(100), rate), /too short/);
  const via = F.readFrames({ samples: x, rate, stated: {} }, { how: 'pitch', frames: 4, length: 128 });
  assert.equal(via.frames.length, 4);
  assert.ok(Math.abs(via.info.hz - hz) < 1);
});

test('AIFF and raw data', () => {
  // a minimal AIFF: 16-bit mono at 44100 (80-bit float 0x400E AC44...)
  const L = 128, cyc = shape('saw', L);
  const ssnd = [];
  for (const v of cyc) { const s = Math.round(v * 25000); ssnd.push((s >> 8) & 255, s & 255); }
  const be32 = (v) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const comm = [0, 1, ...be32(L), 0, 16, 0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0];
  const body = [...'AIFF'].map((c) => c.charCodeAt(0)).concat([...'COMM'].map((c) => c.charCodeAt(0)), be32(18), comm,
    [...'SSND'].map((c) => c.charCodeAt(0)), be32(8 + ssnd.length), be32(0), be32(0), ssnd);
  const aiff = Uint8Array.from([...'FORM'].map((c) => c.charCodeAt(0)).concat(be32(body.length), body)).buffer;
  const snd = F.readSound(aiff);
  assert.deepEqual([snd.format, snd.rate, snd.samples.length], ['aiff', 44100, L]);
  assert.ok(maxDiff(snd.samples, Float32Array.from(cyc, (v) => Math.round(v * 25000) / 32768)) < 1e-6);
  assert.deepEqual([...F.readRaw(Uint8Array.of(0, 128, 255).buffer, 'u8')], [-1, 0, 127 / 128]);
  assert.deepEqual([...F.readRaw(Uint8Array.of(0x80).buffer, 's8')], [-1]);
  assert.deepEqual([...F.readRaw(Uint8Array.of(0x00, 0x40).buffer, 's16le')], [0.5]);
  assert.deepEqual([...F.readRaw(Uint8Array.of(0x40, 0x00).buffer, 's16be')], [0.5]);
  assert.equal(F.readSound(Uint8Array.of(0, 0, 0, 0).buffer, { raw: 'f32le' }).format, 'raw');
  assert.deepEqual(['wave 10', 'wave 2', 'Wave 1'].sort(F.byName), ['Wave 1', 'wave 2', 'wave 10']);
});
