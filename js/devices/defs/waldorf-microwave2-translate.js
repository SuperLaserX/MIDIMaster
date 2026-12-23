// Waldorf Microwave II / XT sounds and multis <-> the shared synth model (core/mainlib/common.js).
//
// A sound: two oscillators playing waves of one wavetable (61-63 are triangle, square and sawtooth), ring modulation, noise, a
// filter of 13 types and a 6 dB one, four envelopes, two LFOs, 16 free modulations. A sound comes back exactly from `extra`,
// on the II and the XT; what the shared model has no word for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName, clamp } from './translate-helpers.js';
import { TABLE_NAMES } from './waldorf-microwave2-params.js';
import { SOUND, MULTI, INSTRUMENTS, instAt, cleanSound, cleanMulti, initSound, initMulti } from './waldorf-microwave2-codec.js';

export const FAMILY = 'waldorf-microwave2';
const BASIC = { 61: 'triangle', 62: 'square', 63: 'saw' };
const BASIC_AT = { triangle: 61, sine: 61, 'triangle-mod': 61, square: 62, pulse: 62, saw: 63, supersaw: 63 };
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, square: 2, pulse: 2, saw: 3, 'saw-up': 3, 'saw-down': 3, random: 4, 'sample-glide': 4, 'sample-hold': 5 };
const FILTER = [['lpf', 24], ['lpf', 12], ['bpf', 24], ['bpf', 12], ['hpf', 12], ['lpf', 12], ['lpf', 12], ['lpf', 12], ['lpf', 12], ['lpf', 12], ['notch', 24], ['notch', 12], ['notch', 12]];
const FX = { 1: 'chorus', 2: 'flanger', 3: 'flanger', 4: 'auto wah', 5: 'auto wah', 6: 'overdrive', 7: 'tremolo', 32: 'delay', 33: 'delay', 34: 'delay' };
const SRC = { lfo1: 1, lfo2: 4, filterEnv: 5 };
const DST = { pitch: 0, osc1: 1, osc2: 2, cutoff: 9, volume: 12 };
const OSC = [{ osc: 1, wave: 26, vol: 47 }, { osc: 12, wave: 36, vol: 48 }];
const MATRIX = Array.from({ length: 16 }, (_, i) => 192 + 3 * i);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const depth = (d, src, dst) => { const m = MATRIX.find((b) => d[b] === src && d[b + 2] === dst && d[b + 1] !== 64); return m ? bipolar(d[m + 1]) : 0; };

