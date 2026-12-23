// MicroFreak presets <-> the shared synth model (core/mainlib/common.js).
//
// One digital oscillator with three knobs, a 12 dB filter, an envelope for the amplifier and the matrix, a cycling envelope, an
// LFO. A preset comes back exactly from `extra`; what the shared model has no word for is listed as dropped.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { OSC } from './arturia-microfreak-data.js';
import { SIZE, HEADER, initPreset, valueOf, putValue, stepOf, rawOf } from './arturia-microfreak-codec.js';

export const FAMILY = 'arturia-microfreak';
const FULL = 0x7fff;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const short = (v) => (v << 16) >> 16;
const FILTERS = ['lpf', 'bpf', 'hpf'];
const LFOS = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-glide'];
const LFO_FROM = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, pulse: 3, 'sample-hold': 4, random: 4, 'sample-glide': 5 };
const SUPER = ['supersaw', 'square', 'triangle', 'sine'];
const at = (type) => OSC.findIndex((o) => o[0] === type);
const [BASIC, SUPERWAVE, NOISE] = ['BasicWaves', 'SuperWave', 'Noise'].map(at);

export function presetToCommon(d) {
  const v = (id) => valueOf(d, id);
  const u = (id) => Math.min(1, v(id) / FULL);
  const b = (id) => Math.max(-1, short(v(id)) / FULL);
  const step = (id, n) => stepOf(v(id), n);
  const type = step(0, 22);
  const [k1, k2, k3] = [u(1), u(3), u(5)];
  const wave = type === BASIC ? (k1 < 0.34 ? 'square' : 'saw') : type === SUPERWAVE ? SUPER[step(1, 3)] : type === NOISE ? 'noise' : `rom:${OSC[type][0]}`;
  const env = { attack: u(0x601), decay: u(0x602), sustain: u(0x603), release: u(0x602) };
  const chord = step(0x707, 3);
  const bend = step(0x007, 24);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: chord === 3 ? 'unison' : step(0x700, 1) ? 'poly' : step(0x604, 1) ? 'legato' : 'mono', portamento: { on: v(0x300) > 0, time: u(0x300) }, bendUp: bend, bendDown: bend, octave: Math.max(-2, Math.min(2, step(0x301, 6) - 3)) },
    osc: type ? [{ on: true, wave, coarse: 0, fine: 0, level: 1, control1: type === SUPERWAVE ? k2 : k1, control2: type === SUPERWAVE ? k3 : k2 }] : [],
    pitch: { lfo1: b(0xa02), envDepth: b(0xa01) },
    filter: { type: FILTERS[step(0x100, 2)], slope: 12, cutoff: u(0x101), resonance: u(0x102), envDepth: b(0xd01), lfo1: b(0xd02), keyTrack: b(0xd04), env },
    amp: { level: 1, env },
    lfo: [{ wave: LFOS[step(0x500, 5)], rate: u(0x502), fade: 0 }],
    velocity: { on: step(0x305, 10) > 0, depths: { level: step(0x305, 10) / 10 } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(HEADER)) },
  };
}

