// Waldorf Pulse 2 sound <-> the shared synth model (core/mainlib/common.js), and first-Pulse program -> Pulse 2 sound.
//
// Three analog oscillators, noise, a filter with four types, Envelope F on the cutoff and Envelope A on the volume, two
// LFOs reached through eight free modulations, one voice (the PARA shapes play chords). A Pulse 2 sound comes back
// exactly from `extra`; a program of the first Pulse is converted as the Pulse 2's own OS converts it (0EA08), with what
// that leaves wrong put right (see fromPulse).

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';
import { PARAMS, SIZE, STEPS_AT, clean, initSound } from './waldorf-pulse2-params.js';
import { RHYTHMS } from './waldorf-pulse-common.js';
import { byteName, cleanName } from '../generic/namefield.js';

const FAMILY = 'waldorf-pulse2';
const PULSE = 'waldorf-pulse';
const LFO = [1, 4];
const [ENVF, ENVA] = [6, 7];
const T = { pitch: 0, pw1: 4, pw2: 5, cutoff: 10, volume: 12, envF: 18, envA: 19 };
const SLOT = (n) => 54 + 3 * n;
export const NAME = { ...byteName({ at: 113, length: 14 }), upper: true, allow: (c) => (c >= 32 && c <= 0x5f) || c === 0x7c, help: 'The unit has no small letters' };
const named = (d, name) => { if (name) NAME.set(d, cleanName(name, NAME)); return d; };
const CENTS = 100 / 128;

// ------------------------------------------------------------------ the first Pulse
/** [byte of the old program (0-68), byte here], as the OS copies them (11190). */
export const PULSE_MAP = [[0, 2], [1, 3], [2, 0], [3, 1], [4, 8], [5, 9], [6, 6], [7, 7], [8, 16], [9, 10], [10, 14], [11, 15], [12, 12], [13, 5], [14, 11], [15, 17], [16, 51], [17, 18], [18, 19], [19, 20], [20, 21],
  [21, 24], [22, 25], [23, 26], [24, 27], [26, 29], [27, 30], [28, 31], [29, 32], [30, 33], [32, 35], [35, 22], [36, 23], [37, 85], [37, 86], ...Array.from({ length: 12 }, (_, i) => [38 + i, 54 + i]),
  [50, 36], [51, 37], [52, 39], [53, 38], [54, 41], [55, 42], [56, 46], [57, 44], [58, 47], [61, 43], [62, 52], [63, 53], [64, 50], [33, 67], [34, 66], [59, 70], [60, 69]];
/** The OS's own conversion, byte for byte (without the name it gives). */
export function osConversion(old) {
  const o = initSound();
  o[71] = 10; o[127] = 8;
  for (const [a, b] of PULSE_MAP) o[b] = old[a];
  if (old[25] !== 64) o.set([9, old[25], T.envF], 72);
  if (old[31] !== 64) o.set([9, old[31], T.envA], 75);
  o[23] = old[35] ? o[23] + 1 : 0;
  const t = o[22];
  o[22] = t < 33 ? (t >> 1) + 16 : t < 65 ? ((t - 32) * 18 >> 5) + 32 : t < 97 ? ((t - 64) * 5 >> 5) + 50 : t < 123 ? ((t - 96) * 12 >> 5) + 55 : [70, 80, 117, 119, 120][t - 123];
  const width = (v) => { for (let k = 1; k < 128; k++) if (k * k > 128 * v) return Math.max(1, k) - 1 || 8; return 127; };
  o[1] = width(o[1]); o[7] = width(o[7]);
  return o;
}

// The old arpeggiator's rhythms of long and short steps in turn: here a clock with swing. The others are steps with rests.
const PAIRS = { 13: [12, 81], 14: [12, 72], 15: [9, 81] };

