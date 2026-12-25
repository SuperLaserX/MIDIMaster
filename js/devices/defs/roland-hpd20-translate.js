// Roland HPD-20 kits <-> the shared model (core/mainlib/common.js): the 17 sounds of a kit (layer A) as rhythm notes with instrument, level, pan, tuning and
// ambience as reverb. Everything else travels in `extra` for another HPD-20.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './roland-hpd20-files.js';

const { get, put, padAt, PADS, upTo, INST, OFF, USER } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), FAMILY = 'roland-hpd20';
/** The unit's group for a note of General MIDI drums, when the sound has no name to go by. */
const GM = [[[35], 'KICK 1'], [[36], 'KICK 1'], [[37, 38, 39, 40], 'SNARE 1'], [[41, 43, 45, 47, 48, 50], 'TOM 1'], [[42, 44, 46], 'HI-HAT 1'], [[49, 52, 55, 57, 51, 53, 59], 'CYMBALS 1'], [[60, 61, 62, 63, 64], 'LATIN 1']];
export const instForNote = (note) => F.firstOf(GM.find(([n]) => n.includes(note))?.[1] ?? 'LATIN 2');
const LIST = INST.names.slice(0, OFF);
function instFor(n) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(); if (!name) return [instForNote(n.note), false];
  const k = LIST.findIndex((x) => x.toLowerCase() === name.toLowerCase()); if (k >= 0) return [k, true];
  const near = nearestName(name, LIST); return [near >= 0 ? near : instForNote(n.note), false];
}
const nameOf = (k) => (k < OFF ? INST.names[k] : `User ${k - USER + 1}`);
export const toCommon = (d) => {
  const notes = upTo(PADS).flatMap((p) => { const o = padAt(p), k = F.instOf(d, p), note = get(d, o + 0x20, 2), tune = get(d, o + 12, 2, true); return k === OFF || note > 127 ? [] : [{ note, label: F.PLACES[p], name: nameOf(k), level: d[o] / 100, pan: get(d, o + 0x12, 1, true) / 15, coarse: Math.trunc(tune / 100), fine: tune % 100, sends: { reverb: d[o + 2] / 100 } }]; });
  const bytes = F.bytesOf(d); return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, effects: d[0xa0] ? { reverb: { type: 'Room', level: d[0xa5] / 100 } } : {}, extra: { family: FAMILY, model: F.M.id, what: 'kit', data: toBase64(bytes), match: hashBytes(bytes) } };
};
// drums first on the big pads, the rest on the small ones, then the trigger inputs
const PLACE = { 36: 0, 38: 1, 42: 2, 46: 3, 49: 4, 41: 5, 45: 6, 48: 7, 50: 8, 51: 9, 37: 10, 39: 11, 54: 12, 44: 16, 35: 14, 40: 15 }, HAND = new Map(F.NOTES.map((n, p) => [n, p])), ORDER = upTo(PADS).filter((p) => p !== F.DBEAM).concat(F.DBEAM);
export const fromCommon = (c, base) => {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (mine?.length === F.KIT_FILE) { r.mapped.push('the whole kit'); return { data: F.kitOf(mine), report: r }; }
  const d = Uint8Array.from(base?.length === F.KIT ? base : F.makeKit()), taken = new Map(), rest = [], notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  if (c?.name) F.setKitName(d, c.name);
  if (!notes.length) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  const where = notes.some((n) => PLACE[n.note] === 0 || PLACE[n.note] === 1) ? (n) => PLACE[n] : (n) => HAND.get(n); // a drum kit, or hand drums on the notes of the unit's own plain kit
  for (const n of notes) { const p = where(n.note); if (p !== undefined && !taken.has(p)) taken.set(p, n); else rest.push(n); }
  for (const p of ORDER) if (rest.length && !taken.has(p)) taken.set(p, rest.shift());
  let named = 0; for (const p of upTo(PADS)) { F.setInst(d, p, 0, OFF); F.setInst(d, p, 1, OFF); d[padAt(p) + 0x2b] = 0; }
  for (const [p, n] of taken) {
    const o = padAt(p), [k, exact] = instFor(n); if (exact) named++; F.setInst(d, p, 0, k); put(d, o + 0x20, n.note, 2); put(d, o + 12, clamp((n.coarse || 0) * 100 + (n.fine || 0), -2400, 2400), 2);
    if (num(n.level)) d[o] = clamp(n.level * 100, 0, 100); if (num(n.pan)) put(d, o + 0x12, clamp(n.pan * 15, -15, 15)); if (num(n.sends?.reverb)) d[o + 2] = clamp(n.sends.reverb * 100, 0, 100);
  }
  if (named) r.mapped.push(`${named} instrument(s) by name`); if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan, tuning and reverb send'); r.dropped.push('filters and envelopes of single drums'); if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a kit has 17 sounds`);
  return { data: d, report: tidy(r) };
};
