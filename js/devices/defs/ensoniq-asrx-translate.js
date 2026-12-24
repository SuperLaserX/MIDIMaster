// Ensoniq ASR-X sounds, drum kits and track setups <-> the shared model (core/mainlib/common.js): the MR units' translator with the
// ASR-X's waves, banks, resonant filters and saw shapes (ensoniq-mr-translate.js). A sound of an MR unit keeps every setting: only the
// waves differ, and a wave's number means the same kind of wave in both.
import { emptyReport } from '../../core/mainlib/common.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { mrTranslator } from './ensoniq-mr-translate.js';
import { tidy, nearestName } from './translate-helpers.js';
import * as MR from './ensoniq-mr-params.js';
import * as P from './ensoniq-asrx-params.js';

const UNIT = { family: 'ensoniq-asrx', drums: (b) => b === 8, tunes: (b) => b === 9, kit: [10, 64], tune: [9, 28], resonance: true, chorusBus: false };
const waves = P.CLASSES.rack.flatMap(([, w]) => w), known = new Set(waves.map(([v]) => v));
/** The ASR-X's wave for one of an MR unit: the same (boards), of the same number, or with the nearest name. */
export function likeMr(v) {
  if (known.has(v)) return v;
  const same = waves.filter(([x]) => x >>> 16 === v >>> 16), of = same.length ? same : waves, i = nearestName(MR.waveName(v), of.map(([, n]) => n));
  return of[Math.max(0, i)][0];
}
export function asrxTranslator(params, kitParams, perfParams) {
  const T = mrTranslator({ id: 'ensoniq-asrx', keys: false }, params, kitParams, perfParams, P, UNIT);
  function fromCommon(c, base) {
    if (c.extra?.family !== 'ensoniq-mr' || !c.extra.sound) return T.fromCommon(c, base);
    const d = Uint8Array.from(base), r = emptyReport();
    d.set(fromBase64(c.extra.sound).subarray(0, d.length));
    d[0x23] &= 63; // another use of its two high bits
    r.mapped.push('All settings (the same sound engine)');
    for (let n = 0; n < d[P.COUNT]; n++) {
      const at = P.layerAt(n), was = P.waveValue(d, at), now = likeMr(was);
      d[at + 0x3a] = 0; d[at + 0x43] = 0; // no resonance in an MR unit
      if (now !== was) { P.setWave(d, at, now); r.approximated.push(`Layer ${n + 1} wave ${MR.waveName(was)} → ${P.waveName(now)}`); }
    }
    return { data: d, report: tidy(r), choices: [] };
  }
  return { ...T, fromCommon };
}
