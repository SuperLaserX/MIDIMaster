// Six-operator DX voices on the FS1R and back: the conversion the FS1R's own OS makes when it receives a DX7 voice (found by comparing its
// results in the emulator, docs/devices/yamaha-fs1r.md). A DX voice here is 156 bytes: VCED and the operator switches.
import * as D from './yamaha-fs1r-data.js';
import * as F from './yamaha-fs1r-format.js';
import { ALGORITHMS as DX, opBase, VOICE_SIZE, OPON, NAME, freqValue } from './yamaha-dx-voice.js';

const [A1, A2] = D.DX_TIMES;
const near = (list, v) => { let b = 0; for (let i = 1; i < 100; i++) if (Math.abs(list[i] - v) < Math.abs(list[b] - v)) b = i; return b; };
/** The EG times of rate r at output level l with rate scaling rs. */
export const egTimes = (rates, l, rs) => rates.map((r, i) => Math.max(0, (i ? A2 : A1)[r] + (i ? Math.floor(l / 5) : Math.floor((2 * l + 1) / 5)) - D.DX_SCALING[rs]));
/** Coarse and fine of a fixed frequency. */
export function fixedOf(hz) {
  const k = Math.max(128, Math.min(21 * 128 + 127, Math.round(128 * Math.log2(hz / 880.5)) + 17 * 128));
  return [k >> 7, k & 127];
}
const LEVELS = [0x20, 0x21, 0x3e, 0x22], fifty = (v) => (v > 98 ? 100 : v);

export function fromDx(v) {
  const d = new Uint8Array(F.VOICE_SIZE), [alg, tracks, down] = D.DX_ALGORITHMS[v[134] & 31], carriers = DX[v[134] & 31].carriers;
  d.set(D.DX_COMMON);
  d.fill(0, F.CATEGORY, 0x10);
  for (let i = 0; i < 10; i++) d[i] = v[NAME + i] >= 32 && v[NAME + i] < 127 ? v[NAME + i] : 32;
  d[F.ALGORITHM] = alg; d[F.FEEDBACK] = v[135];
  d[0x10] = v[142]; d[0x11] = v[137]; d[0x12] = v[138]; d[0x13] = v[141]; d[0x15] = v[139] >> 1; d[0x16] = v[140]; d[0x18] = v[142]; d[0x19] = v[137];
  d[0x1e] = v[144];
  LEVELS.forEach((at, i) => { d[at] = fifty(v[130 + i]); });
  d[0x1f] = d[0x22]; // the DX starts at its last level
  for (let i = 0; i < 4; i++) d[0x23 + i] = 99 - v[126 + i];
  for (let o = 0; o < 8; o++) {
    const at = F.op(o), t = Number(tracks[o]);
    d[0x2d + o] = Number(down[o]);
    d.set(D.DX_SILENT, at);
    d.set(D.DX_UNVOICED.slice(27 * o, 27 * o + 27), at + F.UNVOICED);
    d[at + 5] = t;
    if (t > 5) continue;
    const n = 6 - t, b = opBase(n), x = (i) => v[b + i], carrier = carriers.includes(n), level = carrier ? x(16) : Math.min(99, x(16) + 2);
    const off = v.length > OPON && !(v[OPON] & (1 << (6 - n)));
    d[at] = 24 | (v[136] ? 0x40 : 0);
    if (x(17)) { [d[at + 1], d[at + 2]] = fixedOf(freqValue(1, x(18), x(19))); d[at + 5] = t | 0x40; } else { d[at + 1] = x(18); d[at + 2] = x(19); }
    d[at + 3] = 0; d[at + 6] = 0; d[at + 7] = x(20) + 8;
    d[at + 8] = 50; d[at + 9] = 50; d[at + 10] = 0; d[at + 11] = 0;
    for (let i = 0; i < 4; i++) d[at + 0xc + i] = x(4 + i);
    d.set(egTimes([x(0), x(1), x(2), x(3)], level, x(13)), at + 0x10);
    d[at + 0x14] = 0; d[at + 0x15] = x(13); d[at + 0x16] = off ? 0 : level;
    d[at + 0x17] = x(8); d[at + 0x18] = x(9); d[at + 0x19] = x(10); d[at + 0x1a] = x(11); d[at + 0x1b] = x(12);
    d[at + 0x1f] = 56 | v[143]; d[at + 0x20] = 7; d[at + 0x21] = (x(14) << 4) | (x(15) + 7); d[at + 0x22] = 7 + x(14);
  }
  return d;
}

