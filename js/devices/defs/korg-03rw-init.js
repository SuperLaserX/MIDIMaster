// Korg 03R/W starting data: a plain program, combination, multi, drum kit and global settings.

import { SIZE } from './korg-03rw-codec.js';
import { initFx } from './korg-ai2-fx.js';
import { initKit as x5Kit } from './korg-ai2-init.js';
import { PROGRAM_FX, COMBI_FX, OSC2, LAYOUT, partAt, BEND_AT, KIT_COUNT, kitAt } from './korg-03rw-params.js';

const putName = (d, s) => { for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) || 32; };

export function initProgram() {
  const d = new Uint8Array(SIZE.program);
  putName(d, 'Init Prog');
  d[37] = 2; d[29] = 0x60; d[30] = 60;
  for (const o of [0, OSC2]) {
    // filter open, an organ-like level envelope, the joystick bends the pitch and brings vibrato; 82-86 as in the unit's own programs
    for (const [at, v] of [[65, 99], [42, 60], [48, 10], [50, 99], [51, 60], [66, 60], [72, 99], [74, 99], [76, 99], [77, 10], [82, 0x80], [83, 99], [85, 99], [89, 0x33], [90, 5]]) d[at + o] = v;
  }
  initFx(d, PROGRAM_FX);
  return d;
}
/** Parts that are off, over all keys and velocities. */
function putParts(d, L) {
  for (let t = 0; t < L.parts; t++) d.set([0, 127, 0, 0, 15, 127, 0, 127, 1, 0xff, 0x10], partAt(L, t));
}
export function initCombi() {
  const d = new Uint8Array(SIZE.combi);
  putName(d, 'Init Combi');
  putParts(d, LAYOUT.combi);
  d[partAt(LAYOUT.combi, 0) + 10] = 0;
  initFx(d, COMBI_FX);
  return d;
}
export function initMulti() {
  const d = new Uint8Array(SIZE.multi);
  putParts(d, LAYOUT.multi);
  for (let t = 0; t < 16; t++) { d[partAt(LAYOUT.multi, t) + 10] = 0x10 | t; d[BEND_AT + t] = 2; }
  d[partAt(LAYOUT.multi, 0) + 10] = 0;
  initFx(d, 0);
  return d;
}
/** The tracks after power on: G01 on every one, the GM drum kit on track 10. */
export function powerOnMulti() {
  const d = initMulti();
  for (let t = 0; t < 16; t++) d.set(t === 9 ? [228, 100, 0, 0, 15, 127, 0, 127, 1, 0xfe, 9] : [100, 100, 0, 0, 5, 127, 0, 127, 1, 0xff, t], partAt(LAYOUT.multi, t));
  d[BEND_AT + 9] = 0;
  return d;
}
/** Sixty drums that play nothing, one to a key from C2 up. */
export function initKit() {
  const d = x5Kit();
  for (let i = 0; i < KIT_COUNT; i++) { d[kitAt(i) + 2] = 5; d[kitAt(i) + 6] = 0; }
  return d;
}
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d[19] = 4;
  return d;
}
