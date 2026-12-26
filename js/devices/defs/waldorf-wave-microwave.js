// A sound of the Microwave (1) made into a Wave sound as the Wave's own system 1.700 does it (3FF84, used there for whole
// banks received as F0 3E 00 50). tests/waldorf-wave-microwave.test.js holds what that code makes. docs/devices/waldorf-wave.md.
import { initSound, cleanSound } from './waldorf-wave-codec.js';

// Wave byte, how, Microwave byte (hex). = as it is, h half, q four times, d twice, s 50 / 64, m modulation source,
// g half the way from the middle, w wavetable, r envelope rate
const MAP = `00=00 01h01 02s02 03q03 04=04 05m05 06m06 07=07 08m08 09=09 0a=0a 0c=0b 0dh0c 0es0d 0fq0e 10=0f 11m10 12m11 13=12 14m13 15=14 16=15 17=16
  19w17 1a=18 1b=19 1e=1a 1f=1b 20g1c 22m1d 23m1e 24=1f 25m20 26=21 28=22 2a=24 2b=25 2e=26 2f=27 30g28 32m29 33m2a 34=2b 35m2c 36=2d 38=2e 39=2f
  3b=30 3c=31 3d=32 44=34 45=35 46g36 48m37 49m38 4a=39 4bm3a 4c=3b 4f=3c 50=3d 51=3e 52=3f 53g40 55m41 56m42 57=43 58m44 59=45 5am46 5c=47
  6ar48 6br49 6c=4a 6dr4b 6em4c 6f=4d 70m4e 71=4f 72m50 73=51 74m52 75=53 77r55 78r56 79r57 7a=58 7br59 7em5c 7f=5d 80m5e 81=5f 82m60 83=61 84m62 85=63
  97m75 98=76 99m77 9a=78 9b=79 9c=7a 9d=7b a1=85 acd7c ae=7e af=7f b0m80 b1=81 b3m82 b6d87 b8=89 b9=8a c2m8e c4=8f ea=91 eb=92`;
// what the system writes itself, where it is not the INIT sound's value
const FIXED = [[0x1c, 0], [0x2c, 0], [0x5b, 38], [0xa0, 0], [0xa2, 127], [0xa6, 0], [0xa7, 0], [0xa9, 0], [0xab, 0], [0xb2, 5], [0xb4, 127], [0xba, 0], [0xbc, 0],
  [0xc3, 38], [0xc5, 0], [0xd0, 20], [0xde, 20], [0xe3, 38], [0xe4, 64], [0xec, 0]];
const SOURCES = [0, 1, 2, 3, 4, 5, 13, 14, 15, 16, 17, 21, 22, 26, 31, 32, 33, 27, 34, 35, 29, 38, 37, 0]; // 40740
// Not as the system: it makes a triangle a sawtooth, and reads past its tables for sample & hold and the two fingered glides.
// Here they go by the names on both displays.
const SHAPES = [0, 1, 3, 4, 5], GLIDES = [1, 2, 1, 4, 3, 6, 5];
// 40762: rises by 0 or 1 a step
const RATES = [...'6f7def7df7bef7df77f7dbdfbbf7bdef'].flatMap((c) => [8, 4, 2, 1].map((b) => (parseInt(c, 16) & b ? 1 : 0)));
RATES.forEach((v, i) => { if (i) RATES[i] += RATES[i - 1]; });
// 40842: the time of a wave envelope step
const TIMES = [32767, 32767, 30500, 28500, 26500, 24800, 23100, 21600, 20100, 18800, 17500, 16400, 15300, 14250, 13300, 12400, 11570, 10800, 10000, 9400, 8800, 8200, 7600,
  7100, 6600, 6200, 5800, 5400, 5000, 4700, 4400, 4100, 3800, 3500, 3300, 3100, 2900, 2700, 2500, 2350, 2200, 2050, 1900, 1780, 1660, 1550, 1450, 1350, 1260, 1170, 1090,
  1020, 950, 890, 830, 775, 720, 670, 630, 590, 550, 510, 480, 445, 415, 385, 361, 335, 314, 293, 274, 255, 238, 222, 207, 193, 180, 168, 157, 146, 137, 127, 119, 111,
  103, 97, 90, 84, 79, 73, 68, 64, 60, 56, 52, 48, 45, 42, 39, 37, 34, 32, 30, 28, 26, 24, 23, 21, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 10, 9, 9, 8, 7, 7, 6, 6, 6, 5]
  .map((v) => v >> 1);
/** The Microwave's rate between two levels as the Wave's time (407E2). */
function stepTime(from, rate, to) {
  const q = Math.floor((2 * Math.floor((Math.abs(to - from) << 8) / TIMES[rate])) / 3);
  const i = TIMES.findIndex((t) => q >= t - 1);
  return 127 - (i < 0 ? 127 : i);
}
const HOW = {
  '=': (v) => v, h: (v) => (v >> 1) + 64, q: (v) => 4 * v + 64, d: (v) => Math.min(127, 2 * v), s: (v) => ((50 * (v - 64) + 32) >> 6) + 64,
  m: (v) => SOURCES[v & 31] ?? 0, g: (v) => ((v - 64) >> 1) + 64, w: (v) => (v < 32 ? v : v < 56 ? v + 32 : v - 24), r: (v) => RATES[v],
};
const STEPS = MAP.trim().split(/\s+/).map((t) => [parseInt(t.slice(0, 2), 16), HOW[t[2]], parseInt(t.slice(3), 16)]);

/** src: a Microwave sound of 180 bytes with values the unit takes (cleanSound of its codec). */
export function fromMicrowave(src) {
  const d = initSound(), s = (i) => src[i] & 0x7f;
  for (const [b, v] of FIXED) d[b] = v;
  for (const [b, how, i] of STEPS) d[b] = how(s(i)) & 0x7f;
  for (let k = 0; k < 8; k++) { // the wave envelope: rates become times
    d[0x87 + 2 * k] = stepTime(k ? s(0x64 + 2 * k) : 0, s(0x65 + 2 * k), s(0x66 + 2 * k));
    d[0x88 + 2 * k] = s(0x66 + 2 * k);
  }
  d[0x9f] = s(0x84) < 2 ? s(0x84) : s(0x84) - 2;
  const x = s(0x86); // 0: the times of the filter envelope
  d[0xa3] = x || s(0x49); d[0xa4] = x ? 0 : s(0x4a); d[0xa5] = x || s(0x4b);
  d[0xad] = SHAPES[s(0x7d)] ?? 0; d[0xb7] = SHAPES[s(0x88)] ?? 0;
  d[0xb5] = s(0x84) ? 2 : s(0x83);
  d[0xe9] = GLIDES[s(0x90)] ?? 0; d[0xee] = s(0x90) ? 1 : 0;
  for (let i = 0; i < 16; i++) { const c = src[0x94 + i]; d[0xf0 + i] = c >= 0x20 && c <= 0x7a ? c : 0x20; }
  return cleanSound(d);
}
/** A Microwave user table (32-55) by its number on the Wave (64-87), else null. */
export const userTable = (src) => (src[0x17] >= 32 && src[0x17] < 56 ? src[0x17] + 32 : null);
