// Waldorf RackAttack <-> the shared synth model (core/mainlib/common.js): a sound as a patch, a program as a drum kit.
//
// A sound: two oscillators (noise, hi-hat and crash samples and the audio input among their waves), a ring modulator, a
// filter with two modulations, volume and pan with one each, two envelopes and two LFOs chosen as sources. Each
// modulation has one source, so the shared model's extra ones are dropped and reported. A RackAttack sound or program
// comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';
import { LABELS } from './waldorf-rackattack-data.js';
import { PADS, SOUND, PROGRAM, soundAt, padName, cleanSound, cleanProgram, initSound } from './waldorf-rackattack-codec.js';
import { SHAPES, FILTERS, LFO_SHAPES } from './waldorf-rackattack-params.js';

const FAMILY = 'waldorf-rackattack';
const WAVES = ['triangle', 'sine', 'square', 'saw', 'sample-hold', 'noise', 'rom:HH Closed', 'rom:HH Open', 'rom:Crash', 'external', 'external', 'external'];
const TYPES = [null, 'lpf', 'bpf', 'hpf', 'notch', null, null, null];
const LW = ['sine', 'triangle', 'square', 'saw', 'random', 'sample-hold'];
const [ENV1, ENV2, LFO1, LFO2] = [0, 1, 2, 3];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// the deep modulations follow about the cube of the knob: half way is an eighth
const deep = (v) => Math.sign(v - 63.5) * Math.abs(bipolar(v)) ** 3;
const fromDeep = (x) => 64 + Math.round(Math.sign(x) * Math.cbrt(Math.min(1, Math.abs(x))) * 63);
const envOf = (d, at) => ({ attack: unit(d[at]), decay: unit(d[at + 1]), sustain: unit(d[at + 2]), release: unit(d[at + 3]) });
/** Semitones from middle C as the shared model counts them: the unit's C4 (90) sounds at the key it is played by, C3 = 60. */
const semitones = (d, at) => (d[at] - 90) * 2 + d[at + 1] / 64;
/** The label nearest to a name: the same words, or the drum it names. */
export function labelFor(name) {
  const t = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!t) return -1;
  const i = LABELS.findIndex((l) => l.toLowerCase().replace(/[^a-z0-9]/g, '') === t);
  if (i >= 0) return i;
  const WORDS = [[/bassdrum|bdrum|^bd|kick/, 'BassDrum 1'], [/rim/, 'Rim shot'], [/clap/, 'Hand Clap'], [/snare|^sd/, 'Snare 1'], [/pedal/, 'Hihat Ped.'], [/open.*h(i)?h|h(i)?h.*op|ohh/, 'Hihat Open'], [/hihat|hh/, 'Hihat Cls'],
    [/low.*tom|tom.*lo|ltom/, 'Tom Low'], [/hi.*tom|tom.*hi|htom/, 'Tom High'], [/tom/, 'Tom Mid'], [/crash/, 'Crash 1'], [/ride/, 'Ride Bell'], [/splash/, 'Splash'], [/cymbal/, 'Cymbal 1'], [/cowbell/, 'Cowbell'],
    [/conga/, 'Conga Mid'], [/bongo/, 'Bongo Mid'], [/maraca/, 'Maracas'], [/shaker/, 'Shaker'], [/tamb/, 'Tambourine'], [/clave/, 'Claves'], [/cabasa/, 'Cabasa'], [/agogo/, 'Agogo'], [/guiro/, 'Guiro 1'], [/bass/, 'Bass'], [/lead/, 'Lead 1'], [/pad/, 'Pad 1'], [/string/, 'Strings 1'], [/organ/, 'Organ'], [/bell/, 'Bell']];
  const hit = WORDS.find(([re]) => re.test(t));
  return hit ? LABELS.indexOf(hit[1]) : -1;
}

