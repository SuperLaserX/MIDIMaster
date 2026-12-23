// Moog Taurus 3 preset <-> the shared synth model (core/mainlib/common.js).
//
// One voice of two sawtooth oscillators with a common octave switch, a 24 dB ladder low-pass, two envelopes of
// attack and decay (the volume's with a sustain level), one LFO to pitch and filter, glide and an arpeggiator. The ranges of
// B freq (an octave) and Beat (50 cents) and of the envelope times are the owner's manual's. A preset comes back exactly
// within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { PSIZE, BEND, MIN_BPM, MAX_BPM, presetName, putName, initPreset, presetParams } from './moog-t3-format.js';

const FAMILY = 'moog-taurus-3';
const FULL = 4095;
const LFO = { 5: 'square', 6: 'triangle', 3: 'saw', 2: 'saw-down' }; // RAMP rises, SAW falls
const LFO_AT = { square: 5, pulse: 5, triangle: 6, sine: 6, saw: 3, 'saw-up': 3, 'saw-down': 2 };
const closest = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

export function toCommon(d) {
  const io = paramIO(presetParams);
  const g = (k) => io.get(d, k), u = (k) => unit(g(k), FULL);
  const mix = u('w23'), octave = (g('w1f') - 1) * 12;
  const tune = bipolar(g('w20'), 2048, 2047) * 12, coarse = Math.round(tune);
  return {
    model: COMMON_MODEL, kind: 'patch', name: presetName(d),
    voice: { mode: g('w1d') === 1 ? 'legato' : 'mono', portamento: { on: !!g('w31'), time: u('w32') }, bendUp: BEND[g('w2d')], bendDown: BEND[g('w2e')], octave: g('w22') },
    osc: [
      { wave: 'saw', coarse: octave, fine: 0, level: Math.min(1, 2 * (1 - mix)) },
      { wave: 'saw', coarse: octave + coarse, fine: Math.round((tune - coarse) * 100 + bipolar(g('w21'), 2048, 2047) * 50), level: Math.min(1, 2 * mix) },
    ],
    pitch: { lfo1: u('w29'), target: 'osc1+2' },
    filter: { type: 'lpf', slope: 24, cutoff: u('w26'), resonance: u('w27'), envDepth: u('w1c'), lfo1: u('w28'), env: { attack: u('w1a'), decay: u('w1b'), sustain: 0, release: u('w1b') } },
    amp: { env: { attack: u('w17'), decay: u('w18'), sustain: u('w19'), release: g('w2f') ? u('w18') : 0 } },
    lfo: [{ wave: LFO[g('w2c')] ?? null, rate: u('w2a') }],
    velocity: { on: g('w25') !== 64 || g('w24') !== 64, depths: { level: bipolar(g('w25'), 64, 64), cutoff: bipolar(g('w24'), 64, 64) } },
    tempo: g('w36') / 10,
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(2, PSIZE - 2)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.preset) {
    const d = Uint8Array.from(base);
    d.set(fromBase64(c.extra.preset).subarray(0, PSIZE));
    r.mapped.push('the whole preset (the same instrument)');
    return { data: d, report: r };
  }
  const d = initPreset();
  const io = paramIO(presetParams, r);
  const put = (k, v, what) => { if (Number.isFinite(v)) io.set(d, k, v, what); };
  const level = (k, v, what) => { if (Number.isFinite(v)) put(k, fromUnit(v, FULL), what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const tones = oscs.filter((o) => o.wave !== 'noise');
  if (tones.length < oscs.length) r.dropped.push('Noise');
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two`);
  tones.slice(0, 2).forEach((o, i) => { const w = String(o.wave ?? 'saw'); if (w !== 'saw') r.approximated.push(`Oscillator ${i ? 'B' : 'A'}: ${w.replace(/^rom:/, '')} → sawtooth, the only wave`); });
  const semis = (o) => (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
  if (tones.length) {
    const a = semis(tones[0]), oct = clamp(a / 12, -1, 1);
    put('w1f', oct + 1, 'Octave');
    if (Math.abs(a - oct * 12) >= 0.5) r.approximated.push('Oscillator A tuning: octaves only');
    const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
    const la = (tones[0].level ?? 1) * Math.min(1, 1 - balance), lb = tones[1] ? (tones[1].level ?? 1) * Math.min(1, 1 + balance) : 0;
    put('w23', la + lb > 0 ? (FULL * lb) / (la + lb) : 2048, 'Oscillator mix');
    if (tones[1]) {
      const rest = semis(tones[1]) - oct * 12, coarse = Math.round(rest);
      put('w20', fromBipolar(coarse / 12, 2048, 2047, FULL), 'Oscillator B tuning');
      put('w21', fromBipolar(((rest - coarse) * 100) / 50, 2048, 2047, FULL), 'Oscillator B tuning');
      if (Math.abs(rest) > 12.5) r.approximated.push('Oscillator B tuning: beyond the unit\'s octave');
    }
    if (tones.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  }
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter: ${f.type} → low-pass`);
  if (Number.isFinite(f.slope) && f.slope !== 24) r.approximated.push(`Filter: ${f.slope} dB → 24 dB`);
  level('w26', f.cutoff, 'Cutoff'); level('w27', f.resonance, 'Resonance');
  if (Number.isFinite(f.keyTrack) && f.keyTrack > 0) r.dropped.push('Filter key tracking');
  if (Number.isFinite(f.envDepth)) { level('w1c', Math.max(0, f.envDepth), 'Filter envelope amount'); if (f.envDepth < 0) r.dropped.push('Negative filter envelope'); }
  if (f.env) {
    level('w1a', f.env.attack, 'Filter envelope'); level('w1b', f.env.decay, 'Filter envelope');
    if (f.env.sustain > 0.02) r.dropped.push('Filter envelope sustain');
  }
  const e = c.amp?.env;
  if (e) {
    level('w17', e.attack, 'Volume envelope'); level('w19', e.sustain, 'Volume envelope');
    // one Decay knob for decay and release
    const held = e.sustain >= 0.98 && e.release > 0.02;
    level('w18', held ? e.release : e.decay, 'Volume envelope');
    put('w2f', e.release > 0.02 ? 1 : 0, 'Decay switch');
    if (!held && Number.isFinite(e.release) && e.release > 0.02 && Math.abs(e.release - e.decay) > 0.02) r.approximated.push('Volume release: the unit uses its decay time');
  }
  const l = c.lfo?.[0];
  if (l) {
    level('w2a', l.rate, 'LFO rate');
    if (l.wave) { put('w2c', LFO_AT[l.wave] ?? 6, 'LFO wave'); if (LFO_AT[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`LFO wave ${l.wave} → triangle`); }
  }
  for (const [k, v, what] of [['w29', c.pitch?.lfo1, 'LFO to pitch'], ['w28', f.lfo1, 'LFO to filter']]) if (Number.isFinite(v)) { level(k, Math.abs(v), what); if (v < 0) r.approximated.push(`${what}: the unit has no negative amount`); }
  if (c.lfo?.length > 1 && c.lfo[1]?.rate != null) r.dropped.push('LFO 2');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  const v = c.voice || {};
  if (v.portamento) { put('w31', v.portamento.on ? 1 : 0, 'Glide'); level('w32', v.portamento.time, 'Glide rate'); }
  if (Number.isFinite(v.bendUp)) put('w2d', closest(BEND, Math.abs(v.bendUp)), 'Pitch bend range');
  if (Number.isFinite(v.bendDown)) put('w2e', closest(BEND, Math.abs(v.bendDown)), 'Pitch bend range');
  if (Number.isFinite(v.octave)) { put('w22', v.octave > 0 ? 1 : 0, 'Octave'); if (v.octave < 0) r.dropped.push('Octave down'); }
  if (v.mode === 'legato') put('w1d', 1, 'Triggering');
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  const vel = c.velocity;
  if (vel && vel.on !== false) {
    if (Number.isFinite(vel.depths?.level)) put('w25', fromBipolar(vel.depths.level, 64, 64, 127), 'Velocity to volume');
    if (Number.isFinite(vel.depths?.cutoff)) put('w24', fromBipolar(vel.depths.cutoff, 64, 64, 127), 'Velocity to cutoff');
  }
  if (Number.isFinite(c.tempo)) put('w36', clamp(c.tempo * 10, MIN_BPM, MAX_BPM), 'Tempo');
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects');
  return { data: putName(d, c.name || 'NEW'), report: tidy(r) };
}
