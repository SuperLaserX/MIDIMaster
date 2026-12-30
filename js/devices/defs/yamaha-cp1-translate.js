// Yamaha CP1 performances <-> the shared sound model (core/mainlib/common.js): the two parts with volume, pan, transpose and split, the reverb.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';
import { voiceName, voiceCode, loadVoice } from './yamaha-cp1-params.js';

const KEY = 'performance', VOLUME = 10; // the volume is a setting of the pre-amplifier
export function cp1Translators({ F, id, effects, blank }) {
  const at = (i, off) => F.blockAt(KEY, '310000', i).at + off, volume = (i) => F.blockAt(KEY, '311000', i).at + VOLUME, NOTE = { split: 14, point: 15 };
  return {
    category: (d) => { const i = d[at(0, 34)] ? 0 : 1; return d[at(i, 34)] ? (d[at(i, 2)] < 6 ? 'ac-piano' : 'el-piano') : categoryFromName(F.nameOf(KEY)(d))?.id ?? null; },
    toCommon(d) {
      const split = d[NOTE.split] === 1, point = d[NOTE.point], r = F.blockAt(KEY, '300100').at, type = effects.rev.types.get(readValue(d, r, 6))?.name, on = [0, 1].filter((i) => d[at(i, 34)]);
      return {
        model: COMMON_MODEL, kind: 'performance', name: F.nameOf(KEY)(d), keyMode: split ? 'split' : 'layer', ...(split ? { splitPoint: point } : {}),
        parts: [0, 1].map((i) => ({ on: !!d[at(i, 34)], name: voiceName(d[at(i, 2)]), level: unit(readValue(d, volume(i), 1)), pan: (d[at(i, 14)] - 64) / 63, transpose: d[at(i, 21)] - 64, low: split && i === 1 ? point : 0, high: split && i === 0 ? point - 1 : 127, reverb: unit(d[at(i, 18)]) })),
        ...(type && d[r + 36] ? { fx: { reverb: { type, level: unit(Math.max(0, ...on.map((i) => d[at(i, 18)]))) } } } : {}),
        extra: { family: id, performance: toBase64(d), match: hashBytes(d.subarray(F.nameLen)) },
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), name = c?.name ?? (base?.length === F.KIND[KEY].size ? F.nameOf(KEY)(base) : ''), own = c?.extra?.family === id && c.extra.performance ? fromBase64(c.extra.performance) : null;
      if (own?.length === F.KIND[KEY].size) { if (name) F.setName(KEY)(own, name); r.mapped.push('the whole performance'); return { data: own, report: tidy(r) }; }
      const d = blank(), from = (c?.parts || []).filter(Boolean); if (name) F.setName(KEY)(d, name);
      if (from.length > 2) r.dropped.push('Parts beyond 2');
      from.slice(0, 2).forEach((pt, i) => {
        const v = voiceCode(pt.name); if (v !== undefined) { d[at(i, 2)] = v; loadVoice(F, d, i); }
        d[at(i, 34)] = pt.on === false ? 0 : 1; if (pt.level !== undefined) writeValue(d, volume(i), 1, clamp(fromUnit(pt.level), 0, 127)); if (typeof pt.pan === 'number') d[at(i, 14)] = clamp(64 + 63 * pt.pan, 1, 127);
        if (typeof pt.transpose === 'number') d[at(i, 21)] = clamp(64 + pt.transpose, 40, 88); if (pt.reverb !== undefined) d[at(i, 18)] = clamp(fromUnit(pt.reverb), 0, 127);
      });
      if (from.length) { r.mapped.push(`${Math.min(from.length, 2)} part(s): switch, volume, pan, transpose`); r.approximated.push('Part voices left to choose (this unit has 17 pianos of its own)'); }
      if (typeof c?.splitPoint === 'number' && c.keyMode === 'split') { d[NOTE.split] = 1; d[NOTE.point] = clamp(c.splitPoint, 1, 127); r.mapped.push('Split point'); }
      if (c?.osc?.length) r.dropped.push('The sound itself: this unit plays its own voices');
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
}
