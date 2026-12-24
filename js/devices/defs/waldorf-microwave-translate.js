// Waldorf Microwave (1) sounds and multis <-> the shared synth model (core/mainlib/common.js).
//
// A sound: two oscillators playing waves of one wavetable (61-63 of every table are triangle, square and sawtooth), noise,
// a 24 dB low-pass, volume / filter / wave envelopes, two LFOs, and modulations with a free source (and, for the first of
// each pair, a control that scales it). The tables have the names the Protein uses, so they meet by name. A sound comes
// back exactly from `extra`; what the shared model has no word for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName, clamp } from './translate-helpers.js';
import { WAVETABLE_NAMES } from './waldorf-protein-data.js';
import { SOUND, MULTI, INSTRUMENTS, instAt, cleanSound, cleanMulti, initSound, initMulti } from './waldorf-microwave-codec.js';

const FAMILY = 'waldorf-microwave';
const TABLES = WAVETABLE_NAMES.map((n) => n.replace(/\s+/g, ' ').trim());
const BASIC = { 61: 'triangle', 62: 'square', 63: 'saw' };
const BASIC_AT = { triangle: 61, sine: 61, 'triangle-mod': 61, square: 62, pulse: 62, saw: 63, supersaw: 63 };
const LFO_WAVES = ['sine', 'triangle', 'square', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, square: 2, pulse: 2, random: 3, 'sample-glide': 3, 'sample-hold': 4 };
const [LFO1, LFO2, ENV_F, MAX] = [0, 1, 3, 21]; // modulation sources
const OSC = [{ osc: 0, wave: 24, vol: 48 }, { osc: 11, wave: 36, vol: 49 }];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// the modulations of a target: mod 1 (source, control, amount) and mod 2 (source, amount)
const mods = (d, b) => [{ src: d[b], ctl: d[b + 1], amt: bipolar(d[b + 2]) }, { src: d[b + 3], ctl: MAX, amt: bipolar(d[b + 4]) }];
const depth = (d, b, src) => { const m = mods(d, b).find((x) => x.src === src && x.ctl === MAX && x.amt); return m ? m.amt : 0; };

