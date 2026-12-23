// Yamaha MU80, MU90, MU100R: Head Library translators: parts, drum setups and effects by the shared XG ones, performances as four
// layered parts.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { xgTranslator } from './yamaha-xg-translate.js';

/** X, P: the unit's tables; family: its id; relatives: families with the same part and drum setup bytes; fxRelatives: with the same
 *  effect bytes (the MU50's and QY700's are not: their LFO table is another one). */
export function muTranslator({ X, P, family: FAMILY, name, relatives = [], fxRelatives = [] }) {
  const { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon } = xgTranslator({ X, family: FAMILY, name, relatives });
  const { effectsToCommon, effectsFromCommon } = xgTranslator({ X, family: FAMILY, name, relatives: fxRelatives });

  const num = (v) => typeof v === 'number' && !Number.isNaN(v);
  // part bytes that hold a value around 64, by the common model's names
  const MODIFY = [['cutoff', 0x0a], ['resonance', 0x0b], ['attack', 0x0c], ['decay', 0x0d], ['release', 0x0e]];

  function perfToCommon(d) {
    const parts = Array.from({ length: P.PERF_PARTS }, (_, p) => {
      const g = (a) => d[P.partAt(p, a)];
      return {
        label: `Part ${p + 1}`, on: !!g(9), name: P.perfVoice(d, p), program: { bank: g(1), number: g(0) },
        level: g(2) / 127, pan: g(3) === 0 ? null : (g(3) - 64) / 63, transpose: g(8) - 64, fine: 0, low: g(P.AT.low), high: g(P.AT.high), velLow: g(P.AT.velLow), velHigh: g(P.AT.velHigh),
        sends: { chorus: g(5) / 127, reverb: g(6) / 127 },
        modify: Object.fromEntries(MODIFY.map(([k, a]) => [k, (g(a) - 64) / 63])),
      };
    });
    return { model: COMMON_MODEL, name: P.perfName(d), kind: 'performance', keyMode: 'layer', parts, extra: { family: FAMILY, model: FAMILY, performance: toBase64(d), match: hashBytes(d) } };
  }

  function perfFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.performance) {
      const src = fromBase64(c.extra.performance);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} performance bytes (same family)`);
      return { data: d, report: r };
    }
    if (c.name) setPerfName(d, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
    for (let i = 0; i < P.PERF_PARTS; i++) d[P.partAt(i, 9)] = i < Math.max(1, parts.length) ? 1 : 0;
    parts.slice(0, P.PERF_PARTS).forEach((p, i) => {
      const set = (a, v, lo = 0, hi = 127, what = null) => { if (!num(v)) return; d[P.partAt(i, a)] = clamp(v, lo, hi); if (what) r.mapped.push(`Part ${i + 1} ${what}`); };
      if (num(p.level)) set(2, p.level * 127, 0, 127, 'level');
      if (num(p.pan)) set(3, 64 + p.pan * 63, 1);
      if (num(p.transpose)) { set(8, 64 + p.transpose, 0x28, 0x58, 'note shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${i + 1} transpose ${p.transpose} → ±24 (the note shift's range)`); }
      set(P.AT.low, p.low, 0, 127, 'note limits');
      set(P.AT.high, p.high);
      set(P.AT.velLow, p.velLow, 1);
      set(P.AT.velHigh, p.velHigh, 1);
      if (num(p.sends?.chorus)) set(5, p.sends.chorus * 127);
      if (num(p.sends?.reverb)) set(6, p.sends.reverb * 127);
      for (const [k, a] of MODIFY) if (num(p.modify?.[k])) set(a, 64 + p.modify[k] * 63);
    });
    if (parts.length) r.approximated.push(`Part voices left as they were (another model's program numbers do not apply to the ${name})`);
    if (parts.length > P.PERF_PARTS) r.dropped.push(`${parts.length - P.PERF_PARTS} parts (a performance has four)`);
    if ((c.parts || []).some((p) => p?.rhythm)) r.dropped.push('Rhythm part (a performance has none)');
    if (c.arpeggio?.on) r.dropped.push(`Arpeggio (the ${name} has none)`);
    return { data: d, report: tidy(r) };
  }

  const cleanName = (s) => Array.from(String(s).normalize('NFKD')).filter((ch) => ch >= ' ' && ch <= '~').join('').slice(0, 12);
  function setPerfName(d, name) {
    const n = cleanName(name).padEnd(12);
    for (let i = 0; i < 12; i++) d[i] = n.charCodeAt(i);
    return d;
  }

  return { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, effectsToCommon, effectsFromCommon, perfToCommon, perfFromCommon, cleanName, setPerfName };
}
