// Roland TD-15 and TD-11 kits <-> the shared model (core/mainlib/common.js): the 20 sounds of a kit as rhythm notes with instrument, level, pan and ambience as
// reverb. Everything else travels in `extra` for the same model; between a TD-15 and a TD-11 the instruments go by name and the rest of the bytes stays.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './roland-td15-files.js';

const { get, put, padAt, PADS, upTo, MODELS } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), FAMILY = 'roland-td15';
const GM = [[[35, 36], 'KICK'], [[37, 38, 39, 40], 'SNARE'], [[41, 43, 45, 47, 48, 50], 'TOM'], [[42, 44, 46], 'HIHAT'], [[49, 52, 55, 57], 'CRASH'], [[51, 53, 59], 'RIDE']];
export const instForNote = (m, note) => { const g = GM.find(([n]) => n.includes(note))?.[1] ?? 'PERC'; return m.inst.groups.find(([n]) => n.startsWith(g))[1]; };
function instByName(m, text) {
  const list = F.instNames(m).slice(0, F.OFF(m)), name = String(text || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(); if (!name) return [-1, false];
  const k = list.findIndex((x) => x.toLowerCase() === name.toLowerCase()); return k >= 0 ? [k, true] : [nearestName(name, list), false];
}
const instFor = (m, n) => { const [k, exact] = instByName(m, n.name || n.sound || n.wave || n.label); return k >= 0 ? [k, exact] : [instForNote(m, n.note), false]; };

export const toCommon = (m) => (d) => {
  const names = F.instNames(m), room = d[0x20], notes = upTo(PADS).flatMap((p) => { const o = padAt(p), k = F.instOf(d, p), note = get(d, o + 16, 2); return k >= F.OFF(m) || note > 127 ? [] : [{ note, label: F.PLACES[p], name: names[k], level: d[o] / 100, pan: get(d, o + 10, 1, true) / 15, sends: { reverb: d[o + 1] / 100 } }]; });
  const bytes = F.bytesOf(d); return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, effects: room ? { reverb: { type: 'Room', level: d[0x25] / 100 } } : {}, extra: { family: FAMILY, model: m.id, what: 'kit', data: toBase64(bytes), match: hashBytes(bytes) } };
};
const PLACE = { ...Object.fromEntries(F.NOTES.map((n, i) => [n, i])), 35: 0, 42: 10, 41: 8, 39: 18 }, SPARE = [18, 19, 2, 4, 6, 8, 12, 14, 17]; // where a note goes, then the AUX pads and rims left over
/** A kit of the other unit: the same bytes, its instruments by name. */
function across(from, m, bytes, r) {
  const d = F.kitOf(bytes), src = F.kitOf(bytes), names = F.instNames(from); let named = 0, near = 0;
  for (const p of upTo(PADS)) { const k = F.instOf(src, p); if (k >= F.OFF(from)) { F.setInst(d, p, m, F.OFF(m)); continue; } const [x, exact] = instByName(m, names[k]); if (exact) named++; else near++; F.setInst(d, p, m, x >= 0 ? x : instForNote(m, get(src, padAt(p) + 16, 2))); }
  r.mapped.push(`all values of the ${from.name} kit`, `${named} instrument(s) by name`); if (near) r.approximated.push(`${near} instrument(s) by the nearest name: listen and choose`); return d;
}
export const fromCommon = (m) => (c, base) => {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null, from = MODELS[c?.extra?.model];
  if (mine?.length === F.KIT_FILE && from === m) { r.mapped.push('the whole kit'); return { data: F.kitOf(mine), report: r }; }
  if (mine?.length === F.KIT_FILE && from) return { data: across(from, m, mine, r), report: tidy(r) };
  const d = Uint8Array.from(base?.length === F.KIT ? base : F.makeKit(m)), taken = new Map(), rest = [], notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  if (c?.name) F.setKitName(d, c.name);
  for (const n of notes) { const p = PLACE[n.note]; if (p !== undefined && !taken.has(p)) taken.set(p, n); else rest.push(n); }
  for (const p of SPARE) if (rest.length && !taken.has(p)) taken.set(p, rest.shift());
  let named = 0;
  if (taken.size) for (const p of upTo(PADS)) F.setInst(d, p, m, F.OFF(m));
  for (const [p, n] of taken) {
    const o = padAt(p), [k, exact] = instFor(m, n); if (exact) named++;
    F.setInst(d, p, m, k); put(d, o + 16, n.note, 2);
    if (num(n.level)) d[o] = clamp(n.level * 100, 0, 100); if (num(n.pan)) put(d, o + 10, clamp(n.pan * 15, -15, 15)); if (num(n.sends?.reverb)) d[o + 1] = clamp(n.sends.reverb * 100, 0, 100);
  }
  if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  if (named) r.mapped.push(`${named} instrument(s) by name`); if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan and reverb send'); r.dropped.push('pitch, filters and envelopes of single drums'); if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a kit has 20 sounds`);
  return { data: d, report: tidy(r) };
};
