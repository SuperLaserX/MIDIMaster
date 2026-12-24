// Nord Electro 5: the value texts of OS 2.04, read off its display in the emulator. The scales it shares with the Stage 2
// are taken from there.
export { SCALE, ATTACK, AMPEQ, MIDFREQ } from './clavia-nordstage2-texts.js';
import { DECAY } from './clavia-nordstage-texts.js';
const range = (n) => Array.from({ length: n }, (_, i) => i);
/** Decay below the middle, sustain in it, release above it. */
export const RELEASE = range(128).map((v) => (v === 64 ? 'Sustain' : DECAY[(v % 65) * 2]));
export const TEMPO = [...range(111).map((v) => `${80 + (v % 40) * 2}bpm${['', '(x2)', '(x4)'][Math.floor(v / 40)]}`), ...[99, 91, 81, 72, 65, 60, 55, 51, 47, 42, 37, 33, 30, 28, 26, 24, 20].map((t) => `${t}ms`)];
/** One part goes down from its half while the other stays: lower / upper. A half is rounded to the even tenth. */
const tenth = (x) => { const t = x * 10, f = Math.floor(t); return ((t - f === 0.5 ? f + (f & 1) : Math.round(t)) / 10).toFixed(1); };
export const MIX = range(128).map((v) => (v <= 64 ? `50.0/${tenth((v * 50) / 64)}` : `${tenth(((127 - v) * 50) / 63)}/50.0`));
/** Effect 2's rate by type: the two choruses are slower. */
export const RATE2 = range(6).map((type) => range(128).map((v) => `${((v * (type === 3 || type === 4 ? 2.7 : 10.5)) / 127).toFixed(1)}Hz`));
