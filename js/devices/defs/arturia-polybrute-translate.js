// PolyBrute presets <-> the shared synth model (core/mainlib/common.js). A preset holds two sounds, A and B: the shared model takes
// Sound A, and a sound from another instrument goes into both. A preset comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { effectKind } from '../../core/mainlib/aliases.js';
import { SIZE, HEADER, initPreset, valueOf, putValue, menuValue, binOf, semitones } from './arturia-polybrute-codec.js';

export const FAMILY = 'arturia-polybrute';
const FULL = 0x3fff;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const LFOS = ['sine', 'triangle', 'square', 'saw-down', 'saw', 'sample-hold', 'sample-glide'];
const LFO_FROM = { sine: 0, triangle: 1, square: 2, pulse: 2, 'saw-down': 3, saw: 4, 'saw-up': 4, 'sample-hold': 5, random: 5, 'sample-glide': 6 };
const RANGE = [1, 7, 12, 24];
const PITCH = 0x1000 + 140;
const MODFX = ['chorus', 'phaser'];

/** The amount a source row has on a destination, -1..1. */
function route(d, row, dest) {
  for (let n = 0; n < 64; n++) {
    const c = valueOf(d, 'C', 40 + n);
    if (c >= 0 && c >> 9 === row && valueOf(d, 'C', 104 + ((c >> 2) & 31)) >> 2 === dest) return valueOf(d, 'A', 143 + n) / FULL;
  }
  return 0;
}
/** Connects a row to a destination in both sounds; false when the matrix is full. */
function connect(d, row, dest, amount) {
  let col = -1;
  for (let k = 0; k < 32 && col < 0; k++) if (valueOf(d, 'C', 104 + k) >> 2 === dest) col = k;
  for (let k = 0; k < 32 && col < 0; k++) if (valueOf(d, 'C', 104 + k) < 0) col = k;
  let n = -1;
  for (let k = 0; k < 64 && n < 0; k++) if (valueOf(d, 'C', 40 + k) < 0) n = k;
  if (col < 0 || n < 0) return false;
  putValue(d, 'C', 104 + col, dest << 2); putValue(d, 'C', 40 + n, ((row << 7) | col) << 2);
  for (const g of ['A', 'B']) putValue(d, g, 143 + n, clamp(amount * FULL, -FULL, FULL));
  return true;
}

export function presetToCommon(d) {
  const v = (i) => valueOf(d, 'A', i);
  const u = (i) => Math.max(0, Math.min(1, v(i) / FULL));
  const b = (i) => Math.max(-1, Math.min(1, v(i) / FULL));
  const step = (i, n) => binOf(menuValue(v(i)), n);
  const key = (i, n) => binOf(valueOf(d, 'K', i), n);
  const pitch = (tune, range, octave) => {
    const r = RANGE[step(range, 4)]; const x = r < 12 ? b(tune) * r : semitones(menuValue(v(tune)), r); const whole = Math.round(x);
    return { coarse: whole + 12 * (step(octave, 4) - 2), fine: r < 12 ? Math.round((x - whole) * 100) : 0 };
  };
  const vco = (o, tune, range, octave, level) => ({ on: u(level) > 0, wave: u(o + 1) > u(o) ? 'pulse' : v(o) < FULL / 2 && v(o) > 0 ? 'triangle' : 'saw', ...pitch(tune, range, octave), level: u(level), pulseWidth: 0.5 + u(o + 2) / 2 });
  const adsr = (a, dec, s, r) => ({ attack: u(a), decay: u(dec), sustain: u(s), release: u(r) });
  const wave = (o) => { const m = Array.from({ length: 7 }, (_, i) => v(o + i)); return LFOS[m.indexOf(Math.max(...m))]; };
  const mode = key(5, 3);
  const type = binOf(valueOf(d, 'C', 31), 4);
  const steiner = v(35) > v(43);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: mode === 0 ? 'poly' : mode === 1 ? 'unison' : key(9, 3) === 1 ? 'mono' : 'legato', portamento: { on: v(117) > 0, time: u(117) }, bendUp: [1, 2, 3, 4, 5, 7, 12, 24][step(118, 8)], bendDown: [1, 2, 3, 4, 5, 7, 12, 24][step(118, 8)], octave: key(4, 5) - 2 },
    osc: [vco(2, 0, 215, 216, 20), { ...vco(10, 7, 9, 217, 23), sync: v(15) > 0 }, ...(v(26) > 0 ? [{ on: true, wave: 'noise', level: u(26) }] : [])],
    mix: { crossMod: u(16) },
    pitch: { lfo1: route(d, 3, PITCH), lfo2: route(d, 4, PITCH), envDepth: route(d, 1, PITCH) },
    filter: { type: !steiner || b(32) < -0.75 ? 'lpf' : b(32) < -0.25 ? 'notch' : b(32) < 0.5 ? 'hpf' : 'bpf', slope: steiner ? 12 : 24, cutoff: u(steiner ? 29 : 37), resonance: u(steiner ? 31 : 39), keyTrack: u(47), envDepth: b(steiner ? 33 : 41), lfo1: route(d, 3, 46), lfo2: route(d, 4, 46), env: adsr(51, 54, 56, 57) },
    amp: { level: 1, lfo1: route(d, 3, 0x1000 + 136), lfo2: route(d, 4, 0x1000 + 136), env: adsr(60, 63, 65, 66) },
    lfo: [{ wave: wave(78), rate: u(77), fade: 0 }, { wave: wave(93), rate: u(92), fade: u(105) }],
    effects: { modulation: { type: MODFX[type] ?? 'modulation', level: u(120) }, delay: { type: 'delay', time: u(130), feedback: u(133), level: u(127) }, reverb: { type: 'reverb', time: u(140), level: u(137) } },
    velocity: { on: v(58) > 0 || v(49) > 0, depths: { level: u(58), cutoff: u(49) } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(HEADER)) },
  };
}