/** A program of the first Pulse (its 69 bytes) -> {data, report}. */
export function fromPulse(old) {
  const r = emptyReport();
  const d = osConversion(old);
  r.mapped.push('the whole program, as the Pulse 2 converts it');
  // what the OS copies wrongly: values that mean something else here
  if (old[2] > 2) d[0] = 2;
  if (old[18] > 4) { d[19] = old[18] + 1; r.approximated.push('LFO 1 clocked: check its speed'); }
  if (old[6] === 3) r.approximated.push('Oscillator 2 cross modulation → x3 PWM');
  if (old[12] > 2) { d[12] = 2; d[17] = 0; }
  if (old[65]) {
    if (!d[17]) { d[12] = 3; d[17] = old[65]; r.mapped.push('External input (oscillator 3)'); } else r.dropped.push('External input (oscillator 3 is in use)');
  }
  if (old[66] && old[67] !== 64) r.dropped.push('CV 2 output');
  if (old[52] > 15) {
    const k = (old[52] & 31) - 16;
    const pair = PAIRS[k];
    if (pair) { [d[39], d[88]] = pair; r.mapped.push('Arpeggiator rhythm (clock and swing)'); }
    else {
      d[39] = 12;
      let at = 0;
      for (const n of RHYTHMS[k]) { for (let i = 0; i < n / 6; i++) d[STEPS_AT + at++] = i ? 0x30 : 0x32; }
      d[106] = 15;
      if (old[50]) r.approximated.push('Arpeggiator rhythm → steps with rests: a rest skips a note of the arpeggio');
    }
  }
  if (!old[53]) { d[38] = 37; if (old[50]) r.approximated.push('Arpeggiator on MIDI clock: set Clock on the Global page to Auto or External'); }
  NAME.set(d, 'PULSE');
  return { data: clean(d), report: tidy(r), choices: [] };
}

// ------------------------------------------------------------------ the shared model
const { get, set: put } = paramIO(PARAMS);
const g = (d, b) => get(d, `p${b}`);
const W1 = ['pulse', 'saw', 'triangle', 'pulse', 'supersaw', 'supersaw', 'pulse', 'pulse', 'square', 'square'];
const W2 = ['pulse', 'saw', 'triangle', 'pulse', 'pulse'];
const W3 = ['square', 'saw', 'triangle', 'external', 'feedback'];
const LW = ['sine', 'triangle', 'saw', 'square', 'sample-hold'];
const TYPES = [['lpf', 24], ['lpf', 12], ['bpf', 12], ['hpf', 12]];
const opts = (b) => PARAMS.find((p) => p.key === `p${b}`).options;
const OSC = [
  { shape: 0, pw: 1, semi: 2, det: 3, level: 5, waves: W1, offer: 3, dest: T.pw1 },
  { shape: 6, pw: 7, semi: 8, det: 9, level: 11, waves: W2, offer: 3, dest: T.pw2 },
  { shape: 12, pw: null, semi: 14, det: 15, level: 17, waves: W3, offer: 3 },
];

export function toCommon(d) {
  const mods = Array.from({ length: 8 }, (_, n) => ({ src: d[SLOT(n)], amt: d[SLOT(n) + 1], dst: d[SLOT(n) + 2] })).filter((m) => m.src && m.amt !== 64);
  const depth = (src, dst) => { const m = mods.find((x) => x.src === src && x.dst === dst); return m ? bipolar(m.amt) : 0; };
  const env = (at) => ({ attack: unit(d[at]), decay: unit(d[at + 1]), sustain: unit(d[at + 2]), release: unit(d[at + 3]) });
  const osc = OSC.map((o, i) => ({
    on: d[o.level] > 0, wave: o.waves[d[o.shape]] ?? 'pulse', coarse: d[o.semi] - 64, fine: Math.round((d[o.det] - 64) * CENTS), level: unit(d[o.level]),
    ...(o.pw !== null ? { pulseWidth: unit(d[o.pw]), pwmDepth: Math.max(...LFO.map((s) => Math.abs(depth(s, o.dest)))) } : {}),
    ...(i === 0 && W1[d[0]] === 'supersaw' ? { control1: unit(d[78]) } : {}), ...(i === 1 ? { sync: d[16] === 1 } : {}),
  }));
  if (d[51]) osc.push({ on: true, wave: 'noise', level: unit(d[51]) });
  const [l1, l2] = [unit(d[5]), unit(d[11])];
  const penv = [ENVF, ENVA].find((s) => depth(s, T.pitch));
  const [type, slope] = TYPES[d[45]] ?? TYPES[0];
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: d[0] > 7 ? 'poly' : 'mono', legato: d[29] < 2 && d[35] < 2, portamento: { on: d[23] > 0, time: unit(d[22]) }, bendUp: d[85], bendDown: d[86] },
    osc,
    mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0 },
    pitch: { lfo1: depth(LFO[0], T.pitch), lfo2: depth(LFO[1], T.pitch), envDepth: penv ? depth(penv, T.pitch) : 0, ...(penv ? { env: { attack: unit(d[penv === ENVF ? 24 : 30]), decay: unit(d[penv === ENVF ? 25 : 31]) } } : {}) },
    filter: { type, slope, cutoff: unit(d[42]), resonance: unit(d[43]), keyTrack: (d[46] - 64) / 32, envDepth: bipolar(d[44]), lfo1: depth(LFO[0], T.cutoff), lfo2: depth(LFO[1], T.cutoff), env: env(24) },
    amp: { level: unit(d[52]), lfo1: depth(LFO[0], T.volume), lfo2: depth(LFO[1], T.volume), env: env(30), pan: d[50] === 64 ? 'off' : 'manual' },
    lfo: [{ wave: LW[d[19] % 5], rate: unit(d[18]) }, { wave: 'triangle', rate: unit(d[20]), fade: unit(d[21]) }],
    velocity: { on: d[47] !== 64 || d[53] !== 64, depths: { cutoff: bipolar(d[47]), level: bipolar(d[53]) } },
    ...(d[48] && d[49] ? { effects: { modulation: { type: 'distortion', level: unit(d[48]) } } } : {}),
    extra: { family: FAMILY, model: 'waldorf-pulse2', sound: toBase64(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) },
  };
}

