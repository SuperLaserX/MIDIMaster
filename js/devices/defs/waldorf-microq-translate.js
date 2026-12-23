// Waldorf Micro Q sounds, multis and drum maps <-> the shared synth model (core/mainlib/common.js).
//
// A sound: three oscillators, ring modulation, noise, two filters, four envelopes, three LFOs, 16 modulations, two effects. A sound
// comes back exactly from `extra`; what the shared model has no word for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { SOUND, MULTI, DRUM, INSTRUMENTS, DRUMS, instAt, drumAt, soundSlot, cleanSound, cleanMulti, cleanDrum, initSound, initMulti, initDrum } from './waldorf-microq-codec.js';
import { soundToMicroQ, multiToMicroQ, drumToMicroQ } from './waldorf-q-convert.js';

export const FAMILY = 'waldorf-microq';
export const Q_FAMILY = 'waldorf-q'; // the Q and Q+: waldorf-q-translate.js
/** The Q's data as the Micro Q's: {data, report}. */
const fromQ = (r, what, { data, lost }) => { r.mapped.push(`the whole ${what} (a Q's)`); r.dropped.push(...lost); return { data, report: r }; };
const SHAPES = [null, 'pulse', 'saw', 'triangle', 'sine', 'rom:Alt1 Waves', 'rom:Alt2 Waves'];
const SHAPE_FROM = { pulse: 1, square: 1, saw: 2, supersaw: 2, triangle: 3, 'triangle-mod': 3, sine: 4 };
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, square: 2, pulse: 2, saw: 3, 'saw-up': 3, 'saw-down': 3, random: 4, 'sample-glide': 4, 'sample-hold': 5 };
const FILTER = [null, ['lpf', 24], ['lpf', 12], ['bpf', 24], ['bpf', 12], ['hpf', 24], ['hpf', 12], ['notch', 24], ['notch', 12], ['lpf', 12], ['lpf', 12]];
const FX = [null, 'chorus', 'flanger', 'phaser', 'overdrive', 'multi effect', 'vocoder', 'delay', 'reverb', 'delay', 'delay'];
const OSC = [1, 17, 33]; // the oscillator's bytes; its level and balance:
const LEVELS = [61, 63, 65];
const [NOISE, RING] = [67, 71];
const SRC = { lfo1: 1, lfo2: 3, filterEnv: 6 };
const DST = { pitch: 0, cutoff: 20, volume: 30 };
const FAST = Array.from({ length: 8 }, (_, i) => 261 + 3 * i);
const F1 = 77;
const LFOS = [160, 172, 184];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const depth = (d, src, dst) => { const b = FAST.find((x) => d[x] === src && d[x + 1] === dst && d[x + 2] !== 64); return b ? bipolar(d[b + 2]) : 0; };
const text = (d, at, n) => String.fromCharCode(...d.slice(at, at + n)).trim();