export function toCommon(d) {
  // the depth of source s in a group of [mod, control, source, control source] bytes
  const by = (at, s, f) => (d[at + 2] === s ? f(d[at]) : 0);
  const cut = (s) => clampUnit(by(43, s, deep) + by(47, s, deep));
  const vel = (at, f) => (d[at + 3] === 0 ? f(d[at + 1]) : 0);
  const level = d[56] === ENV2 ? vel(54, bipolar) : 0; // velocity to volume: envelope 2 by velocity, as the manual has it
  const osc = [[1, 26], [16, 27]].map(([at, level], i) => {
    const st = semitones(d, at + 1);
    return { on: d[level] > 0, wave: WAVES[d[at]] ?? 'sine', coarse: Math.round(st), fine: Math.round((st - Math.round(st)) * 100), level: unit(d[level]) };
  });
  const penv = d[7] < 2 ? d[7] : -1;
  const e = penv >= 0 ? envOf(d, penv ? 69 : 63) : null;
  const fenv = d[45] < 2 ? d[45] : d[49] < 2 ? d[49] : ENV1;
  const [a, b] = [unit(d[26]), unit(d[27])];
  return {
    model: COMMON_MODEL, kind: 'patch', name: LABELS[d[0]],
    voice: { mode: d[94] ? 'mono' : 'poly', portamento: { on: d[92] > 0 && d[92] < 4, time: unit(d[93]) } },
    osc,
    mix: { balance: a + b ? (b - a) / (a + b) : 0, ...(d[9] ? { crossMod: unit(d[9]) } : {}), ...(d[28] ? { ring: unit(d[28]) } : {}) },
    pitch: { lfo1: by(5, LFO1, deep), lfo2: by(5, LFO2, deep), envDepth: penv >= 0 ? deep(d[5]) : 0, ...(e ? { env: { attack: e.attack, decay: e.decay } } : {}) },
    filter: {
      ...(TYPES[d[38]] ? { type: TYPES[d[38]], slope: 12 } : {}), cutoff: d[38] ? unit(d[39]) : 1, resonance: d[38] ? unit(d[40]) : 0, keyTrack: (d[42] - 64) / 32,
      envDepth: cut(fenv), lfo1: cut(LFO1), lfo2: cut(LFO2), env: envOf(d, fenv ? 69 : 63),
    },
    amp: { level: unit(d[53]), lfo1: by(54, LFO1, bipolar), lfo2: by(54, LFO2, bipolar), env: envOf(d, 69), pan: d[58] === 64 ? 'off' : 'manual' },
    lfo: [{ wave: LW[d[76]], rate: unit(d[75]) }, { wave: LW[d[80]], rate: unit(d[79]) }],
    velocity: { on: level !== 0 || vel(43, deep) !== 0, depths: { cutoff: vel(43, deep), level } },
    ...(d[41] ? { effects: { modulation: { type: 'distortion', level: unit(d[41]) } } } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d.slice(0, SOUND)), match: hashBytes(d.slice(0, SOUND)) },
  };
}
const clampUnit = (v) => Math.max(-1, Math.min(1, v));
const feats = (labels, ids) => labels.map((label, value) => ({ value, label, id: ids[value] }));

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    r.mapped.push('the whole sound (the same instrument)');
    return { data: cleanSound(fromBase64(c.extra.sound)), report: r };
  }
  const d = cleanSound(base?.length === SOUND ? base : initSound());
  const choices = [];
  const U = (at, v, what) => { if (num(v)) { d[at] = fromUnit(v); if (what) r.mapped.push(what); } };
  const label = labelFor(c.name);
  if (label >= 0) { d[0] = label; r.mapped.push('Label'); } else if (c.name) r.approximated.push('Name: the unit has a list of labels');

  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const oscs = all.filter((o) => o.wave !== 'noise').slice(0, 2);
  const noise = all.find((o) => o.wave === 'noise');
  const bal = num(c.mix?.balance) ? c.mix.balance : 0;
  if (noise && oscs.length < 2) oscs.push(noise); else if (noise) r.dropped.push('Noise (both oscillators are in use)');
  if (all.length) {
    [[1, 26], [16, 27]].forEach(([at, level], i) => {
      const o = oscs[i];
      if (!o) { d[level] = 0; return; }
      const name = `Oscillator ${i + 1}`;
      const wave = o.wave === 'pulse' ? 'square' : o.wave || 'saw';
      d[at] = placeFeatureReported(r, choices, `${name} shape`, 'osc-wave', wave, feats(SHAPES, WAVES), 'saw', { param: `b${at}` });
      if (o.wave === 'pulse' && num(o.pulseWidth) && Math.abs(o.pulseWidth - 1) > 0.1) r.approximated.push(`${name} pulse → square`);
      const st = (o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0) + (o.fine || 0) / 100;
      const steps = clamp(st * 64, -90 * 128, 37 * 128 + 127);
      d[at + 1] = 90 + Math.floor(steps / 128); d[at + 2] = steps - Math.floor(steps / 128) * 128;
      r.mapped.push(`${name} pitch`);
      d[level] = fromUnit(num(o.level) ? o.level : o === noise ? 1 : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)); r.mapped.push(`${name} level`);
      if (o.pwmDepth) r.dropped.push('Pulse width modulation');
      if (o.sync) r.dropped.push('Oscillator sync');
    });
    if (all.filter((o) => o.wave !== 'noise').length > 2) r.dropped.push('Oscillators beyond two');
    d[9] = 0; d[28] = 0;
    U(9, c.mix?.crossMod, 'FM depth'); U(28, c.mix?.ring, 'Ring modulator');
  }
  const v = c.voice || {};
  if (v.portamento) { d[92] = v.portamento.on === false ? 0 : 1; U(93, v.portamento.time, 'Glide'); if (d[92]) r.approximated.push('Glide → only between tied notes'); }
  if (v.mode && v.mode !== 'poly') r.approximated.push(`${v.mode === 'unison' ? 'Unison' : 'One voice'} → put the sound in an XOR group for one voice`);
  if (num(v.bendUp) || num(v.bendDown)) r.dropped.push('Pitch bend range');

  const env = (at, x, what) => { if (!x) return; [x.attack, x.decay, x.sustain, x.release].forEach((y, i) => { if (num(y)) d[at + i] = fromUnit(y); }); r.mapped.push(what); };
  const f = c.filter || {}, a = c.amp || {}, p = c.pitch || {};
  // one modulation takes one source: the deepest wins
  const pick = (list, what) => {
    const on = list.filter(([, x]) => num(x) && x).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
    return { first: on[0], second: on[1], rest: on.slice(what === 'cutoff' ? 2 : 1).map(([, , n]) => `${n} to ${what}`) };
  };
  if (c.filter) {
    const type = f.type ? placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats(FILTERS, TYPES).filter((x) => x.id), 'lpf', { param: 'b38' }) : 1;
    d[38] = type;
    if (f.slope && f.slope !== 12) r.approximated.push(`${f.slope} dB slope → the unit's own`);
    U(39, f.cutoff, 'Cutoff'); U(40, f.resonance, 'Resonance');
    if (num(f.keyTrack)) { d[42] = clamp(64 + f.keyTrack * 32, 0, 127); r.mapped.push('Filter keytrack'); }
    env(63, f.env, 'Filter envelope (envelope 1)');
    const m = pick([[ENV1, f.envDepth, 'Envelope'], [LFO1, f.lfo1, 'LFO 1'], [LFO2, f.lfo2, 'LFO 2']], 'cutoff');
    [[43, m.first], [47, m.second]].forEach(([at, x]) => { d[at] = x ? fromDeep(x[1]) : 64; if (x) { d[at + 2] = x[0]; r.mapped.push(`${x[2]} to cutoff`); } });
    r.dropped.push(...m.rest);
  }
  if (c.amp) {
    U(53, a.level, 'Volume'); env(69, a.env, 'Volume envelope (envelope 2)');
    // envelope 2 always shapes the volume; its modulation takes one source, velocity (below) before an LFO
    const m = pick([[LFO1, a.lfo1, 'LFO 1'], [LFO2, a.lfo2, 'LFO 2']], 'volume');
    const byVelocity = c.velocity?.on !== false && c.velocity?.depths?.level;
    if (m.first && byVelocity) r.dropped.push('LFO to volume (velocity uses the modulation)');
    d[54] = m.first && !byVelocity ? fromBipolar(m.first[1]) : 64;
    if (m.first && !byVelocity) { d[56] = m.first[0]; r.mapped.push(`${m.first[2]} to volume`); }
    r.dropped.push(...m.rest);
    if (a.pan && a.pan !== 'off') r.dropped.push('Pan position (not in the shared model)');
  }
  if (c.pitch) {
    const m = pick([[ENV1, p.envDepth, 'Envelope'], [LFO1, p.lfo1, 'LFO 1'], [LFO2, p.lfo2, 'LFO 2']], 'pitch');
    for (const at of [5, 20]) { d[at] = m.first ? fromDeep(m.first[1]) : 64; if (m.first) d[at + 2] = m.first[0]; }
    if (m.first) r.mapped.push(`${m.first[2]} to pitch`);
    if (m.first?.[0] === ENV1) { if (c.filter?.env) r.approximated.push('Pitch envelope → envelope 1 (shared with the filter)'); else env(63, { ...p.env, sustain: 0 }, 'Pitch envelope (envelope 1)'); }
    r.dropped.push(...m.rest);
  }
  (c.lfo || []).slice(0, 2).forEach((x, i) => {
    if (!x) return;
    const at = i ? 79 : 75;
    U(at, x.rate, `LFO ${i + 1} speed`);
    if (x.wave) d[at + 1] = placeFeatureReported(r, choices, `LFO ${i + 1} shape`, 'lfo-wave', x.wave, feats(LFO_SHAPES, LW), 'triangle', { param: `b${at + 1}` });
    d[at + 2] = 0;
    if (x.fade) r.dropped.push(`LFO ${i + 1} fade`);
  });
  const vel = c.velocity;
  if (vel?.depths) {
    const on = vel.on !== false;
    if (num(vel.depths.level)) { d[55] = fromBipolar(on ? vel.depths.level : 0); if (on && vel.depths.level) { d[56] = ENV2; d[57] = 0; } r.mapped.push('Volume by velocity'); }
    if (num(vel.depths.cutoff)) { d[44] = fromDeep(on ? vel.depths.cutoff : 0); d[46] = 0; r.mapped.push('Cutoff by velocity'); }
  }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || !((e.level ?? 0) > 0)) continue;
    if (/dist|drive|fuzz/i.test(String(e.type)) && !d[41]) U(41, e.level, 'Drive');
    else r.dropped.push(`Effect ${e.type || k} (the effects belong to the program)`);
  }
  return { data: cleanSound(d), report: tidy(r), choices };
}

