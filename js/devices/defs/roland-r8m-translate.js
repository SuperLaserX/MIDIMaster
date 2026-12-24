// Roland R-8M patches <-> the shared model (core/mainlib/common.js): a rhythm of the notes that have an instrument,
// with level, pitch and pan. Feel patches only go back into an R-8M.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { kindWord } from './roland-r8-data.js';
import * as D from './roland-r8m-data.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FAMILY = 'roland-r8m';
// a drum the unit has no instrument for sounds on the nearest kind
const NEAR = { 35: 36, 40: 38, 37: 38, 39: 38, 43: 41, 47: 45, 48: 50, 57: 49, 59: 51, 55: 49, 52: 49, 53: 51, 61: 60, 63: 62, 65: 66, 68: 67, 74: 73, 72: 71, 79: 78, 80: 81, 76: 77, 58: 54 };
const KINDS = D.INSTS.map((n) => gmNoteOf(kindWord(n)));
const pitchOf = (d, o) => { const v = (d[o] & 127) | ((d[o + 1] & 127) << 7); return v > 8191 ? v - 16384 : v; };

export const patchTranslators = {
  toCommon(d) {
    const notes = D.upTo(D.NOTES).map((i) => [D.FIRST_NOTE + i, D.noteAt(D.FIRST_NOTE + i)]).filter(([, o]) => d[o] > 0).map(([note, o]) => {
      const p = pitchOf(d, o + 2), out = d[o + 7], coarse = Math.trunc(p / 10), name = d[o] === 1 ? D.INSTS[d[o + 1]] ?? '' : '';
      return { note, label: D.instLabel(d[o], d[o + 1]), name: [kindWord(name), name].filter(Boolean).join(' '), level: d[o + 8] / 15, pan: out < 7 ? (out - 3) / 3 : 0, coarse, fine: (p - coarse * 10) * 10 };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: D.getName(d), notes, extra: { family: FAMILY, model: 'roland-r8m', patch: toBase64(d.slice(0, D.SIZE.patch)), match: hashBytes(d) } };
  },
  fromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (own?.length === D.SIZE.patch) { r.mapped.push('the whole patch'); return { data: D.clean('patch', own), report: r, choices: [] }; }
    let d = Uint8Array.from(base?.length === D.SIZE.patch ? base : D.init('patch'));
    if (c?.name) d = D.setName(d, c.name);
    let used = 0, lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const kind = gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note;
      let i = KINDS.indexOf(kind);
      if (i < 0) i = KINDS.indexOf(NEAR[kind]);
      if (i < 0 || n.note < D.FIRST_NOTE || n.note >= D.FIRST_NOTE + D.NOTES) { lost++; continue; }
      const o = D.noteAt(n.note), p = clamp((n.coarse || 0) * 10 + (n.fine || 0) / 10, -480, 480);
      used++;
      d[o] = 1; d[o + 1] = i; d[o + 2] = p & 127; d[o + 3] = (p >> 7) & 127;
      d[o + 7] = num(n.pan) ? clamp(3 + 3 * n.pan, 0, 6) : 3;
      d[o + 8] = num(n.level) ? clamp(n.level * 15, 0, 15) : 15;
    }
    if (used) r.approximated.push(`${used} note${used === 1 ? '' : 's'}: the nearest internal instrument, with level, pitch and pan`);
    if (lost) r.dropped.push(`${lost} drum${lost === 1 ? '' : 's'} with no instrument of its kind here, or outside notes 21 to 108`);
    if (!used && !lost) r.dropped.push('No drums in the source: the R-8M plays only its own instruments');
    return { data: D.clean('patch', d), report: tidy(r), choices: [] };
  },
};

/** Feel patches: kept whole, for an R-8M only. */
export const feelTranslators = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'setup', name: 'R-8M Feel patch', extra: { family: `${FAMILY}-feel`, model: 'roland-r8m', memory: toBase64(d.slice(0, D.SIZE.feel)), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-feel` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === D.SIZE.feel) { r.mapped.push('all of it'); return { data: D.clean('feel', d), report: r }; }
    r.dropped.push('Only Feel patches of an R-8M fit here.');
    return { data: Uint8Array.from(base?.length === D.SIZE.feel ? base : D.init('feel')), report: r };
  },
};
