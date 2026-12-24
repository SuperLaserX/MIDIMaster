// Kawai R-100 sounds <-> the shared model (core/mainlib/common.js): a rhythm of its 24 samples with level, tune and pan.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { INST, initSounds, upTo } from './kawai-r100-model.js';

const FAMILY = 'kawai-r100', num = (v) => typeof v === 'number' && Number.isFinite(v), SIZE = INST.length * 4;
const kindOf = (name, note) => gmNoteOf(name) ?? note;
const KINDS = INST.map(([s, name, note]) => ({ TOMH: 50, TOMM: 47, TOML: 45, HHCL: 42, HHOP: 46, CONG: 64, TMBL: 66, AGOG: 68, SHAK: 70 }[s] ?? kindOf(name, note)));
const NEAR = { 35: 36, 37: 40, 41: 45, 43: 45, 44: 42, 48: 50, 53: 51, 55: 49, 57: 49, 59: 51, 60: 64, 61: 64, 62: 64, 63: 64, 65: 66, 67: 68, 69: 70, 82: 70 };

export function toCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: 'R-100 sounds',
    notes: INST.map(([label, name, note], i) => ({ note, label, name, level: d[4 * i] / 15, pan: clamp1((d[4 * i + 3] - 8) / 7), coarse: d[4 * i + 2] - 8, fine: 0 })),
    extra: { family: FAMILY, model: FAMILY, sounds: toBase64(d.slice(0, SIZE)), match: hashBytes(d) },
  };
}
const clamp1 = (v) => Math.max(-1, Math.min(1, v));

export function fromCommon(c, base) {
  const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE ? base : initSounds()), own = c?.extra?.family === FAMILY && c.extra.sounds ? fromBase64(c.extra.sounds) : null;
  if (own?.length === SIZE) { r.mapped.push('all 24 instruments'); return { data: own, report: r, choices: [] }; }
  const free = new Set(upTo(INST.length)); let lost = 0;
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const kind = kindOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, ''), n.note), i = [...free].find((k) => KINDS[k] === kind) ?? [...free].find((k) => KINDS[k] === NEAR[kind]);
    if (i === undefined) { lost++; continue; }
    free.delete(i);
    if (num(n.level)) d[4 * i] = clamp(n.level * 15, 0, 15);
    if (num(n.coarse)) d[4 * i + 2] = clamp(8 + n.coarse + (n.fine || 0) / 100, 0, 15);
    if (num(n.pan)) d[4 * i + 3] = clamp(8 + 7 * n.pan, 1, 15);
  }
  const used = INST.length - free.size;
  if (used) r.approximated.push(`${used} instrument${used === 1 ? '' : 's'}: level, tune and pan on the nearest sample`);
  if (lost) r.dropped.push(`${lost} drum${lost === 1 ? '' : 's'} with no sample here`);
  if (!used && !lost) r.dropped.push('No drums in the source: the R-100 plays only its own samples');
  return { data: d, report: tidy(r), choices: [] };
}

/** The key map and the memory only go back into an R-100. */
export const native = (what, name, init, ok, missing) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d && ok(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push(missing);
    return { data: Uint8Array.from(base?.length ? base : init()), report: r };
  },
});
