// Roland TD-8 drum kits and percussion sets <-> the shared model (core/mainlib/common.js). A kit is its 20 sounds (heads and rims) as rhythm notes, a
// percussion set its 79 notes: instrument, level, pan, ambience as reverb. Everything else travels in `extra` for another TD-8.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as M from './roland-td8-model.js';

const { D, OFF, SOUNDS, upTo } = M, ID = 'roland-td8', NAMES = upTo(OFF).map(M.instName);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const exact = (what, d) => ({ family: ID, model: ID, what, data: toBase64(d), match: hashBytes(d) });
const own = (c, what) => (c?.extra?.family === ID && c.extra.what === what ? fromBase64(c.extra.data) : null);
const panOf = (v) => (v <= 30 ? (v - 15) / 15 : 0), panTo = (v) => clamp(15 + v * 15, 0, 30);
/** The instrument a note stands for when its name says nothing, by the General MIDI drum map: the first of a group. */
const FIRST = Object.fromEntries(D.GROUPS);
const GM = [[[35, 36], 'KICK'], [[37, 38, 39, 40], 'SNARE'], [[41, 43, 45, 47, 48, 50], 'TOM'], [[42, 44, 46], 'HI-HAT'], [[49, 52, 55, 57], 'CRASH'], [[51, 53, 59], 'RIDE']];
export const instForNote = (note) => FIRST[GM.find(([n]) => n.includes(note))?.[1] ?? 'PERC'];
function instOf(n) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(), k = name ? NAMES.findIndex((x) => x.toLowerCase() === name.toLowerCase()) : -1;
  if (k >= 0) return [k, true];
  const near = name ? nearestName(name, NAMES) : -1;
  return [near >= 0 ? near : instForNote(n.note), false];
}
const notesOf = (c) => (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
function report(r, all, named, left) {
  if (!all) { r.dropped.push('no drum notes in the source sound'); return r; }
  if (named) r.mapped.push(`${named} instrument(s) by name`);
  if (all > named) r.approximated.push(`${all - named} instrument(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan and reverb send'); r.dropped.push('pitch, filters and envelopes of single drums');
  if (left) r.dropped.push(left);
  return tidy(r);
}

export function kitToCommon(d) {
  const notes = SOUNDS.flatMap((s) => { const k = M.wide(d, s.at); return k >= OFF ? [] : [{ note: d[s.at + 0x0e], label: s.label, name: NAMES[k], level: d[s.at + 0x10] / 127, pan: panOf(d[M.padAt(s.pad) + 0x26]), sends: { reverb: d[s.at + 0x11] / 127 } }]; });
  return { model: COMMON_MODEL, kind: 'rhythm', name: M.nameOf(d), notes, effects: d[0x10] ? { reverb: { type: 'Room', level: d[9] / 127 } } : {}, extra: exact('kit', d) };
}
/** The sound of the kit a General MIDI note goes to; the others go to the AUX pads, then to rims left over. */
const PLACE = { ...Object.fromEntries(M.PAD_NOTES.map((n, i) => [n, i])), 37: 3, 42: 10, 59: 17 }, SPARE = [18, 19, 3, 5, 7, 9, 11, 13, 15, 17];
export function kitFromCommon(c, base) {
  const r = emptyReport(), size = M.OBJECTS.kit.size, mine = own(c, 'kit');
  if (mine?.length === size) { r.mapped.push('the whole kit'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : M.firstKit()), taken = new Map(), rest = [];
  if (c?.name) M.putName(d, c.name);
  for (const n of notesOf(c)) { const s = PLACE[n.note]; if (s !== undefined && !taken.has(s)) taken.set(s, n); else rest.push(n); }
  for (const s of SPARE) if (rest.length && !taken.has(s)) taken.set(s, rest.shift());
  let named = 0;
  if (taken.size) for (const s of SOUNDS) M.putWide(d, s.at, OFF);
  for (const [i, n] of [...taken].sort((a, b) => b[0] - a[0])) { // the head last: its pan is the pad's
    const s = SOUNDS[i], [k, exactly] = instOf(n); if (exactly) named++;
    M.soundParam(i, '0').set(d, k); d[s.at + 0x0e] = n.note;
    if (num(n.level)) d[s.at + 0x10] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[M.padAt(s.pad) + 0x26] = panTo(n.pan);
    if (num(n.sends?.reverb)) d[s.at + 0x11] = clamp(n.sends.reverb * 127, 0, 127);
  }
  return { data: d, report: report(r, taken.size, named, rest.length ? `${rest.length} more drum note(s): a kit has 20 sounds` : null) };
}
export function percToCommon(d) {
  const notes = upTo(M.HIGH - M.LOW + 1).flatMap((i) => { const note = M.LOW + i, o = M.percAt(note), k = M.wide(d, o); return k >= OFF ? [] : [{ note, name: NAMES[k], level: d[o + 9] / 127, pan: panOf(d[o + 10]), sends: { reverb: d[o + 11] / 127 } }]; });
  return { model: COMMON_MODEL, kind: 'rhythm', name: 'Percussion set', notes, extra: exact('perc', d) };
}
export function percFromCommon(c, base) {
  const r = emptyReport(), size = M.OBJECTS.perc.size, mine = own(c, 'perc');
  if (mine?.length === size) { r.mapped.push('the whole percussion set'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : M.firstPerc()), all = notesOf(c), notes = all.filter((n) => n.note >= M.LOW && n.note <= M.HIGH);
  if (notes.length) for (let n = M.LOW; n <= M.HIGH; n++) M.putWide(d, M.percAt(n), OFF);
  let named = 0;
  for (const n of notes) {
    const [k, exactly] = instOf(n), o = M.percAt(n.note); if (exactly) named++;
    M.putWide(d, o, k);
    if (num(n.level)) d[o + 9] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[o + 10] = panTo(n.pan);
    if (num(n.sends?.reverb)) d[o + 11] = clamp(n.sends.reverb * 127, 0, 127);
  }
  return { data: d, report: report(r, notes.length, named, all.length > notes.length ? `${all.length - notes.length} note(s) outside ${M.noteText(M.LOW)} to ${M.noteText(M.HIGH)}` : null) };
}
