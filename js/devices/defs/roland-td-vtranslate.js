// Kits of roland-td-vkit.js (TD-17, TD-07) <-> the shared model (core/mainlib/common.js): the sounds of a kit as rhythm notes with instrument, volume, pan and ambience send. The whole kit travels in
// `extra` for another unit of the same model.
//   vkitTranslate(P, { family, room: the send that stands for the shared reverb, firstFor(note) -> instrument, spare: the sounds that take notes without a place, also: { note: sound } })
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { USER, OFF, upTo } from './roland-td-vkit.js';

const number = (v) => typeof v === 'number' && Number.isFinite(v);
/** Volumes are in tenths of a dB, -601 = -INF. */
export const linear = (v) => (v < -600 ? 0 : 10 ** (v / 200)), tenths = (x) => (x <= 0.001 ? -601 : clamp(200 * Math.log10(x), -600, 60));

export function vkitTranslate(P, T) {
  const { KIT, heads, S, NOTE_AT, insts, instOf, setInst, get, put, kitName, setKitName } = P, layers = Object.keys(P.M.kit.layers), LEVEL = 4, ROOM = P.BLOCKS.KitUnitCommon[1].find((r) => r[2] === T.room)[0];
  const noteOf = (d, s) => get(d, KIT.at('midi') + NOTE_AT[s], 4), sounding = insts.slice(1), byName = new Map(insts.map((n, i) => [n.toLowerCase(), i]).reverse());
  /** The instrument for a note of another unit: [number, by its exact name]. */
  function instFor(n) {
    const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(), k = byName.get(name.toLowerCase());
    if (k) return [k, true];
    const near = name ? nearestName(name, sounding) : -1;
    return [near >= 0 ? near + 1 : T.firstFor(n.note), false];
  }
  function toCommon(d) {
    const notes = upTo(S).flatMap((s) => {
      const v = instOf(d, 'main', s), note = noteOf(d, s), o = KIT.at('sound', s);
      if (v === OFF || note > 127) return [];
      return [{ note, label: heads[s], name: P.instText(v), level: Math.min(1, linear(get(d, KIT.at('main', s) + LEVEL, 4, true))), pan: get(d, o, 2, true) / 30, sends: { reverb: Math.min(1, linear(get(d, o + ROOM, 4, true))) } }];
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: kitName(d), notes, effects: T.effects(d, P), extra: { family: T.family, model: T.family, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
  }
  const place = new Map(P.M.kit.notes.map((n, s) => [n, s])), also = new Map(Object.entries(T.also).map(([n, s]) => [Number(n), s]));
  function fromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === T.family && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
    if (own?.length === KIT.size) { r.mapped.push('the whole kit'); return { data: own, report: r }; }
    const d = Uint8Array.from(base?.length === KIT.size ? base : KIT.init()), taken = new Map(), more = [];
    if (c?.name) setKitName(d, c.name);
    for (const n of (c?.notes ?? []).filter((x) => number(x?.note) && x.note >= 0 && x.note < 128)) { const s = place.get(n.note) ?? also.get(n.note); if (s !== undefined && !taken.has(s)) taken.set(s, n); else more.push(n); }
    for (const s of T.spare) if (more.length && !taken.has(s)) taken.set(s, more.shift());
    if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
    let named = 0;
    for (const s of upTo(S)) {
      const n = taken.get(s), o = KIT.at('sound', s);
      for (const l of layers) if (l !== 'main') setInst(d, l, s, OFF);
      if (!n) { setInst(d, 'main', s, OFF); continue; }
      const [v, exact] = instFor(n);
      if (exact) named++;
      setInst(d, 'main', s, v);
      put(d, KIT.at('midi') + NOTE_AT[s], 4, n.note);
      if (number(n.level)) put(d, KIT.at('main', s) + LEVEL, 4, tenths(n.level));
      if (number(n.pan)) put(d, o, 2, clamp(n.pan * 30, -30, 30));
      if (number(n.sends?.reverb)) put(d, o + ROOM, 4, tenths(n.sends.reverb));
    }
    if (named) r.mapped.push(`${named} instrument(s) by name`);
    if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
    r.mapped.push('level, pan and reverb send');
    r.dropped.push('pitch, filters and envelopes of single drums');
    if (more.length) r.dropped.push(`${more.length} more drum note(s): a kit has ${S} sounds`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, instFor, USER };
}
