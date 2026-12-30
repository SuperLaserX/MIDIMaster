// Yamaha CP5 and CP50 performances <-> the shared sound model (core/mainlib/common.js): the parts with volume, pan, key range and transpose, the
// reverb. The whole performance goes along for the other of the two units.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes } from './translate-helpers.js';
import { readValue } from './yamaha-motif-format.js';
import { codesOf } from './yamaha-cp5-voices.js';

const FAMILY = 'yamaha-cp5', KEY = 'performance';
const KIND = { Piano: 'ac-piano', 'Electric piano': 'el-piano', Keyboard: 'keyboards', Guitar: 'ac-guitar', Bass: 'bass', 'Pads and choirs': 'soft-pad', Strings: 'strings', Synth: 'hard-lead', Brass: 'ac-brass', Woodwind: 'sax' };

export function cp5Translators({ F, id, effects, voices, list, blank }) {
  const parts = F.KIND[KEY].blocks.filter((b) => b.base === '310000'), at = (i, off) => parts[i].at + off, catOf = new Map(list.flatMap(([c, names]) => names.map((n) => [n, c])));
  const first = (d) => { const i = parts.findIndex((b) => d[b.at + 34]); return i < 0 ? null : voices.name(codesOf(F, d)[i]); };
  return {
    category: (d) => { const n = first(d); return n ? KIND[catOf.get(n)] ?? null : categoryFromName(F.nameOf(KEY)(d))?.id ?? null; },
    toCommon(d) {
      const codes = codesOf(F, d), split = !!d[14], r = F.blockAt(KEY, '300100').at, type = effects.rev.types.get(readValue(d, r, 6))?.name;
      return {
        model: COMMON_MODEL, kind: 'performance', name: F.nameOf(KEY)(d), keyMode: split ? 'split' : 'layer', ...(split ? { splitPoint: d[15] } : {}),
        parts: parts.map((b, i) => ({ on: !!d[b.at + 34], ...(voices.name(codes[i]) ? { name: voices.name(codes[i]) } : {}), level: unit(d[at(i, 13)]), pan: (d[at(i, 14)] - 64) / 63, transpose: d[at(i, 21)] - 64, low: d[at(i, 5)], high: d[at(i, 6)], reverb: unit(d[at(i, 18)]) })),
        ...(type && d[r + 38] ? { fx: { reverb: { type, level: unit(Math.max(...parts.map((_, i) => d[at(i, 18)]))) } } } : {}),
        extra: { family: FAMILY, model: id, blocks: Object.fromEntries(F.KIND[KEY].blocks.map((b) => [`${b.base}.${b.i}`, toBase64(d.subarray(b.at, b.at + b.len))])), names: codes.map((c) => voices.name(c) ?? null), match: hashBytes(d.subarray(F.nameLen)) },
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), d = blank(), x = c?.extra?.family === FAMILY ? c.extra : null, name = c?.name ?? (base?.length === d.length ? F.nameOf(KEY)(base) : '');
      if (x?.blocks) {
        const lost = [];
        for (const b of F.KIND[KEY].blocks) { const y = x.blocks[`${b.base}.${b.i}`] && fromBase64(x.blocks[`${b.base}.${b.i}`]); if (y?.length === b.len) d.set(y, b.at); }
        for (const k of Object.keys(x.blocks)) if (/^3[1236]/.test(k) && !F.KIND[KEY].blocks.some((b) => `${b.base}.${b.i}` === k)) lost.push(k);
        if (lost.some((k) => k[1] === '1')) r.dropped.push('Parts beyond the two of this unit');
        if (x.model !== id) { // the two units number their voices apart
          const own = new Map(voices.options().map(([code]) => [voices.name(code), code]));
          parts.forEach((b, i) => { const code = own.get(x.names?.[i]); if (code !== undefined) { d[b.at] = code >> 14; d[b.at + 1] = code >> 7 & 127; d[b.at + 2] = code & 127; } else if (d[b.at + 34]) r.approximated.push(`Voice of part ${i + 1}: choose it again (the two units have different lists)`); });
        }
        if (name) F.setName(KEY)(d, name);
        r.mapped.push('the whole performance');
        return { data: d, report: tidy(r) };
      }
      if (name) F.setName(KEY)(d, name);
      const from = (c?.parts || []).filter(Boolean);
      if (from.length > parts.length) r.dropped.push(`Parts beyond ${parts.length}`);
      from.slice(0, parts.length).forEach((pt, i) => {
        const s = (off, v) => { d[at(i, off)] = clamp(v, 0, 127); };
        s(34, pt.on === false ? 0 : 1); if (pt.level !== undefined) s(13, fromUnit(pt.level)); if (typeof pt.pan === 'number') s(14, clamp(64 + 63 * pt.pan, 1, 127)); if (typeof pt.transpose === 'number') s(21, clamp(64 + pt.transpose, 40, 88));
        if (typeof pt.low === 'number') s(5, pt.low); if (typeof pt.high === 'number') s(6, pt.high); if (pt.reverb !== undefined) s(18, fromUnit(pt.reverb));
      });
      if (from.length) { r.mapped.push(`${Math.min(from.length, parts.length)} part(s): switch, volume, pan, transpose, key range`); r.approximated.push('Part voices left to choose (program numbers of another instrument do not apply)'); }
      if (typeof c?.splitPoint === 'number' && c.keyMode === 'split') { d[14] = 1; d[15] = clamp(c.splitPoint, 0, 127); r.mapped.push('Split point'); }
      if (c?.osc?.length) r.dropped.push('The sound itself: this unit plays its own voices');
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
}
