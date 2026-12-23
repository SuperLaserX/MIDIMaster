// The SY35's two vectors (docs/devices/yamaha-sy35.md): the TG33's (yamaha-tg33-vector-data.js), kept 12h bytes earlier in
// the voice: level rate 7Ch, detune rate 7Dh, 50 level steps from 7Eh, 50 detune steps from 114h (time, X, Y). The
// meters the SY35 draws are the TG33's too (its table at 9E1F8h is the same).

import * as T from './yamaha-tg33-vector-data.js';

const SHIFT = 0x12;
const moved = (d) => { const t = new Uint8Array(d.length + SHIFT); t.set(d, SHIFT); return t; };
export const KINDS = Object.fromEntries(Object.entries(T.KINDS).map(([k, x]) => [k, { ...x, first: x.first - SHIFT, rate: x.rate - SHIFT }]));
export const readVector = (d, kind) => T.readVector(moved(d), kind);
export const vectorWrites = (d, kind, steps, loop = false) => T.vectorWrites(moved(d), kind, steps, loop).map(([o, v]) => [o - SHIFT, v]);
