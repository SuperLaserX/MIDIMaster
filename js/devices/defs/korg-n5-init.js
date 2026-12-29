// Korg N1, N1R, N5 and N5EX: plain starting data of this editor, not of the unit.

import * as NI from './korg-ns5r-init.js';
import { SIZE, PERF } from './korg-n5-codec.js';
import { OSC, OSC2, TIMBRES, timbreAt, FX } from './korg-n5-params.js';

const putName = (d, s, n = 10) => { for (let i = 0; i < n; i++) d[i] = s.charCodeAt(i) || 32; return d; };
/** The NS5R's record of a program, with this family's places. */
export function fromNsProgram(ns, base) {
  const d = Uint8Array.from(base);
  d.set(ns.subarray(0, 11)); d.set(ns.subarray(14, 86), OSC); d.set(ns.subarray(86, 158), OSC + OSC2);
  return d;
}
export function initProgram() {
  const base = new Uint8Array(SIZE.program);
  base.set([8, 0, 1], 11); // effect G:001, POLY
  for (const o of [0, 1]) base[OSC + OSC2 * o + 72] = 2; // pitch bend
  return putName(fromNsProgram(NI.initProgram(), base), 'Init Prog');
}
export function initCombi() {
  const d = putName(new Uint8Array(SIZE.combi), 'Init Combi');
  d[10] = 8;
  for (let t = 0; t < TIMBRES; t++) d.set([80, 0, 0, 127, 64, 127, 127, 0, 127, 1, 127, 0, 0, t ? 0x3e : 0x3f], timbreAt(t));
  return d;
}
export const { initKit } = NI;
/** Hall and chorus; the modulation sources have other numbers than on the NS5R: none. */
export function initEffect() { const d = NI.initEffect(); d[FX + 17] = d[FX + 27] = 0; return d; }
export function initPerformance() {
  const d = new Uint8Array(SIZE.performance);
  d.set(NI.initMulti().subarray(0, SIZE.part * PERF.parts));
  d[9 * SIZE.part + 7] = 1; // part 10: a drum kit, not a modified one
  d.set([127, 64, 0, 1, 64, 0, 60, 0, 1, 2, 4, 5, 16, 12, 0, 0, 0, 1, 120, 2, 80, 128, 3, 0], PERF.common);
  d.set(initEffect(), PERF.effect);
  return d;
}
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d.set([0, 0, 0, 0, 3, 7, 0, 0, 18, 0, 4, 0, 0, 0, 0, 15, 1, 3, 3, 0]);
  d.fill(3, 36);
  return d;
}
