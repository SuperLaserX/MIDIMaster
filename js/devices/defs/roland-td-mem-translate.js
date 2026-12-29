// Roland TD-50 / TD-27 kits <-> the shared model (core/mainlib/common.js): the sounds of a kit as rhythm notes with instrument, volume, pan and the send that stands for the shared reverb.
// The whole kit travels in `extra` for another unit of the same model. T: { family, send: offset of that send in the block of a sound, spare: the sounds that take notes without a place, room(d) }.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { OFF, USER, upTo } from './roland-td-mem-params.js';

const field = (o, n, signed = true) => ({ offset: o, nibbles: n, signed, min: -65536, max: 65535 });
const number = (v) => typeof v === 'number' && Number.isFinite(v), get = (d, o, n) => readParam(d, field(o, n)), put = (d, o, n, v) => writeParam(d, field(o, n), v);
/** Volumes are in tenths of a dB, -601 = -INF. */
const linear = (v) => (v < -600 ? 0 : 10 ** (v / 200)), tenths = (x) => (x <= 0.001 ? -601 : clamp(200 * Math.log10(x), -600, 60));
const BY_NOTE = [[[35, 36], 'KICK'], [[37], 'CROSS STICK'], [[38, 40], 'SNARE'], [[39], 'CLAP'], [[41, 43, 45, 47, 48, 50], 'TOM'], [[42, 44, 46], 'HI-HAT'], [[49, 57], 'CRASH'], [[55], 'SPLASH'], [[52], 'CHINA'], [[51, 53, 59], 'RIDE'], [[56, 76, 77], 'BLOCK/COWBELL']];

export function tdTranslate(P, T) {
  const { KIT, HEADS, SOUNDS, NOTE_AT, INSTS, GROUPS, instOf, setInst, kitName, setKitName } = P;
  const noteOf = (d, s) => readParam(d, field(KIT.at('midi') + NOTE_AT[s], 4, false));
  const SOUNDING = INSTS.slice(1), BY_NAME = new Map(INSTS.map((n, i) => [n.toLowerCase(), i]).reverse());
  const byNote = (note) => { const g = BY_NOTE.find(([n]) => n.includes(note))?.[1] ?? 'PERCUSSION'; return GROUPS.find(([n]) => n === g || n === `${g} A`)[1]; };
  /** The instrument for a note of another unit: [number, by its exact name]. */
  function instFor(n) {
    const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').replace(/\s+/g, ' ').trim(), k = BY_NAME.get(name.toLowerCase());
    if (k) return [k, true];
    const near = name ? nearestName(name, SOUNDING) : -1;
    return [near >= 0 ? near + 1 : byNote(n.note), false];
  }

  function toCommon(d) {
    const notes = upTo(SOUNDS).flatMap((s) => {
      const v = instOf(d, 'main', s), note = noteOf(d, s), o = KIT.at('sound', s);
      if (v === OFF || note > 127) return [];
      return [{ note, label: HEADS[s], name: v >= USER ? `User sample ${v - USER}` : INSTS[v] ?? `Instrument ${v}`, level: Math.min(1, linear(get(d, KIT.at('main', s) + 4, 4))), pan: get(d, o, 2) / 30, sends: { reverb: Math.min(1, linear(get(d, o + T.send, 4))) } }];
    });
    const rev = T.room(d);
    return { model: COMMON_MODEL, kind: 'rhythm', name: kitName(d), notes, effects: rev ? { reverb: { type: rev.type, level: Math.min(1, linear(get(d, rev.at, 4))) } } : {}, extra: { family: T.family, model: T.family, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
  }
  const PLACE = new Map(P.GM_NOTES.map((n, s) => [n, s])); // where a note goes, then the AUX pads
  const SPARE = T.spare, HAT = HEADS.indexOf('HI-HAT BOW'), ALSO = new Map([[35, 0], [42, HAT], [44, HAT]]);
  function fromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === T.family && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
    if (own?.length === KIT.size) { r.mapped.push('the whole kit'); return { data: own, report: r }; }
    const d = Uint8Array.from(base?.length === KIT.size ? base : KIT.init()), taken = new Map(), more = [];
    if (c?.name) setKitName(d, c.name);
    const notes = (c?.notes ?? []).filter((n) => number(n?.note) && n.note >= 0 && n.note < 128);
    for (const n of notes) { const s = PLACE.get(n.note) ?? ALSO.get(n.note); if (s !== undefined && !taken.has(s)) taken.set(s, n); else more.push(n); }
    for (const s of SPARE) if (more.length && !taken.has(s)) taken.set(s, more.shift());
    let named = 0;
    if (taken.size) for (const s of upTo(SOUNDS)) {
      const n = taken.get(s), o = KIT.at('sound', s);
      setInst(d, 'sub', s, OFF);
      if (!n) { setInst(d, 'main', s, OFF); continue; }
      const [v, exact] = instFor(n);
      if (exact) named++;
      setInst(d, 'main', s, v);
      put(d, KIT.at('midi') + NOTE_AT[s], 4, n.note);
      if (number(n.level)) put(d, KIT.at('main', s) + 4, 4, tenths(n.level));
      if (number(n.pan)) put(d, o, 2, clamp(n.pan * 30, -30, 30));
      if (number(n.sends?.reverb)) put(d, o + T.send, 4, tenths(n.sends.reverb));
    }
    if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
    if (named) r.mapped.push(`${named} instrument(s) by name`);
    if (taken.size > named) r.approximated.push(`${taken.size - named} instrument(s) by the nearest name or by their note: listen and choose`);
    r.mapped.push('level, pan and reverb send');
    r.dropped.push('pitch, filters and envelopes of single drums');
    if (more.length) r.dropped.push(`${more.length} more drum note(s): a kit has ${SOUNDS} sounds`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
