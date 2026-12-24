// Korg 01/W starting data. A plain program, combination and drum kit are the 03R/W's: the records are the same.

import { SIZE } from './korg-01w-codec.js';
import { SONG_FX, LAYOUT, partAt } from './korg-01w-params.js';
import { initFx } from './korg-ai2-fx.js';

export { initProgram, initCombi, initKit } from './korg-03rw-init.js';

export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d[2] = 1; d[19] = 4;
  return d;
}
/** The settings of an empty song, as the unit makes them. */
export function initSong() {
  const d = new Uint8Array(SIZE.song);
  for (let t = 0; t < 16; t++) { d[t] = t; d[16 + t] = 3; d.set([0, 127, 0, 0, 5, 127, 0, 127, 1, 0xff, t], partAt(LAYOUT.song, t)); }
  d[32] = 0x13; d[33] = 90; d[36] = 0xff;
  d.set(Array.from('New Song  ', (c) => c.charCodeAt(0)), 37);
  initFx(d, SONG_FX);
  d.set([4, 4], 253); d.set([99, 5, 2], 259);
  return d;
}
