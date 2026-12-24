// XBase 999 / 888 kits <-> the shared model (core/mainlib/common.js): the nine instruments as rhythm notes. Kick, Snare and
// toms are analogue (a tone, noise, a pitch drop, a decay), the others are samples named by their kind. The same model gets
// every byte back from `extra`; the 999 and the 888 take each other's kits. How far the knobs reach in semitones or
// seconds is not known: the amounts are carried by their position.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as M from './jomox-xbase999-memory.js';

const { L, H, REC } = M, FAMILY = 'jomox-xbase999';
const num = (v) => typeof v === 'number' && Number.isFinite(v), u = (v) => v / 255, byte = (x) => clamp(Math.round(x * 255), 0, 255);
// coarse: where the knob's left end is put, a guess; 24 semitones over the knob
const TONES = [
  { key: 'kick', note: 36, label: 'Kick', name: 'Bass Drum', coarse: -30, tune: L(0), drop: H(0), noise: L(3), level: H(4), decay: H(1), max: 255 },
  { key: 'snare', note: 40, label: 'Snare', name: 'Snare Drum', coarse: -18, tune: L(5), noise: H(5), level: H(7), decay: L(6), max: 255 },
  { key: 'lotom', note: 41, label: 'LoTom', name: 'Low Tom', coarse: -24, tune: L(8), level: L(9), decay: H(8), max: 63 },
  { key: 'hitom', note: 43, label: 'HiTom', name: 'High Tom', coarse: -16, tune: L(10), level: L(11), decay: H(10), max: 63 },
];
const SAMPLED = [
  { key: 'ch', note: 42, label: 'HiHat closed', name: 'Closed Hi-Hat', level: H(16) }, { key: 'oh', note: 46, label: 'HiHat open', name: 'Open Hi-Hat', level: H(16) },
  { key: 'clap', note: 39, label: 'Clap', name: 'Hand Clap', level: L(22) }, { key: 'rim', note: 37, label: 'Rims', name: 'Rim Shot', level: L(26) },
  { key: 'crash', note: 49, label: 'Crash', name: 'Crash Cymbal', level: L(30) }, { key: 'ride', note: 52, label: 'Ride', name: 'Ride Cymbal', level: L(34) },
];
const GM = { 35: 'kick', 36: 'kick', 37: 'rim', 38: 'snare', 39: 'clap', 40: 'snare', 41: 'lotom', 45: 'lotom', 43: 'hitom', 47: 'hitom', 48: 'hitom', 50: 'hitom', 42: 'ch', 44: 'ch', 46: 'oh', 49: 'crash', 52: 'crash', 55: 'crash', 57: 'crash', 51: 'ride', 53: 'ride', 59: 'ride' };

export function translator(unit) {
  const model = `jomox-xbase${unit}`;
  function toCommon(d) {
    const notes = TONES.map((t) => {
      const noise = t.noise ? u(d[t.noise]) : 0, level = u(d[t.level]);
      return { note: t.note, label: t.label, name: t.name, level, sound: {
        osc: [{ on: true, wave: 'sine', coarse: t.coarse + Math.round(24 * u(d[t.tune])), fine: 0, level: 1 }, ...(noise ? [{ on: true, wave: 'noise', level: noise }] : [])],
        ...(t.drop ? { pitch: { envDepth: u(d[t.drop]), env: { attack: 0, decay: 0.2 } } } : {}),
        amp: { level, env: { attack: 0, decay: (d[t.decay] & t.max) / t.max, sustain: 0, release: 0 } },
      } };
    });
    notes.push(...SAMPLED.map((s) => ({ note: s.note, label: s.label, name: s.name, level: u(d[s.level]) })));
    return { model: COMMON_MODEL, kind: 'rhythm', name: M.nameOf(d), notes: notes.sort((a, b) => a.note - b.note), extra: { family: FAMILY, model, kit: toBase64(d), match: hashBytes(d) } };
  }
  function put(d, t, s, r) {
    const on = (s.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tone = on.find((o) => o.wave !== 'noise'), noise = on.find((o) => o.wave === 'noise');
    if (num(tone?.coarse)) d[t.tune] = byte((tone.coarse - t.coarse) / 24);
    if (t.noise) d[t.noise] = byte(noise ? noise.level ?? 1 : 0); else if (noise) r.dropped.push('Noise of a tom');
    if (t.drop && num(s.pitch?.envDepth)) d[t.drop] = byte(Math.max(0, s.pitch.envDepth));
    const e = s.amp?.env;
    if (num(e?.decay)) d[t.decay] = d[t.decay] & ~t.max | clamp(Math.round(((e.sustain ?? 0) > 0.5 ? 1 : e.decay) * t.max), 0, t.max);
    if (s.filter && (s.filter.cutoff ?? 1) < 1) r.dropped.push('Filter');
  }
  function fromCommon(c, base) {
    const r = emptyReport(), start = Uint8Array.from(base?.length === REC ? base : M.initKit(unit)), kit = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
    if (kit?.length === REC) {
      if (c.extra.model === model) { r.mapped.push('the whole kit (the same instrument)'); return { data: kit, report: tidy(r), choices: [] }; }
      const own = M.initKit(unit), dest = kit[L(0x25)] & 15; // the sister: the words from 26 on are the filter there, Pitch Envelope and Metal Noise here
      for (let w = 0x26; w <= 0x2a; w++) { kit[L(w)] = own[L(w)]; kit[H(w)] = own[H(w)]; }
      kit[H(9)] &= 0x1f;
      if (unit === 888) { if (dest > 9) kit[L(0x25)] &= 0xf0; if ((kit[L(0x25)] >> 4) > 3) kit[L(0x25)] &= 0x0f; }
      r.mapped.push('every setting both units have'); r.approximated.push('HiHat, Clap, Rims, Crash and Ride: the same settings on this unit\'s own samples');
      r.dropped.push(unit === 999 ? 'Pitch Envelope and Metal Noise' : 'The filter');
      return { data: kit, report: tidy(r), choices: [] };
    }
    const d = M.setName(start, c?.name ?? ''), taken = new Set(); let lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const key = GM[gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note];
      if (!key || taken.has(key)) { lost++; continue; }
      taken.add(key);
      const t = TONES.find((x) => x.key === key) ?? SAMPLED.find((x) => x.key === key);
      if (num(n.level)) d[t.level] = byte(n.level);
      if (t.tune === undefined) r.approximated.push(`${t.label}: the unit's own sample`);
      else if (n.sound) { put(d, t, n.sound, r); r.approximated.push(`${t.label}: tone, noise and decay`); } else r.approximated.push(`${t.label}: level only`);
    }
    if (!taken.size && c?.osc?.length) {
      put(d, TONES[0], c, r); if (num(c.amp?.level)) d[TONES[0].level] = byte(c.amp.level);
      r.approximated.push('One sound: it becomes the Kick, the rest stays');
    } else if (!taken.size) r.dropped.push('No drum sounds in the source');
    if (lost) r.dropped.push(`${lost} drum(s) without an instrument here`);
    return { data: d, report: tidy(r), choices: [] };
  }
  /** Patterns and the whole memory only go back into the same unit. */
  const native = (what, name, size, init, missing) => ({
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${model}-${what}`, model, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${model}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push(missing);
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
    },
  });
  return { toCommon, fromCommon, native };
}
