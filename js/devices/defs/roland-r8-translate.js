// Roland R-8 / R-8 MkII sounds <-> the shared model (core/mainlib/common.js): a rhythm of the instruments that have a
// NOTE NUMBER, with level, pitch and pan. Pads and Feel patches only go back into the same model of unit.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { LAYOUT, init, clean, copyNames, instCode, instName, kindWord, upTo } from './roland-r8-data.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const NEAR = { 35: 36, 40: 38, 37: 38, 39: 38, 43: 41, 47: 45, 48: 50, 57: 49, 59: 51, 55: 49, 52: 49, 53: 51, 61: 60, 63: 62, 65: 66, 68: 67, 74: 73, 72: 71, 79: 78, 80: 81, 76: 77, 58: 54 };
const pitchOf = (d, o) => ((d[o] & 15) | ((d[o + 1] & 15) << 4) | ((d[o + 2] & 1) << 8)) * (d[o + 3] & 1 ? -1 : 1);

/** { toCommon, fromCommon } for the Instruments object of a model (data.js MODELS entry). */
export function soundTranslators(m) {
  const family = `roland-r8-${m.key}`, L = LAYOUT(m).sounds, [, lv, , nt] = L.segs;
  const kinds = m.names.map((n) => gmNoteOf(kindWord(n)));
  function toCommon(d) {
    const copies = copyNames(m, d);
    const notes = upTo(m.insts).filter((n) => d[nt.at + 2 * n + 1] & 1).map((n) => {
      const p = pitchOf(d, 10 * n), out = d[10 * n + 7], coarse = Math.trunc(p / 10);
      return { note: d[nt.at + 2 * n] & 127, label: instCode(m, n), name: [kindWord(instName(m, n, copies)), instName(m, n, copies)].filter(Boolean).join(' '), level: d[lv.at + n] / 15, pan: out < 7 ? (out - 3) / 3 : 0, coarse, fine: (p - coarse * 10) * 10 };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: `${m.name} instruments`, notes, extra: { family, model: m.id, sounds: toBase64(d.slice(0, L.size)), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === family && c.extra.sounds ? fromBase64(c.extra.sounds) : null;
    if (own?.length === L.size) { r.mapped.push(`all ${m.insts} instruments`); return { data: clean(m, 'sounds', own), report: r, choices: [] }; }
    const d = Uint8Array.from(base?.length === L.size ? base : init(m, 'sounds')), free = new Set(upTo(m.internal));
    let used = 0, lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const kind = gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note;
      const i = [...free].find((k) => kinds[k] === kind) ?? [...free].find((k) => kinds[k] === NEAR[kind]);
      if (i === undefined) { lost++; continue; }
      free.delete(i); used++;
      if (num(n.level)) d[lv.at + i] = clamp(n.level * 15, 0, 15);
      if (num(n.coarse) || num(n.fine)) { const p = clamp((n.coarse || 0) * 10 + (n.fine || 0) / 10, -480, 480), a = Math.abs(p); d[10 * i] = a & 15; d[10 * i + 1] = (a >> 4) & 15; d[10 * i + 2] = a >> 8; d[10 * i + 3] = p < 0 ? 1 : 0; }
      if (num(n.pan) && d[10 * i + 7] < 7) d[10 * i + 7] = clamp(3 + 3 * n.pan, 0, 6);
      d[nt.at + 2 * i] = n.note & 127; d[nt.at + 2 * i + 1] = 1;
    }
    if (used) r.approximated.push(`${used} instrument${used === 1 ? '' : 's'}: level, pitch, pan and note number on the nearest instrument`);
    if (lost) r.dropped.push(`${lost} drum${lost === 1 ? '' : 's'} with no instrument of its kind here`);
    if (!used && !lost) r.dropped.push(`No drums in the source: the ${m.name} plays only its own instruments`);
    return { data: clean(m, 'sounds', d), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}

/** Pads and Feel patches: kept whole, for the same model of unit only. */
export function nativeTranslators(m, key, what) {
  const family = `roland-r8-${m.key}-${key}`, size = LAYOUT(m)[key].size;
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'setup', name: `${m.name} ${what}`, extra: { family, model: m.id, memory: toBase64(d.slice(0, size)), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === family && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === size) { r.mapped.push('all of it'); return { data: clean(m, key, d), report: r }; }
      r.dropped.push(`Only ${what} of an ${m.name} fit here.`);
      return { data: Uint8Array.from(base?.length === size ? base : init(m, key)), report: r };
    },
  };
}
