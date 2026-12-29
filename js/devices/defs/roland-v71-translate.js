// Roland V71 kits <-> the shared model (core/mainlib/common.js): the 28 sounds of a kit as rhythm notes with volume, pan and reverb send. The whole kit travels in `extra` for another V71.
// The instruments have no counterpart by name in other units, so a kit of another unit keeps the instruments of the kit it is put into.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { KIT, instAt, instName, HEADS, PAD_OF, SOUNDS, NOTE_AT, GM_NOTES, bytesOf, put, slot, upTo, kitName, setKitName } from './roland-v71-params.js';

const FAMILY = 'roland-v71', get = (d, o, n) => readParam(d, bytesOf(o, n)), number = (v) => typeof v === 'number' && Number.isFinite(v);
/** Volumes are in tenths of a dB, -601 = -INF. */
const linear = (v) => (v < -600 ? 0 : Math.min(1, 10 ** (v / 200))), tenths = (x) => (x <= 0.001 ? -601 : clamp(200 * Math.log10(x), -600, 60));
const [VOL] = slot('KitUnitCommon', 'Volume'), [REVERB] = slot('KitUnitCommon', 'Reverb Send Level'), noteAt = (s) => KIT.at('midi') + NOTE_AT[s];
const LAYERS = ['a', 'b', 'c'], sounding = (d, s) => LAYERS.find((k) => d[KIT.at(k, s)]);

export function toCommon(d) {
  const notes = upTo(SOUNDS).flatMap((s) => {
    const k = sounding(d, s), note = get(d, noteAt(s), 4), o = KIT.at('sound', s);
    if (!k || note > 127) return [];
    const i = KIT.at(k, s) + 1;
    return [{ note, label: HEADS[s], name: instName(instAt(d, i - 1)), level: linear(get(d, o + VOL, 4)), pan: get(d, KIT.at('pad', PAD_OF[s]), 2) / 30, sends: { reverb: linear(get(d, o + REVERB, 4)) } }];
  });
  const rev = KIT.at('reverb');
  return { model: COMMON_MODEL, kind: 'rhythm', name: kitName(d), notes, effects: d[rev] ? { reverb: { type: d[rev + 1] === 1 ? 'Room' : 'Hall', level: linear(get(d, rev + 2, 4)) } } : {}, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
}
const PLACE = new Map(GM_NOTES.map((n, s) => [n, s])), SPARE = [20, 22, 24, 26, 21, 23, 25, 27], ALSO = new Map([[35, 0], [42, 11], [44, 11]]); // where a note goes, then the AUX pads
export function fromCommon(c, base) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (own?.length === KIT.size) { r.mapped.push('the whole kit'); return { data: own, report: r }; }
  const d = Uint8Array.from(base?.length === KIT.size ? base : KIT.init()), taken = new Map(), more = [], pans = new Set();
  if (c?.name) setKitName(d, c.name);
  for (const n of (c?.notes ?? []).filter((x) => number(x?.note) && x.note >= 0 && x.note < 128)) { const s = PLACE.get(n.note) ?? ALSO.get(n.note); if (s !== undefined && !taken.has(s)) taken.set(s, n); else more.push(n); }
  for (const s of SPARE) if (more.length && !taken.has(s)) taken.set(s, more.shift());
  if (!taken.size) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  for (const s of upTo(SOUNDS)) {
    const n = taken.get(s), o = KIT.at('sound', s), pad = PAD_OF[s];
    if (!n) { for (const k of LAYERS) d[KIT.at(k, s)] = 0; continue; }
    if (!sounding(d, s)) d[KIT.at('a', s)] = 1;
    put(d, noteAt(s), 4, n.note);
    if (number(n.level)) put(d, o + VOL, 4, tenths(n.level));
    if (number(n.pan) && !pans.has(pad)) { pans.add(pad); put(d, KIT.at('pad', pad), 2, clamp(n.pan * 30, -30, 30)); }
    if (number(n.sends?.reverb)) put(d, o + REVERB, 4, tenths(n.sends.reverb));
  }
  r.mapped.push('notes, level, pan of each pad and reverb send');
  r.dropped.push('the instruments: the kit keeps its own, choose them on the V71', 'pitch, filters and envelopes of single drums');
  if (more.length) r.dropped.push(`${more.length} more drum note(s): a kit has ${SOUNDS} sounds`);
  return { data: d, report: tidy(r) };
}
