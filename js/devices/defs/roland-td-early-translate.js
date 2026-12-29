// Kits of the early Roland drum modules (TD-10, TD-6, TD-5) <-> the shared model (core/mainlib/common.js): the sounds as rhythm notes with instrument, level, pan
// and reverb send. The whole object travels in `extra` for another unit of the same model.
//   tdTranslate({ id, what, size, first() -> data, names: [instrument name...], forNote(note) -> instrument, nameOf, setName | null,
//     places: [{ at, label, note(d) }], byNote: { note: place }, spare: [places that take the other notes], fixed: the notes of the places cannot be set,
//     get(d, i) -> { inst: number | null (OFF), level, pan, send } (0..1, pan -1..1), set(d, i, { inst, note, level, pan, send }), off(d, i), reverb(d) -> 0..1 | null })
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, nearestName, tidy } from './translate-helpers.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined), low = (t) => t.toLowerCase();
export function tdTranslate(T) {
  const exact = (d) => ({ family: T.id, model: T.id, what: T.what, data: toBase64(d), match: hashBytes(d) });
  function toCommon(d) {
    const notes = T.places.flatMap((p, i) => { const x = T.get(d, i); return x.inst === null ? [] : [{ note: p.note(d), label: p.label, name: T.names[x.inst], level: x.level, pan: x.pan, sends: { reverb: x.send } }]; });
    const level = T.reverb?.(d) ?? null;
    return { model: COMMON_MODEL, kind: 'rhythm', name: T.nameOf(d), notes, ...(level === null ? {} : { effects: { reverb: { type: 'Room', level } } }), extra: exact(d) };
  }
  function instOf(n) {
    const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(), k = name ? T.names.findIndex((x) => low(x) === low(name)) : -1;
    if (k >= 0) return [k, true];
    const near = name ? nearestName(name, T.names) : -1; return [near >= 0 ? near : T.forNote(n.note), false];
  }
  function fromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === T.id && c.extra.what === T.what ? fromBase64(c.extra.data) : null;
    if (mine?.length === T.size) { r.mapped.push(`the whole ${T.what}`); return { data: mine, report: r }; }
    const d = Uint8Array.from(base?.length === T.size ? base : T.first()), taken = new Map(), rest = [];
    if (c?.name && T.setName) T.setName(d, c.name);
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note) !== undefined && x.note >= 0 && x.note < 128)) { const s = T.byNote[n.note]; if (s !== undefined && !taken.has(s)) taken.set(s, n); else rest.push(n); }
    for (const s of T.spare) if (rest.length && !taken.has(s)) taken.set(s, rest.shift());
    let named = 0;
    if (taken.size) T.places.forEach((_, i) => T.off(d, i));
    for (const [i, n] of [...taken].sort((a, b) => b[0] - a[0])) { // the head of a pad last: a pan both sides share is its
      const [inst, exactly] = instOf(n); if (exactly) named++;
      T.set(d, i, { inst, note: n.note, level: num(n.level), pan: num(n.pan), send: num(n.sends?.reverb) });
    }
    if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: r }; }
    if (named) r.mapped.push(`${named} instrument(s) by name`);
    if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
    r.mapped.push('level, pan and reverb send'); r.dropped.push('pitch, filters and envelopes of single drums');
    if (rest.length) r.dropped.push(`${rest.length} more drum note(s): there is no place left for them`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
