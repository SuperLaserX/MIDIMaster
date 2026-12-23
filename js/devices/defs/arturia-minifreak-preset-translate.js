// MiniFreak presets (its USB link) <-> the shared synth model (core/mainlib/common.js). A preset comes back exactly from
// `extra`; what the shared model has no word for is listed as dropped. The knobs over MIDI: arturia-minifreak-translate.js.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { FAMILY as KNOBS } from './arturia-minifreak-translate.js';
import { OSC1, OSC2, FX } from './arturia-minifreak-texts.js';
import { AT, initPreset, isPreset, valueOf, putValue } from './arturia-minifreak-preset.js';

export const FAMILY = `${KNOBS}-preset`;
const FULL = 32767;
const [SYN, FXS, CTRL] = [0x1000, 0x2000, 0x4000];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FILTERS = ['lpf', 'bpf', 'hpf', 'notch', 'lpf', 'hpf', 'notch'];
const LFOS = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-glide'];
const LFO_FROM = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, pulse: 3, 'sample-hold': 4, random: 4, 'sample-glide': 5 };
const SUPER = ['supersaw', 'square', 'triangle', 'sine'];
const VOICES = ['mono', 'unison', 'poly', 'poly'];
const MOD = ['Chorus', 'Phaser', 'Flanger', 'SuperUnison'];
const step = (v, n) => Math.max(0, Math.min(n - 1, Math.floor((v * n + ((n - 1) >> 1)) / 32768)));
const raw = (i, n) => Math.floor((clamp(i, 0, n - 1) * FULL + ((n - 1) >> 1)) / (n - 1));
const cell = (row, col) => SYN + 0x60 + row * 4 + col; // rows: CycEnv, Env, LFO 1, LFO 2, Velo/AT, Wheel, Keyb; columns: Pitch, Wave, Timbre, Cutoff

export function presetToCommon(d) {
  const v = (id) => valueOf(d, id), u = (id) => Math.max(0, Math.min(1, v(id) / FULL)), b = (id) => Math.max(-1, Math.min(1, v(id) / FULL));
  const osc = (k) => {
    const o = SYN + 10 * k, table = k ? OSC2 : OSC1, type = table[step(v(o + 3), table.length)][0];
    const wave = type === 'Basic Waves' ? (u(o + 4) < 0.34 ? 'square' : 'saw') : type === 'SuperWave' ? SUPER[step(v(o + 4), 4)] : type === 'Noise' ? 'noise' : `rom:${type}`;
    const moved = type === 'SuperWave' ? 1 : 0;
    return { on: v(o + 10) > 0, wave, coarse: Math.trunc((v(o + 1) * 49) / 32768), fine: Math.trunc((v(o + 2) * 51) / 32768), level: u(o + 10), control1: u(o + 4 + moved), control2: u(o + 5 + moved) };
  };
  const env = { attack: u(SYN + 29), decay: u(SYN + 30), sustain: u(SYN + 31), release: u(SYN + 32) };
  const voicing = step(v(SYN + 79), 4), bend = step(v(SYN + 23), 12) + 1;
  const fx = {};
  for (let s = 0; s < 3; s++) {
    const o = FXS + 9 * s, type = FX[step(v(o + 1), FX.length)][0];
    if (step(v(o), 2) !== 1) continue;
    const slot = type === 'Delay' ? 'delay' : type === 'Reverb' ? 'reverb' : 'modulation';
    fx[slot] ??= { type: type.toLowerCase(), level: u(o + 4), ...(slot === 'delay' ? { time: u(o + 2), feedback: u(o + 3) } : {}) };
  }
  const lfo = (k) => { const o = SYN + 47 + 7 * k; return { wave: LFOS[step(v(o), 9)] ?? 'saw', rate: u(o + 1), fade: 0 }; };
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: voicing === 0 && step(v(SYN + 81), 2) ? 'legato' : VOICES[voicing], portamento: { on: v(SYN + 21) > 0, time: u(SYN + 21) }, bendUp: bend, bendDown: bend, octave: clamp(step(v(CTRL + 2), 7) - 3, -2, 2) },
    osc: [osc(0), osc(1)],
    pitch: { lfo1: b(cell(2, 0)), lfo2: b(cell(3, 0)), envDepth: b(cell(1, 0)) },
    filter: { type: FILTERS[step(v(SYN + 24), 7)], slope: 12, cutoff: u(SYN + 25), resonance: u(SYN + 26), envDepth: b(SYN + 27), lfo1: b(cell(2, 3)), lfo2: b(cell(3, 3)), keyTrack: b(cell(6, 3)), env },
    amp: { level: 1, env },
    lfo: [lfo(0), lfo(1)],
    effects: fx,
    velocity: { on: v(SYN + 35) > 0, depths: { level: u(SYN + 35) } },
    extra: { family: FAMILY, model: KNOBS, preset: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(AT.values)) },
  };
}

