// Yamaha CP4 STAGE and CP40 STAGE performances <-> the shared sound model (core/mainlib/common.js): the parts with volume, pan, transpose and split, the
// reverb. The whole performance goes along for the other of the two units.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes } from './translate-helpers.js';
import { readValue } from './yamaha-motif-format.js';

const FAMILY = 'yamaha-cp4', KEY = 'performance', LAYER = 14, SPLIT = 15, POINT = 16;
const KIND = [[/^(CFX|CF|S6)/, 'ac-piano'], [/^(Electric|CP and)/, 'el-piano'], [/^Clavi/, 'keyboards'], [/^Strings/, 'strings'], [/^Pad/, 'soft-pad'], [/^Synth/, 'hard-lead'], [/^Brass/, 'ac-brass']];

export function cp4Translators({ F, id, parts, effects, voices, blank }) {
  const n = parts.length, at = (i, off) => F.blockAt(KEY, '370000', i).at + off, code = (d, i) => d[at(i, 1)] << 7 | d[at(i, 2)], split = n - 1;
  /** Which parts sound: the main part always, the next with "Layer", the last with "Split" (the CP40 has one part for both). */
  const sounds = (d, i) => !i || (i === 1 && !!d[LAYER]) || (i === split && !!d[SPLIT]);
  return {
    category: (d) => KIND.find(([re]) => re.test(voices.category(code(d, 0)) ?? ''))?.[1] ?? categoryFromName(voices.name(code(d, 0)) ?? '')?.id ?? categoryFromName(F.nameOf(KEY)(d))?.id ?? null,
    toCommon(d) {
      const on = !!d[SPLIT], point = d[POINT], r = F.blockAt(KEY, '360100').at, type = effects.rev.types.get(readValue(d, r, 6))?.name, list = parts.map((_, i) => i);
      return {
        model: COMMON_MODEL, kind: 'performance', name: F.nameOf(KEY)(d), keyMode: on ? 'split' : 'layer', ...(on ? { splitPoint: point } : {}),
        parts: list.map((i) => ({ on: sounds(d, i), ...(voices.name(code(d, i)) ? { name: voices.name(code(d, i)) } : {}), level: unit(d[at(i, 13)]), pan: (d[at(i, 14)] - 64) / 63, transpose: d[at(i, 21)] - 64, low: on && i !== split ? point : 0, high: on && i === split ? point - 1 : 127, reverb: unit(d[at(i, 18)]) })),
        ...(type && d[r + 38] ? { fx: { reverb: { type, level: unit(Math.max(...list.filter((i) => sounds(d, i)).map((i) => d[at(i, 18)]))) } } } : {}),
        extra: { family: FAMILY, model: id, blocks: Object.fromEntries(F.KIND[KEY].blocks.map((b) => [`${b.base}.${b.i}`, toBase64(d.subarray(b.at, b.at + b.len))])), names: list.map((i) => voices.name(code(d, i)) ?? null), match: hashBytes(d.subarray(F.nameLen)) },
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), d = blank(), x = c?.extra?.family === FAMILY ? c.extra : null, name = c?.name ?? (base?.length === d.length ? F.nameOf(KEY)(base) : '');
      if (x?.blocks) {
        for (const b of F.KIND[KEY].blocks) { const y = x.blocks[`${b.base}.${b.i}`] && fromBase64(x.blocks[`${b.base}.${b.i}`]); if (y?.length === b.len) d.set(y, b.at); }
        if (x.model !== id) { // the two units number their voices apart, and the CP40 has one part for layer and split
          const many = x.names?.length ?? 0, from = many === n ? parts.map((_, i) => i) : many > n ? [0, d[SPLIT] ? many - 1 : 1] : [0, 1, 1];
          parts.forEach((_, i) => {
            for (const b of ['370000', '380000', '390000']) { const y = x.blocks[`${b}.${from[i]}`], w = F.blockAt(KEY, b, i); if (y && fromBase64(y).length === w.len) d.set(fromBase64(y), w.at); }
            const v = voices.code(x.names?.[from[i]]); d[at(i, 3)] = i;
            if (v !== undefined) { d[at(i, 1)] = v >> 7; d[at(i, 2)] = v & 127; } else { d[at(i, 1)] = 0; d[at(i, 2)] = 0; if (sounds(d, i)) r.approximated.push(`Voice of ${parts[i]}: choose it again (this unit does not have it)`); }
          });
          const e = F.blockAt(KEY, '360000').at + 29; if (many !== n) d[e] = (d[e] & 1) | (d[e] >> (many > n && d[SPLIT] ? 2 : 1) & 1) << (n > many && d[SPLIT] ? 2 : 1); // the place of the second part's effects
          if (n < many) { if (d[LAYER] && d[SPLIT]) { d[LAYER] = 0; r.dropped.push('The layer part (this unit has one part for layer or split)'); } }
        }
        if (name) F.setName(KEY)(d, name);
        r.mapped.push('the whole performance');
        return { data: d, report: tidy(r) };
      }
      if (name) F.setName(KEY)(d, name);
      const from = (c?.parts || []).filter(Boolean);
      if (from.length > n) r.dropped.push(`Parts beyond ${n}`);
      from.slice(0, n).forEach((pt, i) => {
        const v = voices.code(pt.name); if (v !== undefined) { d[at(i, 1)] = v >> 7; d[at(i, 2)] = v & 127; }
        if (i && pt.on !== false && c.keyMode !== 'split') d[i === 1 ? LAYER : SPLIT] = 1;
        if (pt.level !== undefined) d[at(i, 13)] = clamp(fromUnit(pt.level), 0, 127); if (typeof pt.pan === 'number') d[at(i, 14)] = clamp(64 + 63 * pt.pan, 1, 127); if (typeof pt.transpose === 'number') d[at(i, 21)] = clamp(64 + pt.transpose, 40, 88); if (pt.reverb !== undefined) d[at(i, 18)] = clamp(fromUnit(pt.reverb), 0, 127);
      });
      if (from.length) { r.mapped.push(`${Math.min(from.length, n)} part(s): volume, pan, transpose`); r.approximated.push('Part voices left to choose where this unit has none of that name'); }
      if (typeof c?.splitPoint === 'number' && c.keyMode === 'split') { d[SPLIT] = 1; d[POINT] = clamp(c.splitPoint, 1, 127); r.mapped.push('Split point'); }
      if (c?.osc?.length) r.dropped.push('The sound itself: this unit plays its own voices');
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
}