export function soundToCommon(d) {
  const osc = OSC.map(({ osc: o, wave: w, vol }) => {
    const pos = d[w];
    const moving = d[w + 2] !== 64 || d[w + 3] !== 64;
    return {
      on: d[vol] > 0, wave: BASIC[pos] && !moving ? BASIC[pos] : `rom:${TABLES[d[23]]}`, coarse: 12 * (d[o] / 16 - 2) + d[o + 1] / 8,
      fine: Math.round(((d[o + 2] - 64) * 100) / 64), level: d[vol] / 112, control1: pos / 63,
    };
  });
  if (d[50]) osc.push({ on: true, wave: 'noise', level: d[50] / 112 });
  const env = (a) => ({ attack: unit(d[a]), decay: unit(d[a + 1]), sustain: unit(d[a + 2]), release: unit(d[a + 3]) });
  const lfoWave = (shape, sym) => (shape === 1 && sym > 96 ? 'saw' : LFO_WAVES[shape] ?? 'sine');
  const [l1, l2] = [d[48] / 112, d[49] / 112];
  const penv = depth(d, 5, ENV_F);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'poly', portamento: { on: d[144] > 0, time: unit(d[145]) }, bendUp: d[3], bendDown: d[3] },
    osc,
    mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0 },
    pitch: { lfo1: depth(d, 5, LFO1), lfo2: depth(d, 5, LFO2), envDepth: penv, ...(penv ? { env: { attack: unit(d[86]), decay: unit(d[87]) } } : {}) },
    filter: {
      type: 'lpf', slope: 24, cutoff: unit(d[60]), resonance: unit(d[61]), keyTrack: bipolar(d[64]), envDepth: bipolar(d[62]),
      lfo1: depth(d, 65, LFO1), lfo2: depth(d, 65, LFO2), env: env(86),
    },
    amp: { level: unit(d[51]), lfo1: depth(d, 55, LFO1), lfo2: depth(d, 55, LFO2), env: env(72), pan: d[141] === 64 && d[143] === 64 ? 'off' : d[143] !== 64 ? 'auto' : 'manual' },
    lfo: [{ wave: lfoWave(d[125], d[126]), rate: unit(d[124]), fade: unit(d[133]) }, { wave: lfoWave(d[136], d[137]), rate: unit(d[135]) }],
    velocity: { on: d[53] !== 64 || d[63] !== 64, depths: { level: bipolar(d[53]), cutoff: bipolar(d[63]) } },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, 148)) + hashBytes(d.slice(164, 170)) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    r.mapped.push('the whole sound (the same instrument)');
    return { data: cleanSound(fromBase64(c.extra.sound)), report: r };
  }
  if (c?.extra?.microwave1) { // a sound of the Waldorf M that is one of the Microwave's (waldorf-m-translate.js)
    r.mapped.push('the sound (an M\'s, value by value)');
    return { data: cleanSound(fromBase64(c.extra.microwave1)), report: r };
  }
  const d = Uint8Array.from(base?.length === SOUND ? base : initSound());
  const U = (b, v, what) => { if (num(v)) { d[b] = fromUnit(v); if (what) r.mapped.push(what); } };
  const B = (b, v, what) => { if (num(v)) { d[b] = fromBipolar(v); if (what) r.mapped.push(what); } };
  const level = (v) => 16 * clamp((v ?? 1) * 7, 0, 7);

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
      for (const [k, v] of [[2, 64], [3, 64], [4, 64], [7, 64], [9, 64]]) d[w + k] = v; // the wave stays where it is put
      if (wave.startsWith('rom:')) {
        const t = nearestName(wave.slice(4), TABLES);
        const exact = t >= 0 && TABLES[t].toLowerCase() === wave.slice(4).trim().toLowerCase();
        if (exact && (table === null || table === t)) {
          table = t; d[23] = t;
          d[w] = clamp((x.control1 ?? 0) * 63, 0, 63);
          r.mapped.push(`${name} wavetable ${TABLES[t]}`);
        } else { d[w] = 63; r.approximated.push(`${name} ${wave.slice(4)} → sawtooth${exact ? ' (one wavetable for both)' : ''}`); }
      } else {
        d[w] = BASIC_AT[wave] ?? 63;
        (BASIC[d[w]] === wave ? r.mapped : r.approximated).push(BASIC[d[w]] === wave ? `${name} ${wave}` : `${name} ${wave} → ${BASIC[d[w]]}`);
      }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100);
      const s = clamp(semi, -24, 36);
      if (s !== semi) r.approximated.push(`${name} pitch → ${s > 0 ? '+36' : '-24'} semitones`);
      const oct = clamp(Math.floor(s / 12), -2, 2);
      d[o] = 16 * (oct + 2); d[o + 1] = 8 * (s - 12 * oct); d[o + 2] = clamp(64 + ((cents - 100 * semi) * 64) / 100, 0, 127);
      r.mapped.push(`${name} pitch`);
      d[vol] = level(num(x.level) ? x.level : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal));
      if (x.sync) r.dropped.push(`${name} sync`);
      if (num(x.pulseWidth) && /square|pulse/.test(wave) && x.pulseWidth !== 1) r.dropped.push(`${name} pulse width`);
    });
    d[50] = noise ? level(noise.level) : 0;
    if (noise) r.mapped.push('Noise');
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    if (c.mix?.crossMod || c.mix?.ring) r.dropped.push('Cross modulation / ring');
  }

  // voice
  const v = c.voice || {};
  if (v.mode && v.mode !== 'poly') r.approximated.push(`${v.mode} → polyphonic (mono is set per instrument in a multi)`);
  if (v.portamento) { d[144] = v.portamento.on === false || !((v.portamento.time ?? 0) > 0) ? 0 : v.legato ? 6 : 2; U(145, v.portamento.time ?? 0, 'Glide'); }
  if (num(v.bendUp)) { d[3] = d[14] = clamp(Math.abs(v.bendUp), 0, 12); (Math.abs(v.bendUp) > 12 || (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) ? r.approximated : r.mapped).push('Bend range'); }

  // modulations: the two slots of a target
  const route = (b, list) => {
    if (!list.some((x) => num(x[1]))) return;
    d[b + 2] = 64; d[b + 4] = 64;
    const used = list.filter((x) => num(x[1]) && x[1]);
    used.slice(0, 2).forEach(([src, amt, what], i) => { if (i) { d[b + 3] = src; d[b + 4] = fromBipolar(amt); } else { d[b] = src; d[b + 1] = MAX; d[b + 2] = fromBipolar(amt); } r.mapped.push(what); });
    used.slice(2).forEach((x) => r.dropped.push(`${x[2]} (both modulations in use)`));
  };
  const p = c.pitch || {};
  for (const b of [5, 16]) route(b, [[LFO1, p.lfo1, 'LFO 1 to pitch'], [LFO2, p.lfo2, 'LFO 2 to pitch'], [ENV_F, p.envDepth, 'Envelope to pitch']]);
  if (p.envDepth) r.approximated.push('Pitch envelope → the filter envelope');
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
  if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
  U(60, f.cutoff, 'Cutoff'); U(61, f.resonance, 'Resonance'); B(62, f.envDepth, 'Cutoff by envelope'); B(64, f.keyTrack, 'Cutoff keytrack');
  route(65, [[LFO1, f.lfo1, 'LFO 1 to cutoff'], [LFO2, f.lfo2, 'LFO 2 to cutoff']]);
  const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b + i, x)); r.mapped.push(what); };
  if (f.env) d[85] = 0;
  env(86, f.env, 'Filter envelope');
  const a = c.amp || {};
  U(51, a.level, 'Volume'); env(72, a.env, 'Volume envelope');
  route(55, [[LFO1, a.lfo1, 'LFO 1 to volume'], [LFO2, a.lfo2, 'LFO 2 to volume']]);
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');

  (c.lfo || []).slice(0, 2).forEach((l, i) => {
    if (!l) return;
    const [rate, shape, sym] = i ? [135, 136, 137] : [124, 125, 126];
    if (num(l.rate)) { d[rate] = Math.max(1, fromUnit(l.rate)); r.mapped.push(`LFO ${i + 1} rate`); }
    if (l.wave) {
      if (/^saw/.test(l.wave)) { d[shape] = 1; d[sym] = l.wave === 'saw-down' ? 0 : 127; r.mapped.push(`LFO ${i + 1} sawtooth (triangle, Symmetry)`); }
      else { d[shape] = LFO_FROM[l.wave] ?? 1; d[sym] = 64; (l.wave in LFO_FROM ? r.mapped : r.approximated).push(l.wave in LFO_FROM ? `LFO ${i + 1} ${l.wave}` : `LFO ${i + 1} ${l.wave} → triangle`); }
    }
    if (i) { d[139] = 0; if (l.fade) r.dropped.push('LFO 2 fade'); } else { d[130] = MAX; U(133, l.fade); }
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(53, on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B(63, on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the Microwave)`);
  return { data: cleanSound(d), report: tidy(r) };
}

export function multiToCommon(d) {
  const parts = Array.from({ length: INSTRUMENTS }, (_, i) => {
    const b = d.subarray(instAt(i), instAt(i) + 25);
    return {
      on: i <= d[6] && b[0] > 0, channel: b[1], bank: b[2] < 64 ? 'internal' : 'card', program: b[2] & 63, low: b[3], high: b[4], velLow: b[5], velHigh: b[6],
      transpose: b[8] - 24, fine: b[9] - 64, level: b[11] / 127, pan: (b[12] - 64) / 64,
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(26)) } };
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
  if (parts.length) d[6] = Math.min(parts.length, INSTRUMENTS) - 1;
  parts.slice(0, INSTRUMENTS).forEach((p, i) => {
    const b = instAt(i);
    d[b] = 1;
    if (Number.isInteger(p.channel)) d[b + 1] = clamp(p.channel, 0, 15);
    d[b + 3] = clamp(p.low ?? 0, 0, 127); d[b + 4] = clamp(p.high ?? 127, 0, 127);
    d[b + 5] = clamp(p.velLow ?? 1, 1, 127); d[b + 6] = clamp(p.velHigh ?? 127, 1, 127);
    if (num(p.transpose)) { d[b + 8] = clamp(p.transpose, -24, 24) + 24; if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${i + 1} transpose → 24 semitones`); }
    if (num(p.fine)) d[b + 9] = clamp(p.fine, -64, 63) + 64;
    if (num(p.level)) d[b + 11] = clamp(p.level * 127, 0, 127);
    if (num(p.pan)) d[b + 12] = clamp(64 + p.pan * 64, 0, 127);
  });
  if (parts.length) {
    r.mapped.push('Parts: channel, key and velocity range, transpose, detune, level, pan');
    r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (the Microwave has none)');
  return { data: cleanMulti(d), report: tidy(r) };
}
