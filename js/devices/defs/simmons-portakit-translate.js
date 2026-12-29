// Simmons Portakit kits <-> the shared model (core/mainlib/common.js): the note each pad plays. The unit makes no sound, so from another
// kit only its notes come over: each pad takes the note of its drum. Sequences travel between Portakits only.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as F from './simmons-portakit-format.js';
import { PAD_NAMES } from './simmons-portakit-params.js';

const FAMILY = 'simmons-portakit', num = (v) => typeof v === 'number' && Number.isFinite(v);
/** For each pad the General MIDI notes of its drum, the nearest first. */
const GM = [[57, 49], [54, 70], [60, 61], [36, 35], [56, 76], [39], [37], [48, 50], [38, 40], [43, 41], [45, 47], [46], [42, 44], [49, 55, 52]];
const whole = (what, d) => ({ family: FAMILY, model: FAMILY, what, data: toBase64(d), match: hashBytes(d) });
const mine = (c, what) => (c?.extra?.family === FAMILY && c.extra.what === what ? fromBase64(c.extra.data) : null);

export function kitToCommon(d) {
  const notes = []; for (let p = 0; p < F.PADS; p++) { const note = d[F.at('note', p)]; if (d[F.at('mode', p)] !== F.MODE.sequence && !notes.some((n) => n.note === note)) notes.push({ note, label: PAD_NAMES[p], name: PAD_NAMES[p] }); }
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, extra: whole('kit', d) };
}
export function kitFromCommon(c, base) {
  const r = emptyReport(), own = mine(c, 'kit'); if (own?.length === F.KIT) { r.mapped.push('the whole kit'); return { data: F.tidyKit(own), report: r }; }
  const d = Uint8Array.from(base?.length === F.KIT ? base : F.initKit()), have = new Set((c?.notes ?? []).map((n) => n?.note).filter((n) => num(n) && n >= 0 && n <= 127)); let n = 0;
  if (c?.name) F.setName(d, c.name); const missing = [];
  for (let p = 0; p < F.PADS; p++) { const note = GM[p].find((x) => have.has(x)); if (note === undefined) { missing.push(PAD_NAMES[p]); continue; } d[F.at('note', p)] = note; d[F.at('mode', p)] = F.MODE.note; n++; }
  if (n) r.mapped.push(`the notes of ${n} pads`); if (n && missing.length) r.approximated.push(`pads without a matching note stay as they are: ${missing.join(', ')}`);
  r.dropped.push(n ? 'the sounds (the Portakit has none of its own)' : 'no drum notes for its pads in the source sound');
  return { data: F.tidyKit(d), report: tidy(r) };
}
export const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: F.nameOf(d), extra: whole('sequence', d) });
export function seqFromCommon(c, base) {
  const r = emptyReport(), own = mine(c, 'sequence'); if (own?.length >= F.HEAD) { r.mapped.push('the whole sequence'); return { data: Uint8Array.from(own), report: r }; }
  r.dropped.push('sequences of another model (use a MIDI file on the Sequence page)'); return { data: Uint8Array.from(base?.length >= F.HEAD ? base : F.initSeq()), report: tidy(r) };
}
