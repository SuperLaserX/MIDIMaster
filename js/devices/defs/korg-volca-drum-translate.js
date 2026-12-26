// The volca drum and the Head Library: a kit translates as a drum kit (level, pan and tuning of its six parts); a program
// stays a volca drum program.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as V from './korg-volca-drum-data.js';

const FAMILY = 'korg-volca-drum', { upTo, PARTS, partAt, NAME } = V, s8 = (v) => (v << 24) >> 24, NOTES = [36, 38, 42, 46, 39, 45];
const own = (c, key, good) => { const d = c?.extra?.family === FAMILY && c.extra[key] ? fromBase64(c.extra[key]) : null; return good(d) ? d : null; };
export function kitToCommon(d) {
  const sound = (o) => `${V.SOURCES[d[o] >> 4 & 7] ?? V.SOURCES[0]} ${V.MODS[d[o] >> 2 & 3] ?? V.MODS[0]}`;
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: `${NAME} kit`,
    notes: upTo(PARTS).map((n) => { const o = partAt(n); return { note: NOTES[n], label: `Part ${n + 1}`, name: sound(o), level: Math.max(d[o + 1], d[o + 8]) / 255, pan: s8(d[o + 18]) / 100 }; }),
    extra: { family: FAMILY, kit: toBase64(d), match: hashBytes(d) },
  };
}
export function kitFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'kit', V.isKit); if (mine) { r.mapped.push('the whole kit'); return { data: mine, report: r, choices: [] }; }
  const d = Uint8Array.from(V.isKit(base) ? base : V.initKit()), free = upTo(PARTS), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'); let used = 0;
  const wish = notes.map((n) => { const at = NOTES.indexOf(gmNoteOf([n.name, n.label].filter(Boolean).join(' ')) ?? n.note); if (at < 0 || !free.includes(at)) return -1; free.splice(free.indexOf(at), 1); return at; });
  notes.forEach((n, i) => {
    const at = wish[i] >= 0 ? wish[i] : free.shift(); if (at === undefined) return; used++; const o = partAt(at), top = Math.max(d[o + 1], d[o + 8]);
    if (typeof n.level === 'number') for (const l of [1, 8]) d[o + l] = top ? Math.round(d[o + l] / top * clamp(n.level * 255, 0, 255)) : l === 1 ? clamp(Math.round(n.level * 255), 0, 255) : 0;
    if (typeof n.pan === 'number') d[o + 18] = Math.round(clamp(n.pan * 100, -100, 100)) & 255;
  });
  if (used) r.approximated.push(`level and pan of ${used} drum${used === 1 ? '' : 's'}, one part each`);
  if (notes.length > used) r.dropped.push(`${notes.length - used} more drum${notes.length - used === 1 ? '' : 's'}`);
  r.dropped.push('the sounds: choose Source, Modulation and Envelope of the parts');
  return { data: d, report: tidy(r), choices: [] };
}
export const programToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} program`, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) } });
export function programFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'program', V.isProgram); if (mine) { r.mapped.push('the whole program'); return { data: mine, report: r, choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: Uint8Array.from(V.isProgram(base) ? base : V.initProgram()), report: tidy(r), choices: [] };
}