export function soundToCommon(d) {
  const osc = OSC.map(({ osc: o, wave: w, vol }, i) => {
    const pos = d[w];
    const moving = d[w + 2] !== 64 || d[w + 3] !== 64;
    return {
      on: d[vol] > 0, wave: BASIC[pos] && !moving ? BASIC[pos] : `rom:${TABLE_NAMES[d[25]] ?? `User wavetable ${d[25] + 1}`}`, coarse: d[o] - 64 + d[o + 1] - 64,
      fine: Math.round(((d[o + 2] - 64) * 100) / 128), level: unit(d[vol]), control1: pos / 63, ...(i && d[16] ? { sync: true } : {}),
    };
  });
  if (d[50]) osc.push({ on: true, wave: 'noise', level: unit(d[50]) });
  const env = (a) => ({ attack: unit(d[a]), decay: unit(d[a + 1]), sustain: unit(d[a + 2]), release: unit(d[a + 3]) });
  const penv = depth(d, SRC.filterEnv, DST.pitch);
  const [type, slope] = FILTER[d[64]] ?? FILTER[0];
  const bend = d[5] > 120 ? 2 : d[5];
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: d[109] === 2 ? 'unison' : d[108] ? 'mono' : 'poly', portamento: { on: d[87] > 0, time: unit(d[90]) }, bendUp: bend, bendDown: bend },
    osc,
    mix: { balance: d[47] + d[48] ? (d[48] - d[47]) / (d[47] + d[48]) : 0, crossMod: unit(d[7]), ring: unit(d[49]) },
    pitch: { lfo1: depth(d, SRC.lfo1, DST.pitch), lfo2: depth(d, SRC.lfo2, DST.pitch), envDepth: penv, ...(penv ? { env: { attack: unit(d[113]), decay: unit(d[114]) } } : {}) },
    filter: { type, slope, cutoff: unit(d[62]), resonance: unit(d[63]), keyTrack: Math.max(-1, Math.min(1, (d[65] - 64) / 32)), envDepth: bipolar(d[66]), lfo1: depth(d, SRC.lfo1, DST.cutoff), lfo2: depth(d, SRC.lfo2, DST.cutoff), env: env(113) },
    amp: { level: unit(d[77]), lfo1: depth(d, SRC.lfo1, DST.volume), lfo2: depth(d, SRC.lfo2, DST.volume), env: env(119), pan: d[84] === 64 ? 'off' : 'manual' },
    lfo: [159, 166].map((b) => ({ wave: LFO_WAVES[d[b + 1]] ?? 'sine', rate: unit(d[b]), fade: d[b + 2] > 1 ? unit(d[b + 2] - 1, 126) : 0 })),
    velocity: { on: d[79] !== 64 || d[67] !== 64, depths: { level: bipolar(d[79]), cutoff: bipolar(d[67]) } },
    ...(FX[d[76]] || d[82] ? { effects: { ...(FX[d[76]] === 'delay' ? { delay: { type: 'delay', time: unit(d[81]), feedback: d[76] === 34 ? 0 : unit(d[83]), level: d[76] === 34 ? 0.5 : unit(d[86]) } } : {}),
      ...(d[82] || (FX[d[76]] && FX[d[76]] !== 'delay') ? { modulation: { type: FX[d[76]] && FX[d[76]] !== 'delay' ? FX[d[76]] : 'chorus', level: d[76] === 1 || d[76] === 2 || d[76] === 3 || d[76] === 7 ? unit(d[86]) : 0.5 } } : {}) } } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, 240)) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    r.mapped.push('the whole sound (the same instrument)');
    return { data: cleanSound(fromBase64(c.extra.sound)), report: r };
  }
  const d = Uint8Array.from(base?.length === SOUND ? base : initSound());
  const U = (b, v, what) => { if (num(v)) { d[b] = fromUnit(v); if (what) r.mapped.push(what); } };
  const B = (b, v, what) => { if (num(v)) { d[b] = fromBipolar(v); if (what) r.mapped.push(what); } };

  // oscillators
  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const noise = all.find((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o !== noise);
  const bal = num(c.mix?.balance) ? c.mix.balance : 0;
  let table = null;
  if (all.length) {
    OSC.forEach(({ osc: o, wave: w, vol }, i) => {
      const x = oscs[i];
      const name = `Oscillator ${i + 1}`;
      if (!x) { d[vol] = 0; return; }
      const wave = String(x.wave || 'saw');
      d[w + 2] = 64; d[w + 3] = 64; d[w + 4] = 64; // the wave stays where it is put
      if (wave.startsWith('rom:')) {
        const t = nearestName(wave.slice(4), TABLE_NAMES);
        const exact = t >= 0 && TABLE_NAMES[t].toLowerCase() === wave.slice(4).trim().toLowerCase();
        if (exact && (table === null || table === t)) { table = t; d[25] = t; d[w] = clamp(Math.round((x.control1 ?? 0) * 63), 0, 63); r.mapped.push(`${name} wavetable ${TABLE_NAMES[t]}`); } else { d[w] = 63; r.approximated.push(`${name} ${wave.slice(4)} → sawtooth${exact ? ' (one wavetable for both)' : ''}`); }
      } else {
        d[w] = BASIC_AT[wave] ?? 63;
        (BASIC[d[w]] === wave ? r.mapped : r.approximated).push(BASIC[d[w]] === wave ? `${name} ${wave}` : `${name} ${wave} → ${BASIC[d[w]]}`);
      }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100);
      const s = clamp(semi, -60, 60);
      if (s !== semi) r.approximated.push(`${name} pitch → ${s} semitones`);
      const oct = clamp(Math.trunc(s / 12), -4, 4);
      d[o] = 64 + 12 * oct; d[o + 1] = 64 + s - 12 * oct; d[o + 2] = clamp(Math.round(64 + ((cents - 100 * semi) * 128) / 100), 0, 127);
      r.mapped.push(`${name} pitch`);
      d[vol] = fromUnit(num(x.level) ? x.level : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal));
      if (x.sync) { if (i) { d[16] = 1; r.mapped.push('Sync'); } else r.dropped.push(`${name} sync`); } else if (i) d[16] = 0;
      if (num(x.pulseWidth) && /square|pulse/.test(wave) && x.pulseWidth !== 1) r.dropped.push(`${name} pulse width`);
    });
    d[50] = noise ? fromUnit(noise.level ?? 1) : 0;
    if (noise) r.mapped.push('Noise');
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    U(49, c.mix?.ring, c.mix?.ring ? 'Ring modulation' : ''); U(7, c.mix?.crossMod, c.mix?.crossMod ? 'Cross modulation (FM amount)' : '');
  }

  // voice
  const v = c.voice || {};
  if (v.mode) { d[108] = v.mode === 'mono' || v.mode === 'legato' || v.mode === 'unison' ? 1 : 0; d[109] = v.mode === 'unison' ? 2 : 0; r.mapped.push(`Voices ${v.mode}`); }
  if (v.portamento) { d[87] = v.portamento.on === false || !((v.portamento.time ?? 0) > 0) ? 0 : 1; d[88] = v.mode === 'legato' ? 2 : 0; U(90, v.portamento.time ?? 0, 'Glide'); }
  if (num(v.bendUp)) { d[5] = d[17] = clamp(Math.abs(v.bendUp), 0, 120); (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp) ? r.approximated : r.mapped).push('Bend range'); }

  // modulations: the matrix from its first place, those of the base replaced
  const routes = [];
  const p = c.pitch || {};
  const f = c.filter || {};
  const a = c.amp || {};
  const route = (src, dst, amt, what) => { if (num(amt) && amt) routes.push([src, dst, amt, what]); };
  route(SRC.lfo1, DST.pitch, p.lfo1, 'LFO 1 to pitch'); route(SRC.lfo2, DST.pitch, p.lfo2, 'LFO 2 to pitch'); route(SRC.filterEnv, DST.pitch, p.envDepth, 'Envelope to pitch');
  route(SRC.lfo1, DST.cutoff, f.lfo1, 'LFO 1 to cutoff'); route(SRC.lfo2, DST.cutoff, f.lfo2, 'LFO 2 to cutoff');
  route(SRC.lfo1, DST.volume, a.lfo1, 'LFO 1 to volume'); route(SRC.lfo2, DST.volume, a.lfo2, 'LFO 2 to volume');
  if (c.pitch || c.filter || c.amp) MATRIX.forEach((b, i) => { const [src, dst, amt, what] = routes[i] || [0, 0, 0]; d[b] = src; d[b + 1] = fromBipolar(amt); d[b + 2] = dst; if (what) r.mapped.push(what); });
  if (p.envDepth) r.approximated.push('Pitch envelope → the filter envelope');

  if (f.type) {
    const slope = f.slope && f.slope < 18 ? 12 : 24;
    const at = f.type === 'hpf' ? 4 : FILTER.findIndex((x) => x[0] === f.type && x[1] === slope);
    d[64] = Math.max(0, at);
    const got = FILTER[d[64]];
    (got[0] === f.type && (!f.slope || got[1] === f.slope) ? r.mapped : r.approximated).push(got[0] === f.type && (!f.slope || got[1] === f.slope) ? `Filter ${f.type}` : `Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''} → ${got[1]} dB ${got[0]}`);
  }
  U(62, f.cutoff, 'Cutoff'); U(63, f.resonance, 'Resonance'); B(66, f.envDepth, 'Cutoff by envelope');
  if (num(f.keyTrack)) { d[65] = clamp(Math.round(64 + 32 * f.keyTrack), 0, 127); r.mapped.push('Cutoff keytrack'); }
  const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b + i, x)); r.mapped.push(what); };
  env(113, f.env, 'Filter envelope');
  U(77, a.level, 'Volume'); env(119, a.env, 'Amplifier envelope');
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');

  (c.lfo || []).slice(0, 2).forEach((l, i) => {
    if (!l) return;
    const b = i ? 166 : 159;
    if (num(l.rate)) { d[b] = fromUnit(l.rate); r.mapped.push(`LFO ${i + 1} rate`); if (d[b + 3] === 3) d[b + 3] = 0; }
    if (l.wave) { d[b + 1] = LFO_FROM[l.wave] ?? 1; (LFO_WAVES[d[b + 1]] === l.wave ? r.mapped : r.approximated).push(LFO_WAVES[d[b + 1]] === l.wave ? `LFO ${i + 1} ${l.wave}` : `LFO ${i + 1} ${l.wave} → ${LFO_WAVES[d[b + 1]]}`); }
    if (num(l.fade)) { d[b + 2] = l.fade > 0 ? 1 + Math.round(l.fade * 126) : 0; if (l.fade) r.mapped.push(`LFO ${i + 1} delay`); }
    if (i) d[172] = 0;
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(79, on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B(67, on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

  // effects: the chorus switch for a chorus, one effect besides (the delay only on the XT)
  if (c.effects) {
    d[82] = 0; d[76] = 0;
    for (const [k, e] of Object.entries(c.effects)) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const type = String(e.type || k);
      if (/chorus/i.test(type)) { d[82] = 1; r.approximated.push('Chorus → the chorus switch'); }
      else if (/delay|echo/i.test(`${k} ${type}`) && !d[76]) { d[76] = 32; U(81, e.time ?? 0.5); U(83, e.feedback ?? 0.3); U(86, e.level); r.approximated.push('Delay (the XT; on a II it needs the XT\'s main board)'); }
      else if (/flang/i.test(type) && !d[76]) { d[76] = 2; d[81] = 30; d[83] = 64; U(86, e.level); r.approximated.push('Flanger'); }
      else r.dropped.push(`Effect ${type}`);
    }
  }
  return { data: cleanSound(d), report: tidy(r) };
}

export function multiToCommon(d) {
  const parts = Array.from({ length: INSTRUMENTS }, (_, i) => {
    const b = d.subarray(instAt(i), instAt(i) + 28);
    return {
      on: b[7] > 0, ...(b[2] > 1 ? { channel: b[2] - 2 } : {}), bank: b[0] ? 'B' : 'A', program: b[1], low: b[14], high: b[15], velLow: Math.max(1, b[12]), velHigh: b[13],
      transpose: b[4] - 64, fine: Math.round(((b[5] - 64) * 100) / 64), level: b[3] / 127, pan: (b[8] - 64) / 64,
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(32)) } };
}

export function multiFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.multi) {
    r.mapped.push('the whole multi (the same instrument)');
    return { data: cleanMulti(fromBase64(c.extra.multi)), report: r };
  }
  const d = Uint8Array.from(base?.length === MULTI ? base : initMulti());
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  if (parts.length > INSTRUMENTS) r.dropped.push(`${parts.length - INSTRUMENTS} part(s) beyond the eight instruments`);
  if (parts.length) for (let i = 0; i < INSTRUMENTS; i++) d[instAt(i) + 7] = i < parts.length ? 1 : 0;
  parts.slice(0, INSTRUMENTS).forEach((p, i) => {
    const b = instAt(i);
    if (Number.isInteger(p.channel)) d[b + 2] = clamp(p.channel, 0, 15) + 2;
    d[b + 14] = clamp(p.low ?? 0, 0, 127); d[b + 15] = clamp(p.high ?? 127, 0, 127);
    d[b + 12] = clamp(p.velLow ?? 1, 1, 127); d[b + 13] = clamp(p.velHigh ?? 127, 1, 127);
    if (num(p.transpose)) { d[b + 4] = clamp(p.transpose, -48, 48) + 64; if (Math.abs(p.transpose) > 48) r.approximated.push(`Part ${i + 1} transpose → 48 semitones`); }
    if (num(p.fine)) d[b + 5] = clamp(Math.round((p.fine * 64) / 100), -64, 63) + 64;
    if (num(p.level)) d[b + 3] = clamp(Math.round(p.level * 127), 0, 127);
    if (num(p.pan)) d[b + 8] = clamp(Math.round(64 + p.pan * 64), 0, 127);
  });
  if (parts.length) {
    r.mapped.push('Parts: channel, key and velocity range, transpose, detune, level, pan');
    r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (here part of the sounds)');
  return { data: cleanMulti(d), report: tidy(r) };
}