// ------------------------------------------------------------------ a program as a drum kit
export const programName = (d) => String.fromCharCode(...d.slice(1, 17)).trim();
const BASE_KEY = 36;
export function programToCommon(d) {
  const notes = Array.from({ length: PADS }, (_, n) => {
    const s = d.slice(soundAt(n), soundAt(n) + SOUND);
    return { note: BASE_KEY + n, label: padName(n, s[0]), sound: LABELS[s[0]], level: unit(s[53]), pan: (s[58] - 64) / 64, tune: s[89] - 64, muteGroup: s[94] };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: programName(d), notes, extra: { family: FAMILY, model: FAMILY, program: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
}
export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.program) {
    const src = fromBase64(c.extra.program);
    if (src.length === PROGRAM) { r.mapped.push('the whole program (the same instrument)'); return { data: cleanProgram(src), report: r }; }
  }
  const d = cleanProgram(base);
  if (c?.name) {
    const text = String(c.name).normalize('NFD').replace(/[^\x20-\x7e]/g, '').slice(0, 16).padEnd(16);
    for (let i = 0; i < 16; i++) d[1 + i] = text.charCodeAt(i);
    r.mapped.push('Name');
  }
  let count = 0;
  for (const x of c?.notes || []) {
    const n = (x?.note ?? -1) - BASE_KEY;
    if (!(n >= 0 && n < PADS)) { if (num(x?.note)) r.dropped.push(`Note ${x.note} (the sounds are on notes 36-59)`); continue; }
    const at = soundAt(n);
    if (num(x.level)) d[at + 53] = fromUnit(x.level);
    if (num(x.pan)) d[at + 58] = clamp(64 + x.pan * 64, 0, 127);
    if (num(x.muteGroup)) { d[at + 94] = x.muteGroup >= 0 && x.muteGroup < 4 ? x.muteGroup : 0; if (x.muteGroup > 3) r.dropped.push(`Mute group ${x.muteGroup} (three XOR groups)`); }
    const label = labelFor(x.sound ?? x.name ?? x.label);
    if (label >= 0) d[at] = label;
    count++;
  }
  if (count) { r.mapped.push(`${count} sounds: label, volume, pan`); r.approximated.push('The sounds themselves stay as they were: drum samples are not synth sounds'); }
  return { data: d, report: tidy(r) };
}
