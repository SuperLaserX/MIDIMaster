// Jomox AirBase 99 / JazBase kits <-> the shared model (core/mainlib/common.js): the nine instruments as rhythm notes. Kick, Snare
// and toms are analogue sounds (a tone, noise, a pitch drop, a decay); the others are samples, named by their kind. The
// same model gets every byte back from `extra`. How far the unit's knobs reach in semitones or seconds is not known: the
// amounts are carried by their position.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';

const FAMILY = 'jomox-airbase', COMMON = 82; // the bytes both units have; the JazBase's sample starts follow

/** P: the unit's model; model: its id; KINDS: what its four samples are called; match: how another device's names say so. */
export function translator({ P, model, KINDS, match }) {
  const { SIZE, partOf, nameOf, setName, initKit } = P;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const u = (v) => v / 255, byte = (x) => clamp(x * 255, 0, 255);
  const SAMPLED = { hh: [7, 'Hi-Hat'], cp: [4, 'Hand Clap'], rm: [4, 'Rim Shot'], cr: [4, 'Crash Cymbal'], rd: [4, 'Ride Cymbal'] };
  const COARSE = { bd: -30, sd: -18, lt: -24, ht: -16 }; // where the knob's left end is put, a guess; 24 semitones over the knob

  /** An analogue instrument as a sound. */
  function analogue(d, key) {
    const p = partOf(key), b = (i) => d[p.at + i];
    const noise = key === 'bd' ? u(b(5)) : key === 'sd' ? u(b(1)) : 0;
    const decay = key === 'bd' || key === 'sd' ? u(b(2)) : (b(1) & 63) / 63;
    return {
      osc: [{ on: true, wave: 'sine', coarse: COARSE[key] + Math.round(24 * u(b(0))), fine: 0, level: 1 }, ...(noise ? [{ on: true, wave: 'noise', level: noise }] : [])],
      ...(key === 'bd' ? { pitch: { envDepth: u(b(1)), env: { attack: 0, decay: 0.2 } } } : {}),
      amp: { level: u(b(p.level)), env: { attack: 0, decay, sustain: 0, release: 0 } },
    };
  }
  function toCommon(d) {
    const notes = [];
    for (const [key, label, name] of [['bd', 'Kick', 'Bass Drum'], ['sd', 'Snare', 'Snare Drum'], ['lt', 'LoTom', 'Low Tom'], ['ht', 'HiTom', 'High Tom']]) {
      const sound = analogue(d, key); notes.push({ note: partOf(key).note, label, name, level: sound.amp.level, sound });
    }
    for (const [key, [off, words]] of Object.entries(SAMPLED)) {
      const p = partOf(key), kind = KINDS[d[p.at + off] & 3], level = u(d[p.at + p.level]);
      if (key === 'hh') notes.push({ note: 42, label: 'HiHat closed', name: `${kind} Closed Hi-Hat`, level }, { note: 46, label: 'HiHat open', name: `${kind} Open Hi-Hat`, level });
      else notes.push({ note: p.note, label: p.label, name: `${kind} ${words}`, level });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf(d), notes: notes.sort((a, b) => a.note - b.note), extra: { family: FAMILY, model, kit: toBase64(d), match: hashBytes(d) } };
  }

  const GM = { 35: 'bd', 36: 'bd', 37: 'rm', 38: 'sd', 39: 'cp', 40: 'sd', 41: 'lt', 45: 'lt', 43: 'ht', 47: 'ht', 48: 'ht', 50: 'ht', 42: 'hh', 44: 'hh', 46: 'hh', 49: 'cr', 52: 'cr', 55: 'cr', 57: 'cr', 51: 'rd', 53: 'rd', 59: 'rd' };
  /** A sound's tone, noise, pitch drop and decay into Kick, Snare or a tom. */
  function put(d, key, s, r) {
    const at = partOf(key).at, on = (s.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const tone = on.find((o) => o.wave !== 'noise'), noise = on.find((o) => o.wave === 'noise');
    if (num(tone?.coarse)) d[at] = byte((tone.coarse - COARSE[key]) / 24);
    if (key === 'bd') { d[at + 5] = byte(noise ? noise.level ?? 1 : 0); if (num(s.pitch?.envDepth)) d[at + 1] = byte(Math.max(0, s.pitch.envDepth)); }
    else if (key === 'sd') d[at + 1] = byte(noise ? noise.level ?? 1 : 0);
    else if (noise) r.dropped.push('Noise of a tom');
    const e = s.amp?.env;
    if (num(e?.decay)) { const x = (e.sustain ?? 0) > 0.5 ? 1 : e.decay; if (key === 'bd' || key === 'sd') d[at + 2] = byte(x); else d[at + 1] = d[at + 1] & 0xc0 | clamp(x * 63, 0, 63); }
    if (s.filter && (s.filter.cutoff ?? 1) < 1) r.dropped.push('Filter');
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.kit) {
      const d = fromBase64(c.extra.kit);
      if (d.length === SIZE) { r.mapped.push('the whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
      if (d.length >= COMMON) { // the sister unit: every setting it shares, over other samples
        const out = initKit(); out.set(d.subarray(0, COMMON));
        r.mapped.push('every setting both units have'); r.approximated.push('HiHat, Clap, Rims, Crash and Ride: the same settings on this unit\'s own samples');
        if (d.length > SIZE && d.subarray(SIZE).some((x) => x)) r.dropped.push('Sample start');
        return { data: out, report: tidy(r), choices: [] };
      }
    }
    const d = Uint8Array.from(base?.length === SIZE ? base : initKit());
    setName(d, c?.name ?? '');
    const taken = new Set(); let lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const text = [n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, ''), key = GM[gmNoteOf(text) ?? n.note] ?? null, open = key === 'hh' && (gmNoteOf(text) ?? n.note) === 46;
      if (!key || taken.has(open ? 'open' : key)) { lost++; continue; }
      taken.add(open ? 'open' : key);
      const p = partOf(key);
      if (num(n.level)) d[p.at + p.level] = byte(n.level);
      if (SAMPLED[key]) {
        const k = match.findIndex((re) => re.test(text)), at = p.at + SAMPLED[key][0];
        if (k >= 0) d[at] = d[at] & ~3 | k;
        r.approximated.push(`${p.label}: the unit's own sample`);
      } else if (n.sound) { put(d, key, n.sound, r); r.approximated.push(`${p.label}: tone, noise and decay`); } else r.approximated.push(`${p.label}: level only`);
    }
    if (!taken.size && c?.osc?.length) {
      const k = partOf('bd'); put(d, 'bd', c, r); if (num(c.amp?.level)) d[k.at + k.level] = byte(c.amp.level);
      r.approximated.push('One sound: it becomes the Kick, the rest stays');
    } else if (!taken.size) r.dropped.push('No drum sounds in the source');
    if (lost) r.dropped.push(`${lost} drum(s) without an instrument here`);
    return { data: d, report: tidy(r), choices: [] };
  }

  return { toCommon, fromCommon };
}