export function presetFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.preset) {
    const x = fromBase64(c.extra.preset);
    if (isPreset(x)) { r.mapped.push('the whole preset (the same instrument)'); return { data: x, report: r }; }
  }
  const d = Uint8Array.from(isPreset(base) ? base : initPreset());
  const U = (id, x, what) => { if (num(x)) { putValue(d, id, clamp(x * FULL, 0, FULL)); if (what) r.mapped.push(what); } };
  const B = (id, x, what) => { if (num(x)) { putValue(d, id, clamp(x * FULL, -FULL, FULL)); if (x && what) r.mapped.push(what); } };
  const S = (id, i, n, what) => { putValue(d, id, raw(i, n)); if (what) r.mapped.push(what); };

  const oscs = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  [0, 1].forEach((k) => {
    const at = SYN + 10 * k, o = oscs[k], table = k ? OSC2 : OSC1, N = table.length, find = (t) => table.findIndex((x) => x[0] === t);
    putValue(d, at + 10, o ? clamp((o.level ?? 1) * FULL, 0, FULL) : 0);
    if (!o) return;
    const w = String(o.wave || 'saw'), who = `Oscillator ${k + 1}`, own = w.startsWith('rom:') ? find(w.slice(4)) : -1;
    if (own >= 0) { S(at + 3, own, N, `${who} ${w.slice(4)}`); U(at + 4, o.control1); U(at + 5, o.control2); } else if (w === 'noise') S(at + 3, find('Noise'), N, `${who} noise`); else if (w === 'saw' || w === 'square' || w === 'pulse') {
      S(at + 3, 0, N, `${who} ${w}`); U(at + 4, w === 'saw' ? 0.5 : 0); U(at + 5, w === 'pulse' && num(o.pulseWidth) ? Math.abs(o.pulseWidth * 2 - 1) : 0); U(at + 6, 0);
    } else if (['supersaw', 'triangle', 'sine', 'triangle-mod'].includes(w)) {
      S(at + 3, find('SuperWave'), N, `${who} ${w}`); S(at + 4, w === 'supersaw' ? 0 : w === 'sine' ? 3 : 2, 4); U(at + 5, w === 'supersaw' ? o.control1 ?? 0.4 : 0); U(at + 6, w === 'supersaw' ? 0.6 : 0);
    } else { S(at + 3, 0, N); U(at + 4, 0.5); r.approximated.push(`${who} ${w.replace(/^\w+:/, '')} → Basic Waves`); }
    const t = num(o.coarse) ? clamp(o.coarse, -48, 48) : 0;
    putValue(d, at + 1, Math.round((t * FULL) / 48)); if (t) r.mapped.push(`${who} pitch`);
    if (num(o.fine)) { putValue(d, at + 2, Math.round((clamp(o.fine, -50, 50) * FULL) / 50)); if (o.fine) r.mapped.push(`${who} fine tuning`); }
  });
  if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
  if (c?.mix?.ring) r.dropped.push('Ring modulation');
  if (c?.mix?.crossMod) r.dropped.push('Cross modulation');

  const v = c?.voice || {};
  if (v.mode) { S(SYN + 79, v.mode === 'poly' ? 2 : v.mode === 'unison' ? 1 : 0, 4, `Voices: ${v.mode}`); S(SYN + 81, v.mode === 'legato' ? 1 : 0, 2); }
  if (v.portamento) U(SYN + 21, v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  if (num(v.bendUp)) { S(SYN + 23, Math.abs(v.bendUp) - 1, 12); (Math.abs(v.bendUp) > 12 || (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) ? r.approximated : r.mapped).push('Bend range'); }
  if (num(v.octave)) S(CTRL + 2, v.octave + 3, 7, v.octave ? 'Octave' : null);

  const f = c?.filter || {};
  if (f.type) { const i = FILTERS.indexOf(f.type); S(SYN + 24, Math.max(0, i), 7); (i < 0 || (f.slope && f.slope !== 12) ? r.approximated : r.mapped).push(`Filter ${f.type}`); }
  U(SYN + 25, f.cutoff, 'Cutoff'); U(SYN + 26, f.resonance, 'Resonance'); B(SYN + 27, f.envDepth, 'Envelope to cutoff');
  B(cell(2, 3), f.lfo1, 'LFO 1 to cutoff'); B(cell(3, 3), f.lfo2, 'LFO 2 to cutoff'); B(cell(6, 3), f.keyTrack, 'Keys to cutoff');
  const p = c?.pitch || {};
  B(cell(2, 0), p.lfo1, 'LFO 1 to pitch'); B(cell(3, 0), p.lfo2, 'LFO 2 to pitch'); B(cell(1, 0), p.envDepth, 'Envelope to pitch');
  const e = c?.amp?.env ?? f.env;
  if (e) {
    U(SYN + 29, e.attack, 'Attack'); U(SYN + 30, e.decay, 'Decay'); U(SYN + 31, e.sustain, 'Sustain'); U(SYN + 32, e.release, 'Release');
    if (f.env && c.amp?.env && JSON.stringify(f.env) !== JSON.stringify(c.amp.env)) r.dropped.push('Filter envelope (the amplifier\'s moves the filter)');
  }
  if (c?.amp?.pan && c.amp.pan !== 'off') r.dropped.push('Pan');
  (c?.lfo || []).forEach((l, i) => {
    if (!l) return;
    if (i > 1) { r.dropped.push(`LFO ${i + 1}`); return; }
    const o = SYN + 47 + 7 * i;
    if (l.wave) { S(o, LFO_FROM[l.wave] ?? 0, 9); (LFOS[LFO_FROM[l.wave]] === l.wave ? r.mapped : r.approximated).push(`LFO ${i + 1} ${l.wave}`); }
    if (num(l.rate)) { U(o + 1, l.rate, `LFO ${i + 1} rate`); S(o + 3, 0, 2); }
    if (l.fade) r.dropped.push(`LFO ${i + 1} fade`);
  });
  const lev = c?.velocity?.depths?.level ?? c?.velocity?.depths?.amp;
  if (num(lev)) { U(SYN + 35, c.velocity.on === false ? 0 : Math.abs(lev), 'Volume by velocity'); if (lev < 0) r.approximated.push('Volume by velocity: only upwards'); }
  if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  const fx = c?.effects || {}; const names = FX.map((x) => x[0]);
  const effect = (s, type, x, exact) => { const o = FXS + 9 * s; S(o, 1, 2); S(o + 1, names.indexOf(type), FX.length); putValue(d, o + 5, 0); U(o + 4, x.level); if (type === 'Delay') { U(o + 2, x.time); U(o + 3, x.feedback); } (exact ? r.mapped : r.approximated).push(`Effect ${x.type || type}`); };
  const on = (x) => x && (x.level ?? 0) > 0;
  [0, 1, 2].forEach((s) => { if (Object.keys(fx).length) S(FXS + 9 * s, 0, 2); });
  if (on(fx.modulation)) { const t = MOD.find((m) => String(fx.modulation.type).toLowerCase().includes(m.toLowerCase())) ?? names.find((m) => m.toLowerCase() === String(fx.modulation.type).toLowerCase()); effect(0, t ?? 'Chorus', fx.modulation, !!t); }
  if (on(fx.delay)) effect(1, 'Delay', fx.delay, true);
  if (on(fx.reverb)) effect(2, 'Reverb', fx.reverb, true);
  for (const [k, x] of Object.entries(fx)) if (!['modulation', 'delay', 'reverb'].includes(k) && on(x)) r.dropped.push(`Effect ${x.type || k}`);
  return { data: d, report: tidy(r) };
}
