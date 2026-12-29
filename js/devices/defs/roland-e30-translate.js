// Roland E-30 User Programs <-> the shared model of the Head Library (core/mainlib/common.js). A program is a performance of the unit's own
// 128 tones: Upper, Lower and Manual Bass go over by the names of their tones. Its own bytes travel with it and come back whole.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { PARTS, REVERBS, SIZE, TONES, initProgram, nameOf } from './roland-e30-data.js';

const FAMILY = 'roland-e30', PLAYED = PARTS.filter((p) => p.tone !== undefined), num = (v) => typeof v === 'number' && Number.isFinite(v), signed = (v) => (v > 127 ? v - 256 : v);

export function programToCommon(d) {
  const shift = d[0x4f] & 1 ? (d[0x4b] >> 3 > 15 ? (d[0x4b] >> 3) - 32 : d[0x4b] >> 3) : 0, on = PLAYED.filter((p) => d[p.vol] & 128), type = REVERBS[(d[0x4d] >> 3) & 7];
  const parts = on.map((p) => ({ on: true, bank: 0, program: d[p.tone] & 127, name: TONES[d[p.tone] & 127], low: d[p.keys], high: d[p.keys + 1], level: (d[p.vol] & 127) / 100, transpose: shift + signed(d[p.keys + 2]) }));
  return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: parts.length > 1 ? 'layer' : 'single', parts, effects: d[0x4f] & 0x20 ? { reverb: { type } } : {}, extra: { family: FAMILY, program: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) } };
}

export function programFromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.program) { const d = fromBase64(x.program); if (d.length === SIZE) { r.mapped.push('every setting'); return { data: d, report: r }; } }
  const d = initProgram(), all = (c?.parts || []).filter((p) => p && p.on !== false), used = all.filter((p) => !p.drum).slice(0, PLAYED.length);
  if (all.length > used.length) r.dropped.push(`${all.length - used.length} part(s): the E-30 has Upper, Lower and Manual Bass`);
  if (!used.length) r.dropped.push('The sound itself: the unit plays only its own tones');
  let found = 0; for (const p of PLAYED) d[p.vol] &= 127;
  used.forEach((p, i) => {
    const q = PLAYED[i], n = p.name ? nearestName(p.name, TONES) : -1; if (n >= 0) { d[q.tone] = n; found++; }
    d[q.vol] = 128 | (num(p.level) ? clamp(p.level * 100, 0, 100) : 90);
    if (num(p.low)) d[q.keys] = clamp(p.low, 12, 120); if (num(p.high)) d[q.keys + 1] = clamp(p.high, 12, 120); if (num(p.transpose)) d[q.keys + 2] = clamp(p.transpose, -96, 96) & 255;
  });
  if (!used.length) d[PLAYED[0].vol] |= 128;
  if (used.length) { r.mapped.push('Parts: volume'); r.approximated.push('Key ranges and transpose count only for notes over MIDI'); if (found) r.approximated.push(`Tones: ${found} with the nearest name`); if (found < used.length) r.dropped.push(`Tones of ${used.length - found} part(s): no name to go by`); }
  const rev = c?.effects?.reverb; d[0x4f] &= ~0x20;
  if (rev?.type) { const v = Math.max(0, nearestName(rev.type, REVERBS)); d[0x4d] = (d[0x4d] & 0xc7) | (v << 3); d[0x4f] |= 0x20; r.approximated.push(`${rev.type} -> ${REVERBS[v]}`); }
  return { data: d, report: tidy(r) };
}
