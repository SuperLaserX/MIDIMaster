// For the tests of the FR-8x: an object with values in the range of every parameter.
import { writeParam, paramRange } from '../../js/core/model/memmap.js';
import * as D from '../../js/devices/defs/roland-fr8x-data.js';
let seed = 11; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
export function mixed(o) {
  const d = o.init(); for (const p of o.params) { if (p.key === 'inSet' || p.key === 'inReg' || p.readOnly || p.label === 'Auto Off' || /^mfx\d/.test(p.key)) continue; const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); }
  const at = D.MFXAT[o.key]; if (at) d.set([D.MFX[d[at]][5][0]?.[1] ?? 0].flatMap((v) => [12, 8, 4, 0].map((s) => ((v + 32768) >> s) & 15)), at + 0x13); return d;
}
