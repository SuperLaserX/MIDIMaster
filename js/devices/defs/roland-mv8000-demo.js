// A small patch with samples of our own, for the demo and the tests (roland-mv8000-file.js).
import { init, setName, setPartialName, setPartial, setKeyPartial, setLayer, useSample, setBankName, setCommon } from './roland-mv8000-patch.js';
import { makeSample, RATE } from './roland-mv8000-file.js';

const sound = (seconds, f) => { const n = Math.round(seconds * RATE); return Int16Array.from({ length: n }, (_, i) => Math.round(30000 * f(i / RATE, 1 - i / n))); };
export function demoFile() {
  const d = init(), TAU = 2 * Math.PI; let r = 1; const noise = () => { r = (r * 16807) % 2147483647; return r / 1073741823 - 1; };
  const cycle = Int16Array.from({ length: 4 * 441 }, (_, i) => Math.round(18000 * (((i % 441) / 441) * 2 - 1)));
  const samples = [
    makeSample(1, 'Demo Kick', { pcm: [sound(0.3, (t, e) => e * e * Math.sin(TAU * (45 * t + 6 * (1 - Math.exp(-30 * t)))))], loop: null }),
    makeSample(2, 'Demo Snare', { pcm: [sound(0.2, (t, e) => e ** 3 * (0.6 * noise() + 0.3 * Math.sin(TAU * 190 * t)))], loop: null }),
    makeSample(3, 'Demo Hat', { pcm: [sound(0.08, (t, e) => 0.5 * e ** 4 * noise())], loop: null }),
    makeSample(4, 'Demo Saw', { pcm: [cycle, cycle.map((v, i) => cycle[(i + 100) % cycle.length])], loop: { start: 0, end: 4 * 441 } }),
  ];
  setName(d, 'Demo'); setCommon(d, 'cat', 38); setBankName(d, 0, 'Demo');
  samples.forEach((s, n) => { setPartialName(d, n, s.name); useSample(d, n, 0, s.number, s); if (n < 3) { setKeyPartial(d, 36 + 2 * n, n); setPartial(d, n, 'oneShot', 1); } });
  for (let k = 48; k < 85; k++) setKeyPartial(d, k, 3); setLayer(d, 3, 0, 'kf', 8); setLayer(d, 3, 0, 'mode', 0);
  for (const [k, v] of Object.entries({ fType: 1, cutoff: 70, reso: 30, fDepth: 30, fT3: 60, fL3: 40, aT1: 4, aT4: 30, rev: 60 })) setPartial(d, 3, k, v);
  return { patch: d, samples };
}
