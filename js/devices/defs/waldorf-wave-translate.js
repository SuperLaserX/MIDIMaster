// Waldorf Wave sounds and performances <-> the shared synth model (core/mainlib/common.js).
//
// A sound: two oscillators playing waves of one wavetable (61-63 of every table are triangle, square and sawtooth), noise,
// a filter (low, high or band pass, or low and high pass together), four envelopes, two LFOs, and modulations with a free
// source (and, for the first of each pair, a control that scales it). The first 32 wavetables and the sync, PWM and fuzz
// ones are the Microwave's: they meet by name. A sound comes back exactly from `extra`; what the shared model has no word
// for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName, clamp } from './translate-helpers.js';
import { WAVETABLE_NAMES } from './waldorf-wave-params.js';
import { WAVETABLE_NAMES as FAMILY_NAMES } from './waldorf-protein-data.js';
import { SOUND, PERF, INSTRUMENTS, EXTERNALS, instAt, extAt, cleanSound, cleanPerf, initSound, initPerf } from './waldorf-wave-codec.js';
import { fromMicrowave, userTable } from './waldorf-wave-microwave.js';

const FAMILY = 'waldorf-wave';
/** Table t's name as the Microwave, Protein and their translators write it (theirs 0-31 are ours; 56-87 are ours 32-63). */
const family = (t) => (t < 64 ? FAMILY_NAMES[t < 32 ? t : t + 24].replace(/\s+/g, ' ').trim() : `Wave user ${t}`);
const TABLES = Array.from({ length: 64 }, (_, t) => family(t));
const BASIC = { 61: 'triangle', 62: 'square', 63: 'saw' };
const BASIC_AT = { triangle: 61, sine: 61, 'triangle-mod': 61, square: 62, pulse: 62, saw: 63, supersaw: 63 };
const LFO_WAVES = ['sine', 'triangle', 'saw', 'square', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, square: 3, pulse: 3, random: 4, 'sample-glide': 4, 'sample-hold': 5 };
const FILTERS = ['lpf', 'hpf', 'bpf', 'lpf'];
const [LFO1, LFO2, ENV_F, MAX] = [0, 1, 3, 38]; // modulation sources
const OSC = [{ osc: 0x00, wave: 0x1a, vol: 0x3b }, { osc: 0x0c, wave: 0x2a, vol: 0x3c }];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// the modulations of a target: mod 1 (source, control, amount) and mod 2 (source, amount)
const mods = (d, b) => [{ src: d[b], ctl: d[b + 1], amt: bipolar(d[b + 2]) }, { src: d[b + 3], ctl: MAX, amt: bipolar(d[b + 4]) }];
const depth = (d, b, src) => mods(d, b).find((x) => x.src === src && x.ctl === MAX && x.amt)?.amt ?? 0;

