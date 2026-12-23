// Korg NS5R starting data, as in its own memory: the program, combination and effect of an empty place, a multi as after power on.

import { fromBase64 } from '../../core/mainlib/format.js';
import { STANDARD } from './korg-ns5r-kits.js';
import { SIZE, MULTI } from './korg-ns5r-codec.js';
import { OSC, OSC2, TIMBRES, timbreAt, partAt } from './korg-ns5r-params.js';

const putName = (d, s, n = 10) => { for (let i = 0; i < n; i++) d[i] = s.charCodeAt(i) || 32; return d; };
/** Bytes written as "place:value" pairs, all other bytes 0. */
const put = (d, at, pairs) => { for (const [k, v] of pairs) d[at + k] = v; return d; };

export function initProgram() {
  const d = putName(new Uint8Array(SIZE.program), 'InitProg');
  for (const o of [OSC, OSC + OSC2]) put(d, o, [[3, 127], [7, 10], [8, 127], [29, 127], [30, 60], [41, 127], [43, 127], [45, 127], [54, 60], [59, 127], [63, 127], [65, 127], [67, 127], [69, 64], [70, 127], [71, 127]]);
  return d;
}
export function initCombi() {
  const d = putName(new Uint8Array(SIZE.combi), 'Init Combi');
  for (let t = 0; t < TIMBRES; t++) d.set([80, 0, 0, 127, 64, 127, 127, 0, 127, 1, 127, 0, 0, t ? 0x3e : 0x3f], timbreAt(t));
  return d;
}
export function initEffect() {
  const d = putName(new Uint8Array(SIZE.effect), 'Hall+Cho', 8);
  d.set([1, 19, 100, 100, 100, 69, 85, 83, 63, 18, 0, 31, 25, 34, 0, 255, 253, 4, 15, 99, 10, 3, 0, 26, 0, 253, 252, 4, 15], 8);
  return d;
}
/** The kit STANDARD: a kit to build on, and what a modify kit holds. */
export const initKit = () => Uint8Array.from(fromBase64(STANDARD));
export function initMulti() {
  const d = new Uint8Array(SIZE.multi);
  for (let n = 0; n < MULTI.parts; n++) {
    const drums = n % 16 === 9; // the kit STANDARD, with modify kit 1 or 3
    put(d, partAt(n), [[0, drums ? 61 : 0], [3, n], [4, 255], [5, 255], [6, 1], [7, drums ? (n < 16 ? 2 : 4) : 0], [10, 100], [11, 127], [12, 64], [13, 64], [14, 64], [16, 127], [17, 16], [18, 17], [20, 40], [21, 1], [46, 10], [49, 2], [90, 1], [91, 127]]);
  }
  d.set([4, 0, 127, 0, 64], MULTI.common);
  d.fill(3, MULTI.common + 24, MULTI.common + SIZE.common);
  d.set(initEffect(), MULTI.effect);
  for (let k = 0; k < MULTI.kitCount; k++) d.set(initKit(), MULTI.kits + SIZE.kit * k);
  return d;
}
export const initGlobal = () => Uint8Array.from([0, 0, 0, 0, 3, 7, 9, 100, 18, 0]);