/** A voice on a DX: { data, approximated: [], dropped: [] }, or null: its algorithm is not one of the 32, or an operator plays more than a sine. */
export function toDx(d) {
  const a = D.DX_ALGORITHMS.findIndex(([alg]) => alg === d[F.ALGORITHM]);
  if (a < 0 || Array.from({ length: 8 }, (_, o) => F.op(o)).some((at) => d[at + 0x16] && d[at + 4] & 7)) return null;
  const v = new Uint8Array(VOICE_SIZE), tracks = D.DX_ALGORITHMS[a][1], carriers = DX[a].carriers, approximated = [], dropped = [], say = (list, s) => { if (!list.includes(s)) list.push(s); };
  v[134] = a; v[135] = d[F.FEEDBACK]; v[OPON] = 0x3f;
  for (let i = 0; i < 10; i++) v[NAME + i] = d[i];
  v[142] = d[0x10]; v[137] = d[0x11]; v[138] = d[0x12]; v[141] = d[0x13]; v[139] = Math.min(99, d[0x15] * 2); v[140] = d[0x16]; v[144] = d[0x1e];
  LEVELS.forEach((at, i) => { v[130 + i] = Math.min(99, d[at]); });
  for (let i = 0; i < 4; i++) v[126 + i] = 99 - d[0x23 + i];
  let pms = 0, sync = 0;
  for (let o = 0; o < 8; o++) {
    const at = F.op(o), t = Number(tracks[o]);
    if (d[at + 0x2e]) say(dropped, 'the unvoiced operators');
    if (t > 5) { if (d[at + 0x16]) say(dropped, 'the voiced operators beyond six'); continue; }
    const n = 6 - t, b = opBase(n), put = (i, x) => { v[b + i] = Math.max(0, x); }, level = d[at + 0x16], rs = d[at + 0x15], T = (i) => d[at + 0x10 + i] + D.DX_SCALING[rs] - (i ? Math.floor(level / 5) : Math.floor((2 * level + 1) / 5));
    if (d[0x28 + (o < 7 ? 1 : 0)] >> (o < 7 ? o : 0) & 1) say(dropped, 'the formant sequence');
    [0, 1, 2, 3].forEach((i) => { put(i, near(i ? A2 : A1, T(i))); put(4 + i, d[at + 0xc + i]); });
    put(8, d[at + 0x17]); put(9, d[at + 0x18]); put(10, d[at + 0x19]); put(11, d[at + 0x1a]); put(12, d[at + 0x1b]); put(13, rs);
    put(14, Math.min(3, (d[at + 0x21] >> 4) & 7)); put(15, Math.min(7, (d[at + 0x21] & 15) - 7));
    if ((d[at + 0x21] & 15) < 7) say(dropped, 'velocity that makes operators softer');
    put(16, carriers.includes(n) || !level ? level : level === 99 ? 99 : level - 2);
    const fixed = d[at + 5] & 0x40;
    put(17, fixed ? 1 : 0);
    if (fixed) { const c = Math.max(0, Math.min(399, Math.round(100 * Math.log10(Math.max(1, F.fixedHz(d[at + 1], d[at + 2])))))); put(18, Math.floor(c / 100)); put(19, c % 100); if (F.fixedHz(d[at + 1], d[at + 2]) < 1) say(approximated, 'fixed frequencies below 1 Hz as 1 Hz'); } else {
      put(18, d[at + 1]); put(19, d[at + 2]);
      if ((d[at] & 63) !== 24) say(dropped, 'operator transpose');
    }
    put(20, Math.min(14, d[at + 7] - 8));
    if (d[at + 7] < 8 || d[at + 7] > 22) say(approximated, 'detune: 7 at most');
    if (d[at + 8] !== 50 || d[at + 9] !== 50) say(dropped, 'operator frequency envelopes');
    if (d[at + 0x14]) say(dropped, 'EG hold');
    pms = Math.max(pms, d[at + 0x1f] & 7); sync ||= d[at] >> 6;
  }
  v[136] = sync; v[143] = pms;
  return { data: v, approximated, dropped };
}