export function fromCommon(c, base) {
  if (c.extra?.family === FAMILY && c.extra.sound) {
    const r = emptyReport();
    r.mapped.push('the whole sound (the same instrument)');
    return { data: clean(fromBase64(c.extra.sound)), report: r };
  }
  if (c.extra?.family === PULSE && c.extra.program) { const o = fromPulse(fromBase64(c.extra.program)); named(o.data, c.name); return o; }

  const d = Uint8Array.from(base);
  const r = emptyReport();
  const choices = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const set = (b, v, what) => { put(d, `p${b}`, v); if (what) r.mapped.push(what); };
  const U = (b, v, what) => { if (num(v)) set(b, fromUnit(v), what); };
  const B = (b, v, what) => { if (num(v)) set(b, fromBipolar(v), what); };
  const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);

  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const noise = all.find((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o.wave !== 'noise');
  const bal = num(c.mix?.balance) ? c.mix.balance : 0;
  const level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
  if (all.length) {
    OSC.forEach((to, i) => {
      const o = oscs[i];
      const name = `Oscillator ${i + 1}`;
      if (!o) { set(to.level, 0); return; }
      const wave = i < 2 && o.wave === 'square' ? 'pulse' : i === 2 && o.wave === 'pulse' ? 'square' : o.wave || 'saw';
      const feats = opts(to.shape).filter(([v]) => v < to.offer || (i === 0 && v === 4)).map(([value, label]) => ({ value, label, id: to.waves[value] }));
      const back = o.wave === 'sine' || o.wave === 'triangle-mod' ? 'triangle' : 'saw';
      set(to.shape, placeFeatureReported(r, choices, `${name} shape`, 'osc-wave', wave, feats, back, { param: `p${to.shape}` }));
      const cents = semi(o.coarse) * 100 + (o.fine || 0);
      const st = Math.round(cents / 100);
      set(to.semi, 64 + st, `${name} pitch`);
      if (st < -48 || st > 48) r.approximated.push(`${name} pitch → ±48 semitones`);
      set(to.det, 64 + Math.round((cents - st * 100) / CENTS), `${name} detune`);
      set(to.level, fromUnit(level(o, i)), `${name} level`);
      if (to.pw !== null) U(to.pw, o.wave === 'square' && !num(o.pulseWidth) ? 1 : o.pulseWidth, `${name} pulse width`);
      else if (num(o.pulseWidth) && o.wave === 'pulse') r.dropped.push('Oscillator 3 pulse width (always square)');
      if (i === 0 && d[0] === 4) U(78, o.control1, 'Unison detune');
    });
    if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
    set(13, 0);
    set(51, noise ? fromUnit(noise.level ?? 1) : 0, noise ? 'Noise level' : null);
    const synced = oscs.some((o) => o.sync);
    set(16, synced ? 1 : 0, 'Sync');
    if (synced) r.approximated.push('Sync: on the Pulse 2 oscillator 2 follows oscillator 3');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (c.mix?.ring) r.dropped.push('Ring modulator');
  }

  const v = c.voice || {};
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push(`${v.mode === 'poly' ? 'Polyphonic' : 'Unison'} → one voice${v.mode === 'poly' ? ' (the shapes Para-8 and Para-4 of oscillator 1 play chords)' : ''}`);
  if (v.portamento) { set(23, v.portamento.on === false ? 0 : 1, 'Glide'); U(22, v.portamento.time, 'Glide rate'); }
  if (num(v.bendUp)) set(85, Math.abs(v.bendUp), 'Bend up');
  if (num(v.bendDown)) set(86, Math.abs(v.bendDown), 'Bend down');
  if (v.legato !== undefined || v.mode === 'legato') { const t = v.legato || v.mode === 'legato' ? 0 : 2; set(29, t); set(35, t, 'Envelope triggers'); }

  if (c.pitch || c.filter || c.amp || c.osc) for (let n = 0; n < 8; n++) d.set([0, 64, 0], SLOT(n));
  let used = 0;
  const route = (src, dst, amt, what) => {
    if (!num(amt) || !amt) return;
    if (used > 7) { r.dropped.push(`${what} (all modulations in use)`); return; }
    const b = SLOT(used++);
    set(b, src); set(b + 1, fromBipolar(amt), what); set(b + 2, dst);
  };
  const env = (at, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(at + i, x)); r.mapped.push(what); };
  const f = c.filter || {};
  if (f.type) {
    const slope = f.slope && f.slope < 18 ? 12 : 24;
    const k = TYPES.findIndex(([t, s]) => t === f.type && (f.type !== 'lpf' || s === slope));
    set(45, k < 0 ? 0 : k);
    if (k < 0) r.approximated.push(`Filter ${f.type} → low pass`);
    else if (f.slope && TYPES[k][1] !== f.slope) r.approximated.push(`${f.slope} dB slope → ${TYPES[k][1]} dB`);
    else r.mapped.push('Filter type');
  }
  U(42, f.cutoff, 'Cutoff'); U(43, f.resonance, 'Resonance'); B(44, f.envDepth, 'Cutoff by Envelope F');
  if (num(f.keyTrack)) set(46, 64 + Math.round(f.keyTrack * 32), 'Cutoff keytrack');
  env(24, f.env, 'Filter envelope (Envelope F)');
  const a = c.amp || {};
  U(52, a.level, 'Volume'); env(30, a.env, 'Volume envelope (Envelope A)');
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan position (not in the shared model)');
  const p = c.pitch || {};
  route(LFO[0], T.pitch, p.lfo1, 'LFO 1 to pitch'); route(LFO[1], T.pitch, p.lfo2, 'LFO 2 to pitch');
  route(LFO[0], T.cutoff, f.lfo1, 'LFO 1 to cutoff'); route(LFO[1], T.cutoff, f.lfo2, 'LFO 2 to cutoff');
  route(LFO[0], T.volume, a.lfo1, 'LFO 1 to volume'); route(LFO[1], T.volume, a.lfo2, 'LFO 2 to volume');
  if (p.envDepth) { route(ENVF, T.pitch, p.envDepth, 'Envelope F to pitch'); r.approximated.push('Pitch envelope → Envelope F (shared with the filter)'); }
  oscs.slice(0, 2).forEach((o, i) => route(LFO[1], i ? T.pw2 : T.pw1, o.pwmDepth, `LFO 2 to pulse width ${i + 1}`));

  const [x1, x2] = c.lfo || [];
  if (x1) {
    U(18, x1.rate, 'LFO 1 speed');
    if (x1.wave) set(19, placeFeatureReported(r, choices, 'LFO 1 shape', 'lfo-wave', x1.wave, opts(19).slice(0, 5).map(([value, label]) => ({ value, label, id: LW[value] })), 'triangle', { param: 'p19' }));
    if (x1.fade) r.dropped.push('LFO 1 fade');
  }
  if (x2) { U(20, x2.rate, 'LFO 2 speed'); U(21, x2.fade, 'LFO 2 delay'); if (x2.wave && x2.wave !== 'triangle') r.approximated.push(`LFO 2 ${x2.wave} → its fixed triangle`); }
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(47, on ? vel.depths.cutoff : 0, 'Cutoff by velocity'); B(53, on ? vel.depths.level : 0, 'Volume by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || !((e.level ?? 0) > 0)) continue;
    if (/dist|drive|fuzz/i.test(String(e.type)) && !d[48]) { set(49, 1); U(48, e.level, 'Drive'); } else r.dropped.push(`Effect ${e.type || k} (no effects on the Pulse 2)`);
  }
  return { data: named(d, c.name), report: tidy(r), choices };
}
