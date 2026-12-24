// XBase09 kits <-> the shared model (core/mainlib/common.js): a rhythm of BASS DRUM, SNARE DRUM and the two hi-hats. The same
// model gets every byte back from `extra`. How far the knobs reach in semitones or seconds is not known: the amounts are
// carried by their position.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as M from './jomox-xbase09-memory.js';
import { KIT_SIZE } from './jomox-xbase09-params.js';

const FAMILY = 'jomox-xbase09', SISTER = 'jomox-airbase';
const num = (v) => typeof v === 'number' && Number.isFinite(v), u = (v) => v / 255, byte = (x) => clamp(x * 255, 0, 255);
const BD = M.S.kick, SD = M.S.snare, COARSE = { [BD]: -30, [SD]: -18 }; // where the knob's left end is put, a guess
export const initKit = () => { const d = new Uint8Array(KIT_SIZE).fill(200); d.set(M.initKit()); return d; };

export function toCommon(d) {
  const sound = (at, pitch, noise, decay, drop) => ({
    osc: [{ on: true, wave: 'sine', coarse: COARSE[at] + Math.round(24 * u(pitch)), fine: 0, level: 1 }, ...(noise ? [{ on: true, wave: 'noise', level: u(noise) }] : [])],
    ...(drop ? { pitch: { envDepth: u(drop), env: { attack: 0, decay: 0.2 } } } : {}),
    amp: { level: 1, env: { attack: 0, decay: u(decay), sustain: 0, release: 0 } },
  });
  const notes = [
    { note: 36, label: 'BASS DRUM', name: 'Bass Drum', level: 1, sound: sound(BD, d[BD + 1], d[BD + 5], d[BD + 2], d[BD]) },
    { note: 40, label: 'SNARE DRUM', name: 'Snare Drum', level: 1, sound: sound(SD, d[SD], d[SD + 4] && d[SD + 1], d[SD + 2], 0) },
    { note: 42, label: 'CLOSED HI HAT', name: 'Closed Hi-Hat', level: 1 }, { note: 44, label: 'OPEN HI HAT', name: 'Open Hi-Hat', level: 1 },
  ];
  const kit = d.slice(0, M.KIT);
  return { model: COMMON_MODEL, kind: 'rhythm', name: 'XBase09 kit', notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(kit), match: hashBytes(kit) } };
}

const KIND = { 35: BD, 36: BD, 38: SD, 40: SD };
function put(d, at, s, r) {
  const on = (s.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tone = on.find((o) => o.wave !== 'noise'), noise = on.find((o) => o.wave === 'noise');
  if (num(tone?.coarse)) d[at === BD ? BD + 1 : SD] = byte((tone.coarse - COARSE[at]) / 24);
  d[at === BD ? BD + 5 : SD + 1] = byte(noise ? noise.level ?? 1 : 0);
  if (at === BD && num(s.pitch?.envDepth)) d[BD] = byte(Math.max(0, s.pitch.envDepth));
  const e = s.amp?.env;
  if (num(e?.decay)) d[at + 2] = byte((e.sustain ?? 0) > 0.5 ? 1 : e.decay);
  if (s.filter && (s.filter.cutoff ?? 1) < 1) r.dropped.push('Filter');
}
export function fromCommon(c, base) {
  const r = emptyReport(), d = Uint8Array.from(base?.length === KIT_SIZE ? base : initKit()), kit = c?.extra?.kit && fromBase64(c.extra.kit);
  if (c?.extra?.family === FAMILY && kit?.length === M.KIT) { d.set(kit); r.mapped.push('the whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
  if (c?.extra?.family === SISTER && kit?.length >= 82) { // an AirBase 99 or JazBase kit: the same knobs on Kick and Snare
    const k = kit.subarray(19);
    d.set(k.subarray(0, 7), BD); d[BD + 7] = clamp((k[7] & 7) * 36.4, 0, 255); d.set(k.subarray(9, 14), SD);
    r.approximated.push('Kick and Snare: their knobs at the same places'); r.dropped.push('Levels, toms, samples, LFOs');
    return { data: d, report: tidy(r), choices: [] };
  }
  const taken = new Set(); let lost = 0;
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const at = KIND[gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note];
    if (at === undefined || taken.has(at)) { lost++; continue; }
    taken.add(at);
    const name = at === BD ? 'BASS DRUM' : 'SNARE DRUM';
    if (n.sound) { put(d, at, n.sound, r); r.approximated.push(`${name}: tone, noise and decay`); } else r.dropped.push(`${name}: a sample; the knobs stay`);
  }
  if (!taken.size && c?.osc?.length) { put(d, BD, c, r); r.approximated.push('One sound: it becomes the BASS DRUM, the rest stays'); } else if (!taken.size) r.dropped.push('No bass or snare drum in the source');
  if (lost) r.dropped.push(`${lost} other drum(s): the hi-hats keep their knobs`);
  return { data: d, report: tidy(r), choices: [] };
}
/** Patterns and the whole memory only go back into an XBase09. */
export const native = (what, name, size, init, missing) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push(missing);
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});
