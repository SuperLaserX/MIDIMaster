// Alpha Base Mk II kits <-> the shared model (core/mainlib/common.js): the eleven instruments as rhythm notes. Kick Drum and
// MBrane are analogue (tones, noise, a pitch drop, a decay), the FM is four sine waves, the rest plays samples whose sound
// only their numbers name. The same model gets every byte back from `extra`. How far a knob reaches in semitones or seconds
// is not known: the amounts are carried by their position. translatorOf makes it for the Mk II or the first model; between the
// two every setting goes over exactly, but for what only one of them has.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as M from './jomox-alphabase-mk2-memory.js';
import { KIT_PARAMS } from './jomox-alphabase-mk2-params.js';
import { X as FIRST } from './jomox-alphabase-layout.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const SOUNDS = [
  { key: 'kd', note: 36, name: 'Bass Drum' }, { key: 'mb', note: 38, name: 'Snare Drum' }, { key: 'ch', note: 42, name: 'Closed Hi-Hat' }, { key: 'oh', note: 46, name: 'Open Hi-Hat' },
  { key: 'cp', note: 39, name: 'Hand Clap' }, { key: 'rm', note: 37, name: 'Rim Shot' }, { key: 'cr', note: 49, name: 'Crash Cymbal' }, { key: 'rd', note: 51, name: 'Ride Cymbal' },
  { key: 'x1', note: 41, name: 'X1 sample' }, { key: 'x2', note: 43, name: 'X2 sample' }, { key: 'fm', note: 56, name: 'FM' },
];
const GM = { 35: 'kd', 36: 'kd', 37: 'rm', 38: 'mb', 40: 'mb', 39: 'cp', 42: 'ch', 44: 'ch', 46: 'oh', 49: 'cr', 52: 'cr', 55: 'cr', 57: 'cr', 51: 'rd', 53: 'rd', 59: 'rd' };
const labelOf = (key) => M.INSTRUMENTS.find((i) => i.key === key).label;
const LOW = { kd: -36, mb: -24 }; // where the knob's left end is put, a guess; 48 semitones over the knob

// ------------------------------------------------------------------ between the two models
const MK2 = 'jomox-alphabase-mk2', MK1 = 'jomox-alphabase', HATS = ['ch', 'oh'], MM = ['cp', 'rm', 'cr', 'rd'], FULL = 127;
const by = (list) => new Map(list.map((p) => [p.key, p]));
const SETTINGS = { [MK2]: by(KIT_PARAMS), [MK1]: by(FIRST.KIT_PARAMS) };
/** A kit of the other model for `model`. The words are the same but for the hats' high pass and what shares its word. */
function kitFor(model, src, r) {
  const from = SETTINGS[model === MK1 ? MK2 : MK1], to = SETTINGS[model], d = Uint8Array.from(src), soft = [];
  for (const s of [...HATS, ...MM]) {
    const key = `${s}.${HATS.includes(s) ? 'hpcut' : 'env'}`, v = from.get(key).get(src), word = M.SAMPLERS[s] + 7;
    M.setKitWord(d, word, 0);
    to.get(key).set(d, Math.min(v, 127));
    if (model === MK2) to.get(`${s}.nzvol`).set(d, FULL);
    else if (from.get(`${s}.nzvol`).get(src) < FULL && from.get(`${s}.metal`).get(src) && from.get(`${s}.rout`).get(src)) soft.push(labelOf(s));
  }
  r.mapped.push('every setting both models have');
  if (soft.length) r.approximated.push(`Noise Volume of ${soft.join(', ')}: this model has none, the metal noise is at full level`);
  return d;
}
/** A pattern of the other model. Only the Mk II has a kit number in it, and the Noise Volume controller. */
function patternFor(model, src, r) {
  const d = Uint8Array.from(src);
  r.mapped.push('steps, accents, pitch, Roll/Flam, shuffle, lengths, locks');
  if (model === MK2) { r.approximated.push('Kit: 000, choose the one that belongs to it'); return d; }
  if (M.kitOf(d)) r.dropped.push(`Kit ${M.kitOf(d)}: a pattern of this model has none`);
  M.setWord(d, M.SCALE, M.scaleOf(d));
  let gone = 0;
  for (let k = 0; k < M.STEPS; k++) for (let i = 2; i < 8; i++) { const a = M.stepAt(k, i) + 1, w = M.word(d, a); if (w & M.LOCKED && (w >> 8 & 127) === 89) { M.setWord(d, a, 0); gone++; } }
  if (gone) r.dropped.push(`Noise Volume on ${gone} step(s)`);
  return d;
}
const bankFor = (model, src, r) => { const d = Uint8Array.from(src), one = emptyReport(); for (let i = 0; i < d.length; i += M.KIT) d.set(kitFor(model, src.subarray(i, i + M.KIT), one), i); Object.keys(one).forEach((k) => r[k].push(...new Set(one[k]))); return d; };
const OTHERS = { pattern: patternFor, kitbank: bankFor };