export function presetFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.preset) { r.mapped.push('the whole preset (the same instrument)'); return { data: fromBase64(c.extra.preset), report: r }; }
  const d = Uint8Array.from(base?.length === SIZE ? base : initPreset());
  const put = (i, x) => { putValue(d, 'A', i, x); putValue(d, 'B', i, x); };
  const U = (i, x, what) => { if (num(x)) { put(i, clamp(x * FULL, 0, FULL)); if (what) r.mapped.push(what); } };
  const B = (i, x, what) => { if (num(x)) { put(i, clamp(x * FULL, -FULL, FULL)); if (x && what) r.mapped.push(what); } };
  const S = (i, k, n) => put(i, Math.min(FULL, Math.floor(((2 * k + 1) * 0x4000) / (2 * n))));
  const K = (i, k, n) => putValue(d, 'K', i, Math.floor(((2 * k + 1) * 0x8000) / (2 * n)));
  const M = (row, dest, x, what) => { if (num(x) && Math.abs(x) > 0.004) (connect(d, row, dest, x) ? r.mapped : r.dropped).push(what); };
  if (!base) for (let n = 0; n < 64; n++) { putValue(d, 'C', 40 + n, -4); put(143 + n, 0); }

  const oscs = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  const tones = oscs.filter((o) => o.wave !== 'noise'); const noise = oscs.find((o) => o.wave === 'noise');
  if (oscs.length) {
    [[2, 0, 215, 216, 20], [10, 7, 9, 217, 23]].forEach(([o, tune, range, octave, level], k) => {
      const x = tones[k];
      U(level, x ? x.level ?? 1 : 0);
      if (!x) return;
      const w = String(x.wave || 'saw'); const square = w === 'square' || w === 'pulse';
      U(o, square ? 0 : w === 'triangle' || w === 'sine' ? 0.25 : 1); U(o + 1, square ? 1 : 0); U(o + 2, num(x.pulseWidth) ? Math.abs(x.pulseWidth - 0.5) * 2 : 0);
      (['saw', 'square', 'pulse', 'triangle'].includes(w) ? r.mapped : r.approximated).push(`VCO ${k + 1}: ${w.replace(/^\w+:/, '')}${['saw', 'square', 'pulse', 'triangle'].includes(w) ? '' : ' → an analog wave'}`);
      let semis = (num(x.coarse) ? x.coarse : 0) + (num(x.fine) ? x.fine / 100 : 0);
      const oct = Math.max(-2, Math.min(1, Math.floor((semis + 6) / 12))); semis -= 12 * oct;
      S(octave, oct + 2, 4);
      const ri = RANGE.findIndex((q, i) => (q < 12 ? Math.abs(semis) <= q : i === 3 || Math.abs(semis) <= 11));
      S(range, ri, 4);
      if (RANGE[ri] < 12) put(tune, clamp((semis / RANGE[ri]) * FULL, -FULL, FULL));
      else { const whole = clamp(semis, -23, 23); const half = RANGE[ri] === 24 ? 1364 : 2728; put(tune, Math.trunc((Math.sign(whole) * (Math.abs(whole) * half + half / 2)) / 2)); if (Math.abs(semis - whole) > 0.02) r.dropped.push(`VCO ${k + 1} fine tune`); }
      if (semis || oct) r.mapped.push(`VCO ${k + 1} pitch`);
    });
    U(26, noise ? noise.level ?? 1 : 0); if (noise) r.mapped.push('Noise');
    if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two`);
    U(15, tones.some((o) => o.sync) ? 1 : 0); if (tones.some((o) => o.sync)) r.mapped.push('Sync');
  }
  if (num(c.mix?.crossMod)) U(16, c.mix.crossMod, c.mix.crossMod ? 'VCO 2 to VCO 1' : null);
  if (c.mix?.ring) r.dropped.push('Ring modulation');

  const v = c.voice || {};
  if (v.mode) { K(5, v.mode === 'poly' ? 0 : v.mode === 'unison' ? 1 : 2, 3); K(9, v.mode === 'legato' ? 0 : 1, 3); r.mapped.push(`Voices: ${v.mode}`); }
  if (v.portamento) U(117, v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  if (num(v.bendUp)) {
    const list = [1, 2, 3, 4, 5, 7, 12, 24]; const want = Math.abs(v.bendUp); const k = list.reduce((a, x, i) => (Math.abs(x - want) < Math.abs(list[a] - want) ? i : a), 0);
    S(118, k, 8); (list[k] === want && (!num(v.bendDown) || Math.abs(v.bendDown) === want) ? r.mapped : r.approximated).push('Bend range');
  }
  if (num(v.octave)) { K(4, clamp(v.octave, -2, 2) + 2, 5); if (v.octave) r.mapped.push('Octave'); }

  const f = c.filter || {};
  const useSteiner = ['hpf', 'bpf', 'notch'].includes(f.type) || (f.type === 'lpf' && f.slope === 12);
  if (f.type) {
    put(35, useSteiner ? FULL : 0); put(43, useSteiner ? 0 : FULL);
    for (const i of [21, 24, 27]) { put(i, useSteiner ? FULL : 0); put(i + 1, useSteiner ? 0 : FULL); }
    if (useSteiner) put(32, { hpf: 0, bpf: FULL, notch: -0x2000 }[f.type] ?? -0x4000);
    const own = ['lpf', 'hpf', 'bpf', 'notch'].includes(f.type);
    (own && (!f.slope || [12, 24].includes(f.slope)) && !(f.type !== 'lpf' && f.slope === 24) ? r.mapped : r.approximated).push(`Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}`);
  }
  U(useSteiner ? 29 : 37, f.cutoff, 'Cutoff'); U(useSteiner ? 31 : 39, f.resonance, 'Resonance'); B(useSteiner ? 33 : 41, f.envDepth, 'Envelope to cutoff');
  if (num(f.keyTrack)) { U(47, f.keyTrack, 'Keys to cutoff'); if (f.keyTrack < 0) r.approximated.push('Keys to cutoff: only upwards'); }
  const adsr = (e, o, what) => { if (!e) return; o.forEach((i, k) => U(i, e[['attack', 'decay', 'sustain', 'release'][k]])); r.mapped.push(what); };
  adsr(f.env, [51, 54, 56, 57], 'Filter envelope'); adsr(c.amp?.env, [60, 63, 65, 66], 'Amplifier envelope');
  const p = c.pitch || {};
  M(3, PITCH, p.lfo1, 'LFO 1 to pitch'); M(4, PITCH, p.lfo2, 'LFO 2 to pitch'); M(1, PITCH, p.envDepth, 'Envelope to pitch');
  if (p.env) { U(69, p.env.attack); U(72, p.env.decay); U(74, 0); r.mapped.push('Pitch envelope'); }
  M(3, 46, f.lfo1, 'LFO 1 to cutoff'); M(4, 46, f.lfo2, 'LFO 2 to cutoff'); M(3, 0x1000 + 136, c.amp?.lfo1, 'LFO 1 to level'); M(4, 0x1000 + 136, c.amp?.lfo2, 'LFO 2 to level');
  if (c.amp?.pan && c.amp.pan !== 'off') r.dropped.push('Pan');
  [[76, 78], [91, 93]].forEach(([o, w], k) => {
    const l = c.lfo?.[k];
    if (!l) return;
    if (l.wave) { const n = LFO_FROM[l.wave] ?? 0; for (let i = 0; i < 7; i++) put(w + i, i === n ? FULL : 0); (l.wave in LFO_FROM ? r.mapped : r.approximated).push(`LFO ${k + 1} ${l.wave}`); }
    if (num(l.rate)) { U(o + 1, l.rate, `LFO ${k + 1} rate`); put(o, 0); }
    if (l.fade) { if (k) U(105, l.fade, 'LFO 2 fade in'); else r.dropped.push('LFO 1 fade'); }
  });
  const depths = c.velocity?.depths || {}; const live = c.velocity?.on !== false;
  const lev = depths.level ?? depths.amp;
  if (num(lev)) { U(58, live ? Math.abs(lev) : 0, 'Velocity to level'); if (lev < 0) r.approximated.push('Velocity to level: only upwards'); }
  if (num(depths.cutoff)) { U(49, live ? Math.abs(depths.cutoff) : 0, 'Velocity to cutoff'); if (depths.cutoff < 0) r.approximated.push('Velocity to cutoff: only upwards'); }
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e) continue;
    const kind = k === 'delay' || k === 'reverb' ? k : effectKind(e.type || k) || k;
    if (kind === 'delay') { U(127, e.level ?? 0, e.level ? 'Delay' : null); U(130, e.time); U(133, e.feedback); } else if (kind === 'reverb') { U(137, e.level ?? 0, e.level ? 'Reverb' : null); U(140, e.time); } else if (k === 'modulation' || MODFX.includes(kind)) {
      U(120, e.level ?? 0);
      if (e.level) { putValue(d, 'C', 31, kind === 'phaser' ? 12288 : kind === 'flanger' ? 20480 : 4096); if (kind === 'flanger') putValue(d, 'C', 163, 1024); (['chorus', 'phaser', 'flanger'].includes(kind) ? r.mapped : r.approximated).push(`Effect ${e.type || k}`); }
    } else if ((e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: d, report: tidy(r) };
}