export function soundToCommon(d) {
  const osc = OSC.map(({ osc: o, wave: w, vol }) => {
    const pos = d[w];
    const moving = d[w + 4] !== 64 || d[w + 5] !== 64;
    return {
      on: d[vol] > 0, wave: BASIC[pos] && !moving ? BASIC[pos] : `rom:${family(d[0x19])}`, coarse: 12 * (d[o] / 16 - 2) + (d[o + 1] - 64) / 4,
      fine: d[o + 2] - 64, level: d[vol] / 112, control1: pos / 63,
    };
  });
  if (d[0x3d]) osc.push({ on: true, wave: 'noise', level: d[0x3d] / 112 });
  const env = (a) => ({ attack: unit(d[a]), decay: unit(d[a + 1]), sustain: unit(d[a + 2]), release: unit(d[a + 3]) });
  const lfo = (b) => ({ wave: LFO_WAVES[d[b + 1]] ?? 'sine', rate: unit(d[b]) });
  const [l1, l2] = [d[0x3b] / 112, d[0x3c] / 112];
  const bend = d[3] > 12 ? Math.abs((d[3] - 64) / 4) : null; // Global: the unit's own setting
  const penv = depth(d, 5, ENV_F);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'poly', portamento: { on: d[0xee] > 0, time: unit(d[0xea]) }, ...(bend === null ? {} : { bendUp: bend, bendDown: bend }) },
    osc,
    mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0 },
    pitch: { lfo1: depth(d, 5, LFO1), lfo2: depth(d, 5, LFO2), envDepth: penv, ...(penv ? { env: { attack: unit(d[0x78]), decay: unit(d[0x79]) } } : {}) },
    filter: {
      type: FILTERS[d[0x4e]] ?? 'lpf', slope: 24, cutoff: unit(d[0x4f]), resonance: unit(d[0x50]), keyTrack: bipolar(d[0x53]), envDepth: bipolar(d[0x51]),
      lfo1: depth(d, 0x55, LFO1), lfo2: depth(d, 0x55, LFO2), env: env(0x78),
    },
    amp: { level: 1, lfo1: depth(d, 0x48, LFO1), lfo2: depth(d, 0x48, LFO2), env: env(0x6a), pan: d[0xc4] !== 64 || d[0xc6] !== 64 ? 'auto' : 'off' },
    lfo: [lfo(0xac), lfo(0xb6)],
    velocity: { on: d[0x45] !== 64 || d[0x52] !== 64, depths: { level: bipolar(d[0x45]), cutoff: bipolar(d[0x52]) } },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, 0xef)) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    r.mapped.push('the whole sound (the same instrument)');
    return { data: cleanSound(fromBase64(c.extra.sound)), report: r };
  }
  const mw = c?.extra?.family === 'waldorf-microwave' ? c.extra.sound : c?.extra?.microwave1; // also a sound of the Waldorf M that is one of the Microwave's
  if (mw) {
    const src = fromBase64(mw), t = userTable(src);
    r.mapped.push('the whole sound, as the Wave itself converts it');
    if (t !== null) r.approximated.push(`the Microwave's user wavetable ${src[0x17] + 1}: plays the Wave's user table ${t}, so send that wavetable too`);
    return { data: fromMicrowave(src), report: r };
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
    d[0x17] = 0; d[0x39] = 0; // no links: each oscillator as written here
    OSC.forEach(({ osc: o, wave: w, vol }, i) => {
      const x = oscs[i];
      const name = `Oscillator ${i + 1}`;
      if (!x) { d[vol] = 0; return; }
      const wave = String(x.wave || 'saw');
      for (const k of [4, 5, 6, 10, 12]) d[w + k] = 64; // the wave stays where it is put
      if (wave.startsWith('rom:')) {
        const t = nearestName(wave.slice(4), TABLES);
        const exact = t >= 0 && TABLES[t].toLowerCase() === wave.slice(4).trim().toLowerCase();
        if (exact && (table === null || table === t)) {
          table = t; d[0x19] = t;
          d[w] = clamp((x.control1 ?? 0) * 63, 0, 63);
          r.mapped.push(`${name} wavetable ${WAVETABLE_NAMES[t]}`);
        } else { d[w] = 63; r.approximated.push(`${name} ${wave.slice(4)} → sawtooth${exact ? ' (one wavetable for both)' : ''}`); }
      } else {
        d[w] = BASIC_AT[wave] ?? 63;
        (BASIC[d[w]] === wave ? r.mapped : r.approximated).push(BASIC[d[w]] === wave ? `${name} ${wave}` : `${name} ${wave} → ${BASIC[d[w]]}`);
      }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100);
      const s = clamp(semi, -36, 36);
      if (s !== semi) r.approximated.push(`${name} pitch → ${s > 0 ? '+' : ''}${s} semitones`);
      const oct = clamp(Math.trunc(s / 12), -2, 2);
      d[o] = 16 * (oct + 2); d[o + 1] = 64 + 4 * (s - 12 * oct); d[o + 2] = clamp(64 + cents - 100 * semi, 14, 114);
      r.mapped.push(`${name} pitch`);
      d[vol] = level(num(x.level) ? x.level : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal));
      if (x.sync) r.dropped.push(`${name} sync`);
      if (num(x.pulseWidth) && /square|pulse/.test(wave) && x.pulseWidth !== 1) r.dropped.push(`${name} pulse width`);
    });
    d[0x3d] = noise ? level(noise.level) : 0;
    if (noise) r.mapped.push('Noise');
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    if (c.mix?.crossMod || c.mix?.ring) r.dropped.push('Cross modulation / ring');
  }

  // voice
  const v = c.voice || {};
  if (v.mode && v.mode !== 'poly') r.approximated.push(`${v.mode} → polyphonic (one voice is set per instrument in a performance)`);
  if (v.portamento) { d[0xee] = v.portamento.on === false || !((v.portamento.time ?? 0) > 0) ? 0 : 1; d[0xe9] = v.legato ? 5 : 1; U(0xea, v.portamento.time ?? 0, 'Glide'); }
  if (num(v.bendUp)) { d[3] = d[0x0f] = 64 + 4 * clamp(Math.abs(v.bendUp), 0, 12); (Math.abs(v.bendUp) > 12 || (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) ? r.approximated : r.mapped).push('Bend range'); }

  // modulations: the two slots of a target
  const route = (b, list) => {
    if (!list.some((x) => num(x[1]))) return;
    d[b + 2] = 64; d[b + 4] = 64;
    const used = list.filter((x) => num(x[1]) && x[1]);
    used.slice(0, 2).forEach(([src, amt, what], i) => { if (i) { d[b + 3] = src; d[b + 4] = fromBipolar(amt); } else { d[b] = src; d[b + 1] = MAX; d[b + 2] = fromBipolar(amt); } r.mapped.push(what); });
    used.slice(2).forEach((x) => r.dropped.push(`${x[2]} (both modulations in use)`));
  };
  const p = c.pitch || {};
  for (const b of [0x05, 0x11]) route(b, [[LFO1, p.lfo1, 'LFO 1 to pitch'], [LFO2, p.lfo2, 'LFO 2 to pitch'], [ENV_F, p.envDepth, 'Envelope to pitch']]);
  if (p.envDepth) r.approximated.push('Pitch envelope → the filter envelope');
  const f = c.filter || {};
  if (f.type) {
    const t = { lpf: 0, hpf: 1, bpf: 2 }[f.type];
    d[0x4e] = t ?? 0;
    (t === undefined ? r.approximated : r.mapped).push(t === undefined ? `Filter ${f.type} → low pass` : 'Filter type');
  }
  if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
  U(0x4f, f.cutoff, 'Cutoff'); U(0x50, f.resonance, 'Resonance'); B(0x51, f.envDepth, 'Cutoff by envelope'); B(0x53, f.keyTrack, 'Cutoff keytrack');
  route(0x55, [[LFO1, f.lfo1, 'LFO 1 to cutoff'], [LFO2, f.lfo2, 'LFO 2 to cutoff']]);
  const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b + i, x)); r.mapped.push(what); };
  if (f.env) d[0x77] = 0;
  env(0x78, f.env, 'Filter envelope');
  const a = c.amp || {};
  env(0x6a, a.env, 'Amplifier envelope');
  if (num(a.level) && a.level < 1) r.dropped.push('Volume of the sound (set per instrument in a performance)');
  route(0x48, [[LFO1, a.lfo1, 'LFO 1 to volume'], [LFO2, a.lfo2, 'LFO 2 to volume']]);
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');

  (c.lfo || []).slice(0, 2).forEach((l, i) => {
    if (!l) return;
    const b = i ? 0xb6 : 0xac;
    U(b, l.rate, `LFO ${i + 1} rate`);
    if (l.wave) {
      const known = l.wave in LFO_FROM;
      d[b + 1] = LFO_FROM[l.wave] ?? (/^saw/.test(l.wave) ? 2 : 1); d[b + 2] = 64;
      (known ? r.mapped : r.approximated).push(known ? `LFO ${i + 1} ${l.wave}` : `LFO ${i + 1} ${l.wave} → ${LFO_WAVES[d[b + 1]]}`);
    }
    if (i) d[0xe8] = 0;
    if (l.fade) r.dropped.push(`LFO ${i + 1} fade`);
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(0x45, on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B(0x52, on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the Wave)`);
  return { data: cleanSound(d), report: tidy(r) };
}

const PARTS = [...Array.from({ length: INSTRUMENTS }, (_, i) => ({ at: instAt(i), low: 0x11, transpose: 9, level: 4, pan: 5 })), ...Array.from({ length: EXTERNALS }, (_, i) => ({ at: extAt(i), external: true, low: 0x0c, transpose: 7, level: 3, pan: 4 }))];
export function perfToCommon(d) {
  const parts = PARTS.map((p) => {
    const b = d.subarray(p.at);
    return {
      on: p.external ? b[0x13] > 0 && b[9] > 0 && !b[0x0a] : b[3] > 0 && !b[0x0d], channel: b[2] ? b[2] - 1 : 0, bank: p.external ? `external ${b[1]}` : b[1] & 1 ? 'b' : 'a', program: b[0],
      low: b[p.low], high: b[p.low + 1], velLow: b[p.low + 2], velHigh: b[p.low + 3], transpose: b[p.transpose] - 64, fine: b[p.transpose + 1] - 64, level: b[p.level] / 127, pan: (b[p.pan] - 64) / 64,
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, perf: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from([...d.slice(0, 0x20), ...d.slice(0x40)])) } };
}

export function perfFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.perf) {
    r.mapped.push('the whole performance (the same instrument)');
    return { data: cleanPerf(fromBase64(c.extra.perf)), report: r };
  }
  const d = Uint8Array.from(base?.length === PERF ? base : initPerf());
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  if (parts.length > INSTRUMENTS) r.dropped.push(`${parts.length - INSTRUMENTS} part(s) beyond the eight instruments`);
  if (parts.length) for (let i = 0; i < INSTRUMENTS; i++) d[instAt(i) + 3] = i < parts.length ? 3 : 0;
  parts.slice(0, INSTRUMENTS).forEach((p, i) => {
    const b = instAt(i);
    d[b + 0x0d] = 0;
    if (Number.isInteger(p.channel)) d[b + 2] = clamp(p.channel, 0, 15) + 1;
    d[b + 0x11] = clamp(p.low ?? 0, 0, 127); d[b + 0x12] = clamp(p.high ?? 127, 0, 127);
    d[b + 0x13] = clamp(p.velLow ?? 1, 1, 127); d[b + 0x14] = clamp(p.velHigh ?? 127, 1, 127);
    if (num(p.transpose)) { d[b + 9] = clamp(p.transpose, -60, 60) + 64; if (Math.abs(p.transpose) > 60) r.approximated.push(`Part ${i + 1} transpose → 60 semitones`); }
    if (num(p.fine)) d[b + 0x0a] = clamp(p.fine, -50, 50) + 64;
    if (num(p.level)) d[b + 4] = clamp(p.level * 127, 0, 127);
    if (num(p.pan)) d[b + 5] = clamp(64 + p.pan * 64, 0, 127);
  });
  if (parts.length) {
    r.mapped.push('Parts: channel, key and velocity range, transpose, detune, level, pan');
    r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (the Wave has none)');
  return { data: cleanPerf(d), report: tidy(r) };
}
