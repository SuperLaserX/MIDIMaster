// Roland TD-9 kits <-> the shared model (core/mainlib/common.js): the 20 sounds of a kit as rhythm notes with instrument, level, pan and ambience as reverb.
// Everything else travels in `extra` for another TD-9.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './roland-td9-files.js';

const { get, put, padAt, PADS, upTo, OFF, NAMES } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), FAMILY = 'roland-td9', LIST = NAMES.slice(0, OFF);
const GM = [[[35, 36], 0], [[37, 38, 39, 40], 2], [[41, 43, 45, 47, 48, 50], 4], [[42, 44, 46], 6], [[49, 52, 55, 57], 7], [[51, 53, 59], 9]]; // the unit's group for a note of General MIDI drums
export const instForNote = (note) => F.firstOf(GM.find(([n]) => n.includes(note))?.[1] ?? 11);
function instFor(n) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(); if (!name) return [instForNote(n.note), false];
  const k = LIST.findIndex((x) => x.toLowerCase() === name.toLowerCase()); if (k >= 0) return [k, true];
  const near = nearestName(name, LIST); return [near >= 0 ? near : instForNote(n.note), false];
}
export function toCommon(d) {
  const notes = upTo(PADS).flatMap((p) => { const o = padAt(p), k = F.instOf(d, p), note = get(d, o + 14, 2); return k >= OFF || note > 127 ? [] : [{ note, label: F.PLACES[p], name: NAMES[k], level: d[o] / 100, pan: get(d, o + 11, 1, true) / 15, sends: { reverb: d[o + 1] / 100 } }]; }), bytes = F.bytesOf(d);
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, effects: d[29] ? { reverb: { type: 'Room', level: d[34] / 100 } } : {}, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(bytes), match: hashBytes(bytes) } };
}
const PLACE = { ...Object.fromEntries(F.NOTES.map((n, i) => [n, i])), 35: 0, 42: 10, 41: 8, 39: 18 }, SPARE = [18, 19, 2, 4, 6, 8, 12, 14, 17]; // where a note goes, then the AUX pads and rims left over
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (mine?.length === F.KIT_SIZE) { r.mapped.push('the whole kit'); return { data: F.kitOf(mine), report: r }; }
  const d = Uint8Array.from(base?.length === F.KIT ? base : F.makeKit()), taken = new Map(), rest = [], notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  if (c?.name) F.setKitName(d, c.name);
  for (const n of notes) { const p = PLACE[n.note]; if (p !== undefined && !taken.has(p)) taken.set(p, n); else rest.push(n); }
  for (const p of SPARE) if (rest.length && !taken.has(p)) taken.set(p, rest.shift());
  if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  let named = 0; for (const p of upTo(PADS)) F.setInst(d, p, OFF);
  for (const [p, n] of taken) {
    const o = padAt(p), [k, exact] = instFor(n); if (exact) named++;
    F.setInst(d, p, k); put(d, o + 14, n.note, 2);
    if (num(n.level)) d[o] = clamp(n.level * 100, 0, 100); if (num(n.pan)) put(d, o + 11, clamp(n.pan * 15, -15, 15)); if (num(n.sends?.reverb)) d[o + 1] = clamp(n.sends.reverb * 100, 0, 100);
  }
  if (named) r.mapped.push(`${named} instrument(s) by name`); if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan and reverb send'); r.dropped.push('pitch, filters and envelopes of single drums'); if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a kit has 20 sounds`);
  return { data: d, report: tidy(r) };
}
