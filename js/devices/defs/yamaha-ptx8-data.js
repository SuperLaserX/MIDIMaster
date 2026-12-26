// Yamaha PTX8: what its memory of 4,416 bytes means, from its OS 1.10 (7 Aug 1987). No DOM. docs/devices/yamaha-ptx8.md has the map.
//
//   0      10 chains of 32 steps: a memory number each; the high bit marks the last step
//   140h   32 memories of 96 bytes: twelve settings of eight pads each (the pitch has two bytes)
//   D40h   64 voices of 16 bytes
import { lmBulk } from './yamaha-lm.js';

export const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const BULK = lmBulk({ id: 'LM  8517  ', size: 4416 });
export const CHAINS = 10, STEPS = 32, MEMORIES = 32, VOICES = 64, MEMORY_AT = 0x140, VOICE_AT = 0xd40;
export const WAVES = ['BD 1', 'BD 2', 'BD 3', 'BD 4', 'SD 1', 'SD 2', 'SD 3', 'SD 4', 'Rim 1', 'Rim 2', 'Tom 1', 'Tom 2', 'Tom 3', 'Tom 4', 'E.BD 1', 'E.BD 2', 'E.BD 3', 'E.BD 4', 'E.SD 1', 'E.SD 2', 'E.SD 3', 'E.SD 4', 'E.Tom1', 'E.Tom2', 'E.Tom3', 'E.Tom4'];
/** The wave each voice has from the factory (the voices themselves stay in the unit). */
export const FACTORY = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ...[10, 11, 12, 13].flatMap((w) => [w, w, w, w]), ...[14, 15, 16, 17, 18, 19].flatMap((w) => [w, w]), 20, 21, ...[22, 23, 24, 25].flatMap((w) => [w, w, w, w]), 0, 1, 4, 5, 10, 11, 12, 13];
/** Gate time 1-92 in milliseconds. */
export const gateMs = (v) => (v < 38 ? 100 + 25 * (v - 1) : 1000 + 100 * (v - 37));
export const signed = (b) => (b << 24) >> 24;

/** Where a wave is, as the unit writes it into a voice: the low bits of byte 2 and bytes 13 and 14. */
const page = (w) => (w < 11 ? 2 : w < 14 ? 3 : w < 23 ? 0 : 1);
export const isCard = (d) => !WAVES[d[15]] || d[13] !== 0 || (d[14] !== 0x15 && d[14] !== 0x14);
export const waveOf = (d) => (isCard(d) ? 100 + d[15] : d[15]);
export function setWave(d, w) {
  if (!WAVES[w]) return; // a cartridge wave can be kept, not chosen: its place is on the cartridge
  d[2] = (d[2] & 0xfc) | page(w); d[13] = 0; d[14] = w < 14 ? 0x15 : 0x14; d[15] = w;
}
export const waveName = (d) => (isCard(d) ? `Cartridge ${d[15] + 1}` : WAVES[d[15]]);
/** The voice's pitch in steps of 10 cents: -360 to +240. */
export const PITCH_LOW = -360, PITCH_HIGH = 240;
export const voicePitch = (d) => 120 * d[0] + d[1] - 360;
export const padPitch = (d, pad) => { const a = 0x10 + 2 * pad, v = 120 * (d[a] & 0x7f) + d[a + 1]; return d[a] & 0x80 ? -v || 0 : v; };
export function setPadPitch(d, pad, v) { const a = 0x10 + 2 * pad, x = Math.abs(v); d[a] = Math.floor(x / 120) | (v < 0 ? 0x80 : 0); d[a + 1] = x % 120; }

/** Plain voices and memories of our own: the presets stay in the unit. */
export function plainVoice(n = 0) {
  const d = Uint8Array.from([3, 0, 0x40, 99, 50, 60, 60, 59, 92, 0, 0, 0x30, 27, 0, 0, 0]);
  setWave(d, FACTORY[n] ?? 0);
  return d;
}
const PADS = [0, 4, 10, 14, 18, 22, 8, 26], NOTES = [36, 38, 48, 47, 45, 41, 37, 35];
export function plainMemory() {
  const d = new Uint8Array(96);
  for (let p = 0; p < 8; p++) { d[p] = PADS[p]; d[0x48 + p] = NOTES[p]; d[0x58 + p] = 99; }
  return d;
}
export function emptyImage() {
  const b = new Uint8Array(BULK.size);
  for (let c = 0; c < CHAINS; c++) b[STEPS * c] = 0x80;
  for (let m = 0; m < MEMORIES; m++) b.set(plainMemory(), MEMORY_AT + 96 * m);
  for (let v = 0; v < VOICES; v++) b.set(plainVoice(v), VOICE_AT + 16 * v);
  return b;
}
/** The last step of a chain, 1-32. */
export const lastStep = (d, chain) => { const i = d.subarray(STEPS * chain, STEPS * (chain + 1)).findIndex((b) => b & 0x80); return i < 0 ? STEPS : i + 1; };
export function setLastStep(d, chain, n) { for (let i = 0; i < STEPS; i++) d[STEPS * chain + i] = (d[STEPS * chain + i] & 0x7f) | (i === n - 1 ? 0x80 : 0); }
