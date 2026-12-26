// Roland SPD-30 kits <-> the shared model (core/mainlib/common.js): the pads (layer A) and the external pads (head and rim) as rhythm notes with instrument, level, pan and
// tuning. Everything else travels in `extra` for another SPD-30.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './roland-spd30-files.js';

const { get, put, upTo, first, N } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), FAMILY = 'roland-spd30', HITS = N.HITS;
/** The unit's group for a note of General MIDI drums, when the sound has no name to go by. */
const GM = [[[35, 36], 'KIK'], [[37, 38, 39, 40], 'SNR'], [[41, 43, 45, 47, 48, 50], 'TOM'], [[42, 44, 46], 'HH'], [[49, 52, 55, 57], 'CYM'], [[51, 53, 59], 'RD']];
export const instForNote = (note) => first(GM.find(([n]) => n.includes(note))?.[1] ?? 'PC1');
const LIST = F.INSTS.flatMap((l, g) => (g === F.OFF ? [] : l.map((t, i) => [(g << 8) | i, t]))), NAMES = LIST.map(([, t]) => t);
function instFor(n) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(); if (!name) return [instForNote(n.note), false];
  const k = NAMES.findIndex((x) => x.toLowerCase() === name.toLowerCase()); if (k >= 0) return [LIST[k][0], true];
  const near = nearestName(name, NAMES); return [near >= 0 ? LIST[near][0] : instForNote(n.note), false];
}
const at = (h) => F.layerAt(HITS[h][2], HITS[h][3]);
export const toCommon = (d) => {
  const notes = upTo(HITS.length).flatMap((h) => { const o = at(h), k = F.instOf(d, HITS[h][2], HITS[h][3]), note = d[o + 14], tune = get(d, o + 4, 2) - 2400; return k >> 8 === F.OFF || note > 127 ? [] : [{ note, label: HITS[h][0], name: F.instName(k), level: d[o + 2] / 100, pan: (d[o + 3] - 15) / 15, coarse: Math.trunc(tune / 100), fine: tune % 100 }]; });
  const bytes = F.bytesOf(d); return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: {}, extra: { family: FAMILY, model: F.M.id, what: 'kit', data: toBase64(bytes), match: hashBytes(bytes) } };
};
// a drum kit: its main sounds on the eight pads, the rest on the external ones; hand drums on the notes of a new kit
const PLACE = { 36: 4, 38: 5, 42: 6, 46: 7, 49: 3, 48: 0, 45: 1, 41: 2, 35: 8, 37: 9, 40: 10, 39: 11, 44: 12, 54: 13, 51: 14, 53: 15 }, HAND = new Map(HITS.map((x, h) => [x[4], h]));
export const fromCommon = (c, base) => {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (mine?.length === F.KIT_SIZE) { r.mapped.push('the whole kit'); return { data: F.kitOf(mine), report: r }; }
  const d = Uint8Array.from(base?.length === F.KIT ? base : F.makeKit()), taken = new Map(), rest = [], notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  if (c?.name) F.setName(d, c.name);
  if (!notes.length) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  const drums = notes.some((n) => n.note === 36 || n.note === 38);
  for (const n of notes) { const h = drums ? PLACE[n.note] : HAND.get(n.note); if (h !== undefined && !taken.has(h)) taken.set(h, n); else rest.push(n); }
  for (const h of upTo(HITS.length)) if (rest.length && !taken.has(h)) taken.set(h, rest.shift());
  for (const p of upTo(F.PADS)) { for (const l of [0, 1]) { F.setInst(d, p, l, first('OFF')); d[F.layerAt(p, l) + 12] = 0; } d[F.padAt(p)] = 0; }
  let named = 0;
  for (const [h, n] of taken) {
    const o = at(h), [k, exact] = instFor(n); if (exact) named++; F.setInst(d, HITS[h][2], HITS[h][3], k); d[o + 14] = n.note; put(d, o + 4, 2400 + clamp((n.coarse || 0) * 100 + (n.fine || 0), -2400, 2400), 2);
    if (num(n.level)) d[o + 2] = clamp(n.level * 100, 0, 100); if (num(n.pan)) d[o + 3] = 15 + clamp(n.pan * 15, -15, 15);
  }
  if (named) r.mapped.push(`${named} instrument(s) by name`); if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan and tuning'); r.dropped.push('filters and envelopes of single drums, reverb of single drums'); if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a kit has 16 sounds`);
  return { data: d, report: tidy(r) };
};
