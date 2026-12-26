// Programs for the G-70 tests: every setting that the data of the program shows, at another value.
import * as D from '../../js/devices/defs/roland-g70-data.js';
import { writeShown, paramRange } from '../../js/core/model/memmap.js';
export function mixed(seed, skip = null) {
  let x = seed * 7919 + 13; const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; }, d = D.initProgram(`Mixed ${seed}`);
  for (const p0 of D.PARAMS) {
    if (p0.readOnly || skip?.test(p0.key)) continue; const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, {}) } : p0; if (p.hidden) continue;
    if (p.options) { const o = p.options.filter(([v]) => v >= 0 || p.signed); if (o.length) writeShown(d, p0, o[rnd(o.length)][0], {}); } else { const { min, max } = paramRange(p); writeShown(d, p0, min + rnd(max - min + 1), {}); }
  }
  return d;
}