export function presetFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.preset) {
    r.mapped.push('the whole preset (the same instrument)');
    return { data: fromBase64(c.extra.preset), report: r };
  }
  const d = Uint8Array.from(base?.length === SIZE ? base : initPreset());
  const U = (id, x, what) => { if (num(x)) { putValue(d, id, clamp(x * FULL, 0, FULL)); if (what) r.mapped.push(what); } };
  const B = (id, x, what) => { if (num(x)) { putValue(d, id, clamp(x * FULL, -FULL, FULL)); if (x && what) r.mapped.push(what); } };
  const S = (id, i, n, what) => { putValue(d, id, rawOf(clamp(i, 0, n), n)); if (what) r.mapped.push(what); };

  const oscs = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  const o = oscs.find((x) => x.wave !== 'noise') ?? oscs[0];
  if (o) {
    const w = String(o.wave || 'saw');
    const own = w.startsWith('rom:') ? at(w.slice(4)) : -1;
    if (own > 0) { S(0, own, 22, `Oscillator ${w.slice(4)}`); U(1, o.control1); U(3, o.control2); } else if (w === 'noise') { S(0, NOISE, 22, 'Noise'); } else if (w === 'saw' || w === 'square' || w === 'pulse') {
      S(0, BASIC, 22, `Oscillator ${w}`); U(1, w === 'saw' ? 0.5 : 0); U(3, w === 'pulse' && num(o.pulseWidth) ? Math.abs(o.pulseWidth * 2 - 1) : 0); U(5, 0);
    } else if (['supersaw', 'triangle', 'sine', 'triangle-mod'].includes(w)) {
      S(0, SUPERWAVE, 22, `Oscillator ${w}`); S(1, w === 'supersaw' ? 0 : w === 'sine' ? 3 : 2, 3); U(3, w === 'supersaw' ? o.control1 ?? 0.4 : 0); U(5, w === 'supersaw' ? 0.6 : 0);
    } else { S(0, BASIC, 22); U(1, 0.5); r.approximated.push(`Oscillator ${w.replace(/^\w+:/, '')} → BasicWaves`); }
    if (num(o.coarse) && o.coarse && o.coarse % 12 === 0 && Math.abs(o.coarse) <= 36) S(0x301, o.coarse / 12 + 3, 6, 'Octave');
    else if (num(o.coarse) && o.coarse) r.dropped.push('Oscillator pitch (semitones)');
    if (oscs.length > 1) r.dropped.push(`${oscs.length - 1} oscillator(s) beyond one`);
  }
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  if (c.mix?.crossMod) r.dropped.push('Cross modulation');

  const v = c.voice || {};
  if (v.mode) { S(0x700, v.mode === 'poly' || v.mode === 'unison' ? 1 : 0, 1); S(0x707, v.mode === 'unison' ? 3 : 0, 3); S(0x604, v.mode === 'legato' ? 1 : 0, 1); r.mapped.push(v.mode === 'poly' ? 'Voices: paraphonic' : `Voices: ${v.mode}`); }
  if (v.portamento) U(0x300, v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  if (num(v.bendUp)) { S(0x007, Math.abs(v.bendUp), 24); (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp) ? r.approximated : r.mapped).push('Bend range'); }
  if (num(v.octave) && v.octave) S(0x301, v.octave + 3, 6, 'Octave');

  const f = c.filter || {};
  if (f.type) {
    const i = FILTERS.indexOf(f.type);
    S(0x100, Math.max(0, i), 2);
    if (i < 0) r.approximated.push(`Filter ${f.type} → lpf`); else if (f.slope && f.slope !== 12) r.approximated.push(`Filter ${f.type} ${f.slope} dB → 12 dB`); else r.mapped.push(`Filter ${f.type}`);
  }
  U(0x101, f.cutoff, 'Cutoff'); U(0x102, f.resonance, 'Resonance');
  const p = c.pitch || {};
  B(0xd01, f.envDepth, 'Envelope to cutoff'); B(0xd02, f.lfo1, 'LFO to cutoff'); B(0xd04, f.keyTrack, 'Keys to cutoff'); B(0xa02, p.lfo1, 'LFO to pitch'); B(0xa01, p.envDepth, 'Envelope to pitch');
  const a = c.amp?.env ?? f.env;
  if (a) {
    U(0x601, a.attack, 'Attack'); U(0x603, a.sustain, 'Sustain'); U(0x602, (a.sustain ?? 1) > 0.9 ? a.release ?? a.decay : a.decay ?? a.release, 'Dec/Rel');
    if (num(a.decay) && num(a.release) && Math.abs(a.decay - a.release) > 0.02) r.approximated.push('Decay and release share one knob');
    S(0x600, 1, 1);
    if (f.env && c.amp?.env && JSON.stringify(f.env) !== JSON.stringify(c.amp.env)) r.dropped.push('Filter envelope (the amplifier\'s moves the filter)');
  }
  if (c.amp?.pan && c.amp.pan !== 'off') r.dropped.push('Pan');
  const l = c.lfo?.[0];
  if (l) {
    if (l.wave) { S(0x500, LFO_FROM[l.wave] ?? 0, 5); (LFOS[LFO_FROM[l.wave]] === l.wave ? r.mapped : r.approximated).push(`LFO ${l.wave}`); }
    if (num(l.rate)) { U(0x502, l.rate, 'LFO rate'); S(0x503, 0, 1); }
    if (l.fade) r.dropped.push('LFO fade');
  }
  if (c.lfo?.[1]) r.dropped.push('LFO 2');
  const lev = c.velocity?.depths?.level ?? c.velocity?.depths?.amp;
  if (num(lev)) { S(0x305, c.velocity.on === false ? 0 : Math.abs(lev) * 10, 10, 'Volume by velocity'); if (lev < 0) r.approximated.push('Volume by velocity: only upwards'); }
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
  return { data: d, report: tidy(r) };
}
