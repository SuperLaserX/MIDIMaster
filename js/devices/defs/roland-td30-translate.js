// Roland TD-30 drum kits and percussion sets <-> the shared model (core/mainlib/common.js): the 30 sounds of a kit, the 128 notes of a set, as rhythm notes with
// instrument, level, pan and sends. Everything else travels in `extra` for another TD-30.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { clamp } from './translate-helpers.js';
import * as F from './roland-td30-files.js';
import { tdTranslate } from './roland-td3x-translate.js';

const { get, put, upTo, noteAt, INSTS } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), { exact, own, drumNotes, instForNote, instFor, report, kitToCommon, kitFromCommon } = tdTranslate(F);
export { instForNote, kitToCommon, kitFromCommon };

export function percToCommon(d) {
  const notes = upTo(128).flatMap((note) => { const o = noteAt(note), k = get(d, o, 2); return F.isOff(k) ? [] : [{ note, name: INSTS[k], level: d[o + 4] / 127, pan: get(d, o + 5, 1, true) / 15, sends: { chorus: d[o + 7] / 127, reverb: d[o + 8] / 127 } }]; });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, extra: exact('perc', d) };
}
export function percFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'perc', F.PERC); if (mine) { r.mapped.push('the whole percussion set'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === F.PERC ? base : F.makePerc()), notes = drumNotes(c); let named = 0;
  if (c?.name) F.setName(d, c.name);
  if (notes.length) for (const n of upTo(128)) put(d, noteAt(n), F.OFF, 2);
  for (const n of notes) {
    const o = noteAt(n.note), [k, exactly] = instFor(n); if (exactly) named++; put(d, o, k, 2);
    if (num(n.level)) d[o + 4] = clamp(n.level * 127, 0, 127); if (num(n.pan)) put(d, o + 5, clamp(n.pan * 15, -15, 15));
    if (num(n.sends?.chorus)) d[o + 7] = clamp(n.sends.chorus * 127, 0, 127); if (num(n.sends?.reverb)) d[o + 8] = clamp(n.sends.reverb * 127, 0, 127);
  }
  return { data: d, report: report(r, notes.length, named, null) };
}