export function soundToCommon(d) {
  const osc = OSC.map((b, i) => {
    const s = d[b + 7];
    const pulse = s === 1;
    return {
      on: s > 0 && d[LEVELS[i]] > 0, wave: pulse && d[b + 8] >= 125 && d[b + 10] === 64 ? 'square' : SHAPES[s] ?? 'saw', coarse: d[b] - 64 + d[b + 1] - 64, fine: Math.round(((d[b + 2] - 64) * 100) / 128),
      level: unit(d[LEVELS[i]]), ...(pulse ? { pulseWidth: unit(d[b + 8]), pwmDepth: d[b + 9] ? Math.abs(bipolar(d[b + 10])) : 0 } : {}), ...(i === 1 && d[49] ? { sync: true } : {}),
    };
  });
  if (d[NOISE]) osc.push({ on: true, wave: 'noise', level: unit(d[NOISE]) });
  const env = (b) => ({ attack: unit(d[b + 3]), decay: unit(d[b + 5]), sustain: unit(d[b + 6]), release: unit(d[b + 9]) });
  const penv = depth(d, SRC.filterEnv, DST.pitch);
  const [type, slope] = FILTER[d[F1]] ?? ['lpf', 24];
  const bend = Math.abs(d[4] - 64);
  const effects = {};
  for (const b of [128, 144]) {
    const kind = FX[d[b]];
    if (!kind || !d[b + 1]) continue;
    const level = unit(d[b + 1]);
    if (kind === 'delay') effects.delay = { type: 'delay', level, ...(d[b] === 7 ? { time: unit(d[b + 5]), feedback: unit(d[b + 6]) } : { feedback: unit(d[b + 3]) }) };
    else if (kind === 'reverb') effects.reverb = { type: 'reverb', level, time: unit(d[b + 4]) };
    else effects[effects.modulation ? 'insert' : 'modulation'] = { type: kind, level };
  }
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: d[58] & 0x70 ? 'unison' : d[58] & 1 ? 'mono' : 'poly', portamento: { on: d[53] > 0, time: unit(d[57]) }, bendUp: bend, bendDown: bend },
    osc,
    mix: { balance: d[61] + d[63] ? (d[63] - d[61]) / (d[61] + d[63]) : 0, crossMod: d[22] === 1 ? unit(d[23]) : 0, ring: unit(d[RING]) },
    pitch: { lfo1: depth(d, SRC.lfo1, DST.pitch), lfo2: depth(d, SRC.lfo2, DST.pitch), envDepth: penv, ...(penv ? { env: { attack: unit(d[199]), decay: unit(d[201]) } } : {}) },
    filter: { type, slope, cutoff: d[F1] ? unit(d[F1 + 1]) : 1, resonance: d[F1] ? unit(d[F1 + 3]) : 0, keyTrack: Math.max(-1, Math.min(1, (d[F1 + 9] - 64) / 32)), envDepth: bipolar(d[F1 + 10]), lfo1: depth(d, SRC.lfo1, DST.cutoff), lfo2: depth(d, SRC.lfo2, DST.cutoff), env: env(196) },
    amp: { level: unit(d[121]), lfo1: depth(d, SRC.lfo1, DST.volume), lfo2: depth(d, SRC.lfo2, DST.volume), env: env(208), pan: d[F1 + 16] === 64 ? 'off' : 'manual' },
    lfo: LFOS.map((b) => ({ wave: LFO_WAVES[d[b]] ?? 'sine', rate: unit(d[b + 1]), fade: unit(d[b + 6]) })),
    velocity: { on: d[122] !== 64 || d[F1 + 11] !== 64, depths: { level: bipolar(d[122]), cutoff: bipolar(d[F1 + 11]) } },
    ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, 363)) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === Q_FAMILY && c.extra.sound) return fromQ(r, 'sound', soundToMicroQ(fromBase64(c.extra.sound)));
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    r.mapped.push('the whole sound (the same instrument)');
    return { data: cleanSound(fromBase64(c.extra.sound)), report: r };
  }
  const d = Uint8Array.from(base?.length === SOUND ? base : initSound());
  const U = (b, v, what) => { if (num(v)) { d[b] = fromUnit(v); if (what) r.mapped.push(what); } };
  const B = (b, v, what) => { if (num(v)) { d[b] = fromBipolar(v); if (what) r.mapped.push(what); } };

  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const noise = all.find((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o !== noise);
  const bal = num(c.mix?.balance) ? c.mix.balance : 0;
  if (all.length) {
    d[49] = 0;
    OSC.forEach((b, i) => {
      const x = oscs[i];
      const name = `Oscillator ${i + 1}`;
      if (!x) { d[LEVELS[i]] = 0; d[b + 7] = 0; return; }
      const wave = String(x.wave || 'saw');
      const own = i < 2 ? SHAPES.indexOf(wave, 5) : -1;
      d[b + 7] = own > 0 ? own : SHAPE_FROM[wave] ?? 2;
      const exact = own > 0 || (wave in SHAPE_FROM && !['supersaw', 'triangle-mod'].includes(wave));
      (exact ? r.mapped : r.approximated).push(exact ? `${name} ${wave.replace('rom:', '')}` : `${name} ${wave.replace('rom:', '')} → ${SHAPES[d[b + 7]]}`);
      if (d[b + 7] === 1) {
        d[b + 8] = wave === 'square' && !num(x.pulseWidth) ? 127 : fromUnit(num(x.pulseWidth) ? x.pulseWidth : 0.5);
        if (num(x.pwmDepth) && x.pwmDepth) { d[b + 9] = SRC.lfo2; d[b + 10] = fromBipolar(x.pwmDepth); r.approximated.push(`${name} pulse width modulation → LFO 2`); } else d[b + 10] = 64;
      }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100);
      const s = clamp(semi, -60, 60);
      if (s !== semi) r.approximated.push(`${name} pitch → ${s} semitones`);
      const oct = clamp(Math.trunc(s / 12), -4, 4);
      d[b] = 64 + 12 * oct; d[b + 1] = 64 + s - 12 * oct; d[b + 2] = clamp(64 + ((cents - 100 * semi) * 128) / 100, 0, 127);
      r.mapped.push(`${name} pitch`);
      d[LEVELS[i]] = fromUnit(num(x.level) ? x.level : i === 2 ? 1 : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal));
      if (x.sync) { if (i === 1) { d[49] = 1; r.mapped.push('Sync (to oscillator 3)'); } else r.dropped.push(`${name} sync`); }
    });
    d[NOISE] = noise ? fromUnit(noise.level ?? 1) : 0;
    if (noise) { d[75] = 0; d[76] = 0; r.mapped.push('Noise'); }
    if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
    U(RING, c.mix?.ring, c.mix?.ring ? 'Ring modulation' : '');
    if (num(c.mix?.crossMod)) { d[22] = c.mix.crossMod ? 1 : 0; d[23] = fromUnit(c.mix.crossMod); if (c.mix.crossMod) r.mapped.push('Cross modulation (FM of oscillator 2)'); }
  }

  const v = c.voice || {};
  if (v.mode) { d[58] = (v.mode === 'mono' || v.mode === 'legato' ? 1 : 0) | (v.mode === 'unison' ? 0x10 : 0); r.mapped.push(`Voices ${v.mode}`); }
  if (v.portamento) { d[53] = v.portamento.on === false || !((v.portamento.time ?? 0) > 0) ? 0 : 1; d[56] = v.mode === 'legato' ? 1 : 0; U(57, v.portamento.time ?? 0, 'Glide'); }
  if (num(v.bendUp)) { const n = clamp(Math.abs(v.bendUp), 0, 24); for (const b of OSC) d[b + 3] = 64 + n; (n !== Math.abs(v.bendUp) || (num(v.bendDown) && Math.abs(v.bendDown) !== n) ? r.approximated : r.mapped).push('Bend range'); }

  // modulations: the fast ones from the first, those of the base replaced
  const routes = [];
  const p = c.pitch || {};
  const f = c.filter || {};
  const a = c.amp || {};
  const route = (src, dst, amt, what) => { if (num(amt) && amt) routes.push([src, dst, amt, what]); };
  route(SRC.lfo1, DST.pitch, p.lfo1, 'LFO 1 to pitch'); route(SRC.lfo2, DST.pitch, p.lfo2, 'LFO 2 to pitch'); route(SRC.filterEnv, DST.pitch, p.envDepth, 'Envelope to pitch');
  route(SRC.lfo1, DST.cutoff, f.lfo1, 'LFO 1 to cutoff'); route(SRC.lfo2, DST.cutoff, f.lfo2, 'LFO 2 to cutoff');
  route(SRC.lfo1, DST.volume, a.lfo1, 'LFO 1 to volume'); route(SRC.lfo2, DST.volume, a.lfo2, 'LFO 2 to volume');
  if (c.pitch || c.filter || c.amp) FAST.forEach((b, i) => { const [src, dst, amt, what] = routes[i] || [0, 0, 0]; d[b] = src; d[b + 1] = dst; d[b + 2] = fromBipolar(amt); if (what) r.mapped.push(what); });
  if (p.envDepth) r.approximated.push('Pitch envelope → the filter envelope');

  if (f.type) {
    const slope = f.slope && f.slope < 18 ? 12 : 24;
    d[F1] = Math.max(1, FILTER.findIndex((x) => x?.[0] === f.type && x[1] === slope));
    const got = FILTER[d[F1]];
    const exact = got[0] === f.type && (!f.slope || got[1] === f.slope);
    (exact ? r.mapped : r.approximated).push(exact ? `Filter ${f.type}` : `Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''} → ${got[1]} dB ${got[0]}`);
    for (const b of [62, 64, 66, 68, 72]) d[b] = 0; // everything through filter 1
  }
  U(F1 + 1, f.cutoff, 'Cutoff'); U(F1 + 3, f.resonance, 'Resonance'); B(F1 + 10, f.envDepth, 'Cutoff by envelope');
  if (num(f.keyTrack)) { d[F1 + 9] = clamp(64 + 32 * f.keyTrack, 0, 127); r.mapped.push('Cutoff keytrack'); }
  const env = (b, e, what) => { if (!e) return; d[b] &= 0x20; [[3, e.attack], [5, e.decay], [6, e.sustain], [9, e.release]].forEach(([o, x]) => U(b + o, x)); r.mapped.push(what); };
  env(196, f.env, 'Filter envelope');
  U(121, a.level, 'Volume'); env(208, a.env, 'Amplifier envelope');
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');

  (c.lfo || []).slice(0, 3).forEach((l, i) => {
    if (!l) return;
    const b = LFOS[i];
    if (num(l.rate)) { d[b + 1] = fromUnit(l.rate); d[b + 4] = 0; r.mapped.push(`LFO ${i + 1} rate`); }
    if (l.wave) { d[b] = LFO_FROM[l.wave] ?? 1; (LFO_WAVES[d[b]] === l.wave ? r.mapped : r.approximated).push(LFO_WAVES[d[b]] === l.wave ? `LFO ${i + 1} ${l.wave}` : `LFO ${i + 1} ${l.wave} → ${LFO_WAVES[d[b]]}`); }
    if (num(l.fade)) { d[b + 6] = fromUnit(l.fade); if (l.fade) r.mapped.push(`LFO ${i + 1} delay`); }
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(122, on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B(F1 + 11, on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

  // effects: chorus, flanger, phaser and overdrive in effect 1, a delay or reverb in effect 2
  if (c.effects) {
    d[128] = 0; d[144] = 0;
    for (const [k, e] of Object.entries(c.effects)) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const type = `${k} ${e.type || ''}`;
      const first = [/flang/i, /phas/i, /drive|dist/i, /chorus|ensemble/i].findIndex((x) => x.test(type));
      if (first >= 0 && !d[128]) { d[128] = [2, 3, 4, 1][first]; U(129, e.level); d[130] = 30; d[131] = 64; if (d[128] < 4) d[134] = d[128] === 1 ? d[134] : 40; r.approximated.push(FX[d[128]][0].toUpperCase() + FX[d[128]].slice(1)); }
      else if (/delay|echo/i.test(type) && !d[144]) { d[144] = 7; U(145, e.level); d[153] = 0; U(149, e.time ?? 0.5); U(150, e.feedback ?? 0.3); d[154] = 0; d[151] = 127; d[155] = 0; r.approximated.push('Delay'); }
      else if (/reverb|hall|room|plate/i.test(type) && !d[144]) { d[144] = 8; U(145, e.level); [[146, 64], [147, 64], [148, fromUnit(e.time ?? 0.5)], [149, 0], [151, 100], [152, 0], [153, 100], [154, 40]].forEach(([b, x]) => { d[b] = x; }); r.approximated.push('Reverb'); }
      else r.dropped.push(`Effect ${e.type || k}`);
    }
  }
  return { data: cleanSound(d), report: tidy(r) };
}

// ------------------------------------------------------------------ multi
export function multiToCommon(d) {
  const parts = Array.from({ length: INSTRUMENTS }, (_, i) => {
    const b = d.subarray(instAt(i), instAt(i) + 22);
    return {
      on: b[7] > 0, ...(b[2] > 1 ? { channel: b[2] - 2 } : {}), bank: 'ABCXDE'[b[0]] ?? 'A', program: b[1], low: b[14], high: b[15], velLow: Math.max(1, b[12]), velHigh: b[13],
      transpose: b[4] - 64, fine: Math.round(((b[5] - 64) * 100) / 128), level: b[3] / 127, pan: (b[8] - 64) / 64,
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(Uint8Array.from(d)), match: hashBytes([...d.slice(0, 16), ...d.slice(32)]) } };
}

export function multiFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === Q_FAMILY && c.extra.multi) return fromQ(r, 'multi', multiToMicroQ(fromBase64(c.extra.multi)));
  if (c?.extra?.family === FAMILY && c.extra.multi) {
    r.mapped.push('the whole multi (the same instrument)');
    return { data: cleanMulti(fromBase64(c.extra.multi)), report: r };
  }
  const d = Uint8Array.from(base?.length === MULTI ? base : initMulti());
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  if (parts.length > INSTRUMENTS) r.dropped.push(`${parts.length - INSTRUMENTS} part(s) beyond the sixteen instruments`);
  if (parts.length) for (let i = 0; i < INSTRUMENTS; i++) d[instAt(i) + 7] = i < parts.length ? 1 : 0;
  parts.slice(0, INSTRUMENTS).forEach((p, i) => {
    const b = instAt(i);
    if (Number.isInteger(p.channel)) d[b + 2] = clamp(p.channel, 0, 15) + 2;
    d[b + 14] = clamp(p.low ?? 0, 0, 127); d[b + 15] = clamp(p.high ?? 127, 0, 127);
    d[b + 12] = clamp(p.velLow ?? 1, 1, 127); d[b + 13] = clamp(p.velHigh ?? 127, 1, 127);
    if (num(p.transpose)) { d[b + 4] = clamp(p.transpose, -48, 48) + 64; if (Math.abs(p.transpose) > 48) r.approximated.push(`Part ${i + 1} transpose → 48 semitones`); }
    if (num(p.fine)) d[b + 5] = clamp(64 + (p.fine * 128) / 100, 0, 127);
    if (num(p.level)) d[b + 3] = clamp(p.level * 127, 0, 127);
    if (num(p.pan)) d[b + 8] = clamp(64 + p.pan * 64, 0, 127);
  });
  if (parts.length) {
    r.mapped.push('Parts: channel, key and velocity range, transpose, detune, level, pan');
    r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (here part of the sounds)');
  return { data: cleanMulti(d), report: tidy(r) };
}

// ------------------------------------------------------------------ drum map: a sound on each key
export function drumToCommon(d) {
  const notes = Array.from({ length: DRUMS }, (_, i) => {
    const b = drumAt(i);
    return { note: d[b + 4], name: soundSlot(d[b], d[b + 1]), level: unit(d[b + 6]), pan: (d[b + 3] - 64) / 64, tune: d[b + 5] - 64 };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: text(d, 368, 16), notes, extra: { family: FAMILY, model: FAMILY, drum: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, 368)) } };
}

export function drumFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === Q_FAMILY && c.extra.drum) return fromQ(r, 'drum map', drumToMicroQ(fromBase64(c.extra.drum)));
  if (c?.extra?.family === FAMILY && c.extra.drum) {
    r.mapped.push('the whole drum map (the same instrument)');
    return { data: cleanDrum(fromBase64(c.extra.drum)), report: r };
  }
  const d = Uint8Array.from(base?.length === DRUM ? base : initDrum());
  const notes = new Map((c?.notes || []).filter((n) => Number.isInteger(n?.note)).map((n) => [n.note, n]));
  let used = 0;
  for (let i = 0; i < DRUMS; i++) {
    const b = drumAt(i);
    const n = notes.get(d[b + 4]);
    if (!n) continue;
    used++;
    if (num(n.level)) d[b + 6] = fromUnit(n.level);
    if (num(n.pan)) d[b + 3] = clamp(64 + n.pan * 64, 0, 127);
  }
  if (used) { r.mapped.push(`Level and pan of ${used} keys`); r.approximated.push('Sounds left to choose (another instrument\'s sounds do not apply)'); }
  if (notes.size > used) r.dropped.push(`${notes.size - used} key(s) this map does not have`);
  return { data: cleanDrum(d), report: tidy(r) };
}
