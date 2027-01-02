// Made-up pages of the E-X50 for its tests: every setting at a value that it has.
import * as D from '../../js/devices/defs/roland-ex50-data.js';
import { writeParam } from '../../js/core/model/memmap.js';

export function random(seed) { let r = seed * 7919 + 13; return (m) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % m; }; }
const fill = (params, d, rnd) => { for (const p of params) { const o = p.options; writeParam(d, p, o ? o[rnd(o.length)][0] : p.min + rnd(p.max - p.min + 1)); } return d; };
export function mixed(seed) {
  const rnd = random(seed), d = fill(D.PARAMS.filter((p) => !/group$|tone$/.test(p.key)), D.init(), rnd), kits = D.FLAT.map((t, i) => [t, i]).filter(([t]) => t[5]).map(([, i]) => i);
  for (const { n } of D.PARTS) D.putTone(d, n, n === 9 || !rnd(6) ? kits[rnd(kits.length)] : rnd(D.FLAT.length)); return d;
}
export const mixedMic = (seed) => fill(D.MIC, D.micInit(), random(seed));
export const mixedDrums = (seed) => fill(D.DRUMPARAMS, D.initDrums(), random(seed));
