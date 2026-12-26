// The V-Drums modules built on the TD-30's program (TD-30, TD-25): kits <-> the shared model (core/mainlib/common.js): the sounds of a kit as rhythm notes with instrument, level, pan
// and sends. Everything else travels in `extra` for another unit of the same kind.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';

/** F = the files module of the unit. With F.noteOf(side) the notes belong to the setup and not to the kit, and so do the pans; F.ACTIVE: the sides it has; F.SPARE: places for other notes; F.place(d, side, k): how it takes an instrument from elsewhere. */
export function tdTranslate(F) {
  const { get, put, upTo, sideAt, noteAt, INSTS, GROUPS, SIDES } = F, FAMILY = F.M.id, num = (v) => typeof v === 'number' && Number.isFinite(v);
  const exact = (what, bytes) => ({ family: FAMILY, model: F.M.id, what, data: toBase64(bytes), match: hashBytes(bytes) });
  const own = (c, what, size) => { const b = c?.extra?.family === FAMILY && c.extra.what === what ? fromBase64(c.extra.data) : null; return b?.length === size ? b : null; };
  const drumNotes = (c) => (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  /** The instrument of a drum note whose name says nothing: by the General MIDI drum map. */
  const GM = [[[35, 36], 'KICK A'], [[37, 38, 39, 40], 'SNARE A'], [[41, 43, 45, 47, 48, 50], 'TOM A'], [[42, 44, 46], 'HI-HAT'], [[49, 57], 'CRASH A'], [[55], 'SPLASH'], [[52], 'CHINA'], [[51, 53, 59], 'RIDE A']];
  const instForNote = (note) => { const g = GM.find(([n]) => n.includes(note))?.[1] ?? 'PERCUSSION'; return GROUPS.find((x) => x.name === g).list[0]; };
  const SOUNDING = INSTS.slice(0, F.OFF), BY_NAME = new Map(SOUNDING.map((n, i) => [n.toLowerCase(), i]).reverse());
  function instFor(n) {
    const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(), k = BY_NAME.get(name.toLowerCase());
    if (k !== undefined) return [k, true];
    const near = name ? nearestName(name, SOUNDING) : -1; return [near >= 0 ? near : instForNote(n.note), false];
  }
  function report(r, all, named, left) {
    if (!all) { r.dropped.push('no drum notes in the source sound'); return tidy(r); }
    if (named) r.mapped.push(`${named} instrument(s) by name`); if (all > named) r.approximated.push(`${all - named} instrument(s) by the nearest name or by their note: listen and choose`);
    r.mapped.push('level, pan and sends'); r.dropped.push('pitch, filters and envelopes of single drums'); if (left) r.dropped.push(left);
    return tidy(r);
  }

  function kitToCommon(d) {
    const notes = upTo(SIDES).flatMap((s) => { const o = sideAt(s), k = F.instOf(d, s), note = F.noteOf ? F.noteOf(s) : d[o + 48]; return F.isOff(k) || note > 127 || (F.ACTIVE && !F.ACTIVE.includes(s)) ? [] : [{ note, label: F.SOUNDS[s], name: INSTS[k], level: d[o + 32] / 127, ...(F.noteOf ? {} : { pan: get(d, o + 33, 1, true) / 15 }), sends: { reverb: d[o + 42] / 127 } }]; });
    return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: d[64] ? { reverb: { type: 'Room', level: d[71] / 127 } } : {}, extra: exact('kit', F.bytesOf(d)) };
  }
  const PLACE = { ...Object.fromEntries(F.NOTES.map((n, i) => [n, i])), 42: 12, 46: 13 }, SPARE = F.SPARE ?? [22, 24, 26, 28, 23, 25, 27, 29, 7, 11]; // where a note goes, then the AUX pads and two rims
  function kitFromCommon(c, base) {
    const r = emptyReport(), mine = own(c, 'kit', F.KIT_FILE); if (mine) { r.mapped.push('the whole kit'); return { data: F.kitOf(mine), report: r }; }
    const d = Uint8Array.from(base?.length === F.KIT ? base : F.makeKit()), taken = new Map(), rest = [];
    if (c?.name) F.setName(d, c.name);
    for (const n of drumNotes(c)) { const s = PLACE[n.note]; if (s !== undefined && !taken.has(s)) taken.set(s, n); else rest.push(n); }
    for (const s of SPARE) if (rest.length && !taken.has(s)) taken.set(s, rest.shift());
    let named = 0;
    if (taken.size) for (const s of F.ACTIVE ?? upTo(SIDES)) {
      const n = taken.get(s); if (!n) { F.setInst(d, s, F.OFF); continue; }
      const o = sideAt(s), [k, exactly] = instFor(n); if (exactly) named++;
      (F.place ?? F.setInst)(d, s, k); if (!F.noteOf) d[o + 48] = n.note;
      if (num(n.level)) d[o + 32] = clamp(n.level * 127, 0, 127); if (num(n.pan) && !F.noteOf) put(d, o + 33, clamp(n.pan * 15, -15, 15)); if (num(n.sends?.reverb)) d[o + 42] = clamp(n.sends.reverb * 127, 0, 127);
    }
    return { data: d, report: report(r, taken.size, named, rest.length ? `${rest.length} more drum note(s): a kit has ${F.ACTIVE?.length ?? SIDES} sounds` : null) };
  }
  return { exact, own, drumNotes, instForNote, instFor, report, kitToCommon, kitFromCommon };
}
