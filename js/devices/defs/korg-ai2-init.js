// Korg X5 family starting data: a plain program, combination, multi, drum kit and global settings.

import { SIZE } from './korg-ai2-codec.js';
import { initFx } from './korg-ai2-fx.js';
import { PROGRAM_FX, COMBI_FX, OSC2, LAYOUT, partAt, BEND_AT, KIT_COUNT, KIT_KEYS, kitAt } from './korg-ai2-params.js';

const putName = (d, s) => { for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) || 32; };

export function initProgram() {
  const d = new Uint8Array(SIZE.program);
  putName(d, 'Init Prog');
  d[37] = 2; d[39] = 0; d[29] = 0x60; d[30] = 60;
  for (const o of [0, OSC2]) {
    // filter open, an organ-like level envelope, the joystick bends the pitch and brings vibrato
    for (const [at, v] of [[65, 99], [86, 15], [82, 0x99], [42, 60], [48, 10], [50, 99], [51, 60], [66, 60], [72, 99], [74, 99], [76, 99], [77, 10], [85, 0x33]]) d[at + o] = v;
  }
  initFx(d, PROGRAM_FX);
  return d;
}
/** A part that is off, over all keys and velocities. */
function putParts(d, L) {
  for (let t = 0; t < L.parts; t++) d.set([0, 127, 0, 0, 31, 0xaa, 127, 0, 127, 1, 15, 0x10], partAt(L, t));
}
export function initCombi() {
  const d = new Uint8Array(SIZE.combi);
  putName(d, 'Init Combi');
  putParts(d, LAYOUT.combi);
  d[partAt(LAYOUT.combi, 0) + 11] = 0;
  initFx(d, COMBI_FX);
  return d;
}
/** The multi of a 05R/W after power on: a piano on every track, the GM drum kit on track 10. */
export function powerOnMulti() {
  const d = initMulti();
  for (let t = 0; t < 16; t++) d.set([t === 9 ? 128 : 0, 100, 0, 0, t === 9 ? 31 : 15, t === 9 ? 0xa0 : 0x22, 127, 0, 127, 1, 0x8f, t], partAt(LAYOUT.multi, t));
  return d;
}
export function initMulti() {
  const d = new Uint8Array(SIZE.multi);
  putParts(d, LAYOUT.multi);
  for (let t = 0; t < 16; t++) { d[partAt(LAYOUT.multi, t) + 11] = 0x10 | t; d[BEND_AT + t] = 2; }
  d[partAt(LAYOUT.multi, 0) + 11] = 0;
  initFx(d, 0);
  return d;
}
/** Sixty drums that play nothing, one to a key from C2 up. */
export function initKit() {
  const d = new Uint8Array(SIZE.kit);
  for (let i = 0; i < KIT_COUNT; i++) d.set([0, KIT_KEYS[0] + 24 + i, 15, 0, 0, 0, 0x99], kitAt(i));
  return d;
}
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d[19] = d[20] = 2;
  return d;
}
