// Korg Trinity series starting data: a plain program, combination, multi, drum kit and global settings.

import { SIZE, putText } from './korg-trinity-codec.js';
import * as F from './korg-trinity-fx.js';
import * as P from './korg-trinity-params.js';

/** The two master effects with their own starting values: multitap or chorus, and a hall. */
export function masters(d, at, returns = [100, 50]) {
  for (const n of [0, 1]) {
    const m = F.master(at, n);
    d[m.flags] = 0x40 | [4, 4][n]; d[m.pan] = 50; d[m.ret] = returns[n];
    F.loadDefaults(d, m.base, F.masterEffect(d, at, n));
  }
}
export const blankSlot = (d, at) => { d.fill(0, at, at + F.SLOT); d[at + F.AT.pan] = 64; d[at + F.AT.width] = 127; };

export function initProgram() {
  const d = new Uint8Array(SIZE.program);
  putText(d, 0, 16, 'Init Program');
  d[17] = 0x40; d[18] = 1;
  for (const o of [0, P.OSC2]) {
    // one multisample over all velocities, filters open, an organ-like amp envelope
    for (const [at, v] of [[35, 127], [36, 127], [37, 1], [38, 2 << 6], [42, 10], [45, 0], [46, 2], [47, -2], [56, 60], [94, 60], [67, 0x10], [103, 99], [118, 99], [112, 60], [113, 60], [127, 60], [128, 60],
      [74, 0], [133, 127], [134, 60], [135, 60], [143, 0], [144, 99], [146, 99], [148, 99], [149, 10], [163, 64], [167, 30]]) d[at + o] = v & 255;
  }
  for (let n = 0; n < 4; n++) { blankSlot(d, P.PROGRAM_FX + F.SLOT * n); d[P.PROGRAM_FX + F.SLOT * n + F.AT.flags] = 0x40; }
  masters(d, P.PROGRAM_MASTER);
  return d;
}
function initShared(d, L, name) {
  putText(d, L.at, 16, name);
  for (let n = 0; n < 8; n++) blankSlot(d, L.at + P.POOL + F.SLOT * n);
  masters(d, L.at + P.SHARED_MASTER);
  for (let t = 0; t < L.parts; t++) {
    const a = P.partAt(L, t);
    // channel, level, bend range of the program, pan in the middle, all messages, whole zones
    for (const [at, v] of [[3, 127], [4, -25], [8, 64], [10, 30], [11, 0x0f], [12, 127], [15, 127], [16, 1]]) d[a + at] = v & 255;
    d[a + 2] = L === P.LAYOUT.combi ? 16 | (t ? 0x20 : 0) : t;
  }
  return d;
}
export const initCombi = () => initShared(new Uint8Array(SIZE.combi), P.LAYOUT.combi, 'Init Combi');
export function initMulti() {
  const d = initShared(new Uint8Array(SIZE.multi), P.LAYOUT.multi, 'Init Multi');
  // the sequencer's part of an empty song: tempo 120, track and pattern names
  d.set([0xff, 1, 0x6e, 0xe8, 0xff, 1, 0x6e, 0xe8], 0);
  d.set([0x13, 0x78, 0x63, 1, 2, 0x20], P.MULTI_SEQUENCER);
  const two = (n) => String(n).padStart(2, '0');
  for (let t = 0; t < 16; t++) putText(d, P.MULTI_SEQUENCER + 6 + 16 * t, 16, `TRACK ${two(t + 1)}`);
  d.set([0xff, 1, 0x7e, 0x24], P.LAYOUT.multi.at + 868);
  for (let n = 0; n < 100; n++) { const at = P.LAYOUT.multi.at + 872 + 24 * n; putText(d, at, 16, `PATTERN ${two(n)}`); d[at + 16] = 1; d[at + 17] = 0x13; }
  // the Trinity's audio tracks, and how a song starts
  for (let at = 3357; at < 3862; at += 8) d[at] = 1;
  for (let n = 0; n < 4; n++) { const at = 3872 + 28 * n; putText(d, at, 16, `AUDIO ${n + 1}`); d[at + 16] = 100; d[at + 17] = 64; }
  d.set([0x13, 0, 2, 0, 1, 1, 0, 0x78, 0x6b, 0, 0x0b], 3985);
  d[4001] = 3;
  return d;
}
export function initKit() {
  const d = new Uint8Array(SIZE.kit);
  putText(d, 0, 16, 'Init Kit');
  d[17] = P.KIT_KEYS;
  for (let k = 0; k < P.KIT_KEYS; k++) { const a = 18 + 16 * k; d[a + 10] = 64; d[a + 14] = 0x40; d[a + 15] = 1; }
  return d;
}
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d[2] = 3; d[3] = 2; d[6] = 1; d[7] = 3;
  P.CATEGORY_FIELDS.forEach((f, i) => f.set(d, `Category ${String((i % 16) + 1).padStart(2, '0')}`));
  return d;
}