export function translatorOf(MODEL) {
  const FAMILY = MODEL, OTHER = MODEL === MK1 ? MK2 : MK1, P = SETTINGS[MODEL];
  const read = (d, key) => { const p = P.get(key); return p.get(d) / p.max; };
  const write = (d, key, x) => { const p = P.get(key); p.set(d, clamp(Math.round(x * p.max), 0, p.max)); };
  function soundOf(d, key) {
    const level = read(d, `${key}.vol`);
    if (key === 'kd') {
      const noise = read(d, 'kd.noise');
      return { osc: [{ on: true, wave: 'sine', coarse: LOW.kd + Math.round(48 * read(d, 'kd.pitch')), fine: 0, level: 1 }, ...(noise ? [{ on: true, wave: 'noise', level: noise }] : [])],
        pitch: { envDepth: read(d, 'kd.tune'), env: { attack: 0, decay: 0.2 } }, amp: { level, env: { attack: 0, decay: read(d, 'kd.decay'), sustain: 0, release: 0 } } };
    }
    if (key === 'mb') {
      const noise = read(d, 'mb.noise');
      return { osc: [...[1, 2].map((n) => ({ on: true, wave: 'sine', coarse: LOW.mb + Math.round(48 * read(d, `mb.pitch${n}`)), fine: 0, level: 1 })), ...(noise ? [{ on: true, wave: 'noise', level: noise }] : [])],
        amp: { level, env: { attack: 0, decay: read(d, 'mb.damp1'), sustain: 0, release: 0 } } };
    }
    return null;
  }
  function toCommon(d) {
    const notes = SOUNDS.map(({ key, note, name }) => { const sound = soundOf(d, key); return { note, label: labelOf(key), name, level: read(d, `${key}.vol`), ...(sound ? { sound } : {}) }; });
    return { model: COMMON_MODEL, kind: 'rhythm', name: M.nameOf(d), notes: notes.sort((a, b) => a.note - b.note), extra: { family: FAMILY, model: MODEL, kit: toBase64(d), match: hashBytes(d) } };
  }
  function put(d, key, s, r) {
    const on = (s.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tones = on.filter((o) => o.wave !== 'noise'), noise = on.find((o) => o.wave === 'noise');
    const pitches = key === 'kd' ? ['kd.pitch'] : ['mb.pitch1', 'mb.pitch2'];
    pitches.forEach((p, i) => { const t = tones[i] ?? tones[0]; if (num(t?.coarse)) write(d, p, (t.coarse - LOW[key]) / 48); });
    write(d, `${key}.noise`, noise ? noise.level ?? 1 : 0);
    if (key === 'kd' && num(s.pitch?.envDepth)) write(d, 'kd.tune', Math.max(0, s.pitch.envDepth));
    const e = s.amp?.env;
    if (num(e?.decay)) { const x = (e.sustain ?? 0) > 0.5 ? 1 : e.decay; (key === 'kd' ? ['kd.decay'] : ['mb.damp1', 'mb.damp2', 'mb.decay']).forEach((k) => write(d, k, x)); }
    if (s.filter && (s.filter.cutoff ?? 1) < 1) r.dropped.push('Filter');
  }
  function fromCommon(c, base) {
    const r = emptyReport(), start = Uint8Array.from(base?.length === M.KIT ? base : M.initKit()), kit = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
    if (kit?.length === M.KIT) { r.mapped.push('the whole kit (the same instrument)'); return { data: kit, report: tidy(r), choices: [] }; }
    const twin = c?.extra?.family === OTHER && c.extra.kit ? fromBase64(c.extra.kit) : null;
    if (twin?.length === M.KIT) { const data = kitFor(MODEL, twin, r); return { data, report: tidy(r), choices: [] }; }
    const d = M.setName(start, c?.name ?? ''), taken = new Set(); let lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const key = GM[gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note];
      if (!key || taken.has(key)) { lost++; continue; }
      taken.add(key);
      if (num(n.level)) write(d, `${key}.vol`, n.level);
      if (key !== 'kd' && key !== 'mb') r.approximated.push(`${labelOf(key)}: the sample chosen here`);
      else if (n.sound) { put(d, key, n.sound, r); r.approximated.push(`${labelOf(key)}: tone, noise and decay`); } else r.approximated.push(`${labelOf(key)}: level only`);
    }
    if (!taken.size && c?.osc?.length) {
      put(d, 'kd', c, r); if (num(c.amp?.level)) write(d, 'kd.vol', c.amp.level);
      r.approximated.push('One sound: it becomes the Kick Drum, the rest stays');
    } else if (!taken.size) r.dropped.push('No drum sounds in the source');
    if (lost) r.dropped.push(`${lost} drum(s) without an instrument here`);
    return { data: d, report: tidy(r), choices: [] };
  }
  /** Patterns and banks only go into the same unit or the other model. */
  const native = (what, name, size, init, missing) => ({
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${MODEL}-${what}`, model: MODEL, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${MODEL}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
      const twin = c?.extra?.family === `${OTHER}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (twin?.length === size && OTHERS[what]) return { data: OTHERS[what](MODEL, twin, r), report: tidy(r) };
      r.dropped.push(missing);
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
    },
  });
  return { toCommon, fromCommon, native };
}
export const { toCommon, fromCommon, native } = translatorOf(MK2);
