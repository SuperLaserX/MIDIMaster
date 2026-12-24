// Casio XW-P1 tones and performances <-> the shared model of the Head Library (core/mainlib/common.js).
// A tone carries its bytes (family "casio-xw") and comes back whole. Synth waves go by the shared names; PCM waves and drum
// instruments by their own ("rom:<name>"), found again by name.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam } from '../../core/model/memmap.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import { SIZE, CAT } from './casio-xw-p1-codec.js';
import * as D from './casio-xw-p1-data.js';
import * as P from './casio-xw-p1-params.js';

const FAMILY = 'casio-xw';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v, max = 127) => v / max;
const bip = (v, span = 64) => Math.max(-1, Math.min(1, v / span));
const LFO = ['sine', 'triangle', 'saw-up', 'saw-down', 'pulse', 'square', 'pulse', 'random'];
const LFO_AT = { sine: 0, triangle: 1, 'triangle-mod': 1, 'saw-up': 2, saw: 3, 'saw-down': 3, square: 5, pulse: 4, random: 7, 'sample-hold': 7, 'sample-glide': 7, noise: 7 };
const FILTER = ['lpf', 'bpf', 'hpf'];
// wave numbers of the plain waves
const waveNo = (name) => D.WAVE_NAMES.indexOf(name) + 1;
const PLAIN = { sine: waveNo('Sin Wave'), triangle: waveNo('Triangle'), 'triangle-mod': waveNo('Triangle'), saw: waveNo('Sawtooth'), supersaw: waveNo('Sawtooth'), feedback: waveNo('Sawtooth'), square: waveNo('Square Wave'), pulse: waveNo('Square Wave') };
const plainOf = (n) => { const w = D.WAVE_NAMES[n - 1] ?? ''; return /^Sin Wave/.test(w) ? 'sine' : /^Triangle/.test(w) ? 'triangle' : /^Sawtooth/.test(w) ? 'saw' : /^Square Wav/.test(w) ? 'square' : /^PWM/.test(w) ? 'pulse' : null; };
const PCM = D.WAVE_NAMES.slice(325), HEX = D.WAVE_NAMES.slice(325, 1114);
const HEX_SINE = Math.max(0, nearestName('Sine', HEX));
const K = (cat, param, block = 0, index = 0) => `${cat.toString(16).padStart(2, '0')}${param.toString(16).padStart(2, '0')}_${block}_${index}`;
const S = (param, block = 0, index = 0) => K(CAT.solo, param, block, index);
const H = (param, block = 0, index = 0) => K(CAT.hex, param, block, index);
const M = (param) => K(CAT.pcm, param);
const kindOf = (key) => P.KINDS.find((k) => k.key === key);

function own(c, key, r, length) {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  if (d.length !== length) return null;
  r.mapped.push('every setting');
  return { data: d, report: r };
}
const extraOf = (key, d, nameAt) => ({ family: FAMILY, model: 'casio-xw-p1', [key]: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d).filter((_, i) => i < nameAt || i >= nameAt + 16).filter((_, i) => key === 'performance' || i < 2 || i > 3)) });
function effects(d) {
  const t = P.effectType(P.stored(d, P.WRAPPER.effect)), out = {};
  if (t && t[0] !== 128 && (d[4] >> 1) & 1) {
    const kind = effectKind(t[1].replace(/^\d+:/, '')) ?? 'other';
    out[kind === 'delay' ? 'delay' : 'modulation'] = { type: kind === 'delay' ? 'delay' : t[1].replace(/^\d+:/, ''), level: 1 };
  }
  if (d[1]) out.reverb = { type: 'hall', level: u(d[1]) };
  return out;
}
const osc = (n, coarse, fine, level, on, x = {}) => ({ on, wave: plainOf(n) ?? (n >= 312 && n < 326 ? 'noise' : `rom:${D.WAVE_NAMES[n - 1] ?? 'none'}`), coarse, fine, level, ...x });

/** The part of the shared model a kind of tone fills in. */
const TO = {
  solo(d, g) {
    const b = [0, 1, 2, 3].find((i) => g(S(0, i))) ?? 0;
    const env = (from, block) => ({ attack: u(g(S(from + 1, block))), decay: u(g(S(from + 3, block))), sustain: u(g(S(from + 4, block))), release: u(g(S(from + 5, block))) });
    const total = g(S(0x59)) !== 0, step = (i) => { const p = g(S(9, i)) * 12 / 128, c = Math.trunc(p); return [c, Math.round((p - c) * 100)]; };
    return {
      voice: { mode: g(S(6, b)) ? 'legato' : 'mono', portamento: { on: !!g(S(4, b)), time: u(g(S(5, b))) } },
      osc: [...[0, 1, 2, 3].map((i) => osc(g(S(3, i)), ...step(i), u(g(S(0x2a, i))), !!g(S(0, i)), { ...(i === 1 && g(S(0x3d)) ? { sync: true } : {}), ...(i < 2 && plainOf(g(S(3, i))) === 'pulse' ? { pulseWidth: u(g(S(0x3a, i))), pwmDepth: Math.abs(bip(g(S(0x3c, i, 0)))) } : {}) })), osc(312, 0, 0, u(g(S(0x2a, 5))), !!g(S(0, 5)))],
      pitch: { lfo1: bip(g(S(8, b, 0))), lfo2: bip(g(S(8, b, 1))), envDepth: bip(g(S(0x15, b))), env: { attack: u(g(S(0x0c, b))), decay: u(g(S(0x0e, b))) } },
      filter: { type: FILTER[g(S(0x48))], cutoff: u(g(S(0x49))), resonance: u(g(S(0x4a))), keyTrack: bip(g(S(0x4c)), 128), envDepth: bip(g(S(0x59))), lfo1: bip(g(S(0x4e, 0, 0))), lfo2: bip(g(S(0x4e, 0, 1))), env: total ? env(0x4f, 0) : env(0x1f, b) },
      amp: { level: u(g(K(3, 8))), lfo1: bip(g(S(0x2f, b, 0))), lfo2: bip(g(S(0x2f, b, 1))), env: env(0x30, b) },
      lfo: [0, 1].map((i) => ({ wave: LFO[g(S(0x5b, i))] ?? 'sine', rate: u(g(S(0x5d, i))), fade: u(g(S(0x60, i))) })),
      velocity: { on: g(S(0x2c, b)) !== 0 || g(S(0x4b)) !== 0, depths: { amp: bip(g(S(0x2c, b))), cutoff: bip(g(S(0x4b))) } },
    };
  },
  hex(d, g) {
    const l = [0, 1, 2, 3, 4, 5], b = l.find((i) => g(H(0, i))) ?? 0, t = (p, base) => Math.max(0, Math.min(1, base + g(H(p, b)) / 256));
    return {
      voice: { mode: 'poly' },
      osc: l.map((i) => osc(g(H(2, i)), g(H(4, i)), Math.round(g(H(5, i)) * 100 / 256), Math.min(1, Math.max(0, (g(H(0x0a, i)) + 128) / 128)), !!g(H(0, i)), { low: g(H(0x0f, i)), high: g(H(0x10, i)) })),
      filter: { type: 'lpf', cutoff: Math.min(1, (g(H(0x0b, b)) + 128) / 128), resonance: 0, envDepth: 0 },
      amp: { level: u(g(K(3, 8))), lfo1: bip(g(H(0x20)), 128), env: { attack: t(6, 0.1), decay: t(7, 0.5), sustain: t(8, 0.8), release: t(9, 0.3) } },
      pitch: { lfo1: bip(g(H(0x19)), 128) },
      lfo: [{ wave: LFO[g(H(0x15))] ?? 'sine', rate: u(g(H(0x16))), fade: u(g(H(0x18))) }, { wave: LFO[g(H(0x1c))] ?? 'sine', rate: u(g(H(0x1d))) }],
      velocity: { on: g(H(0x0c, b)) > -128, depths: { amp: bip(g(H(0x0c, b)), 128) } },
    };
  },
  organ(d, g) {
    const o = (p, b = 0) => g(K(CAT.organ, p, b)), ratio = [-12, 0, 12, 24, 36, 7, 19, 28, 31];
    return { voice: { mode: 'poly' }, osc: ratio.map((coarse, b) => ({ on: o(0, b) > 0, wave: 'sine', coarse, fine: 0, level: o(0, b) / 8 })), amp: { level: u(g(K(3, 8))), env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, pitch: { lfo1: u(o(7)) }, lfo: [{ wave: 'sine', rate: u(o(6)) }] };
  },
  pcm(d, g) {
    const t = (p, base) => Math.max(0, Math.min(1, base + g(M(p)) / 128));
    return { voice: { mode: 'poly', octave: g(M(0x1e)) }, amp: { level: u(g(K(3, 8))), env: { attack: t(0x17, 0.1), decay: 0.5, sustain: 0.8, release: t(0x18, 0.3) } }, filter: { type: 'lpf', cutoff: t(0x19, 0.5), resonance: 0 }, pitch: { lfo1: Math.max(0, g(M(0x1b)) / 64) }, lfo: [{ wave: ['sine', 'triangle', 'saw', 'square'][g(M(0x1a))] ?? 'sine', rate: t(0x1c, 0.5), fade: t(0x1d, 0) }] };
  },
  drums(d) {
    return { keys: Array.from({ length: 128 }, (_, k) => ({ note: k, name: P.drumOf(d, k) })).filter((x) => x.name && x.name !== 'Blank Inst') };
  },
};
/** Fill a tone in from the shared model: set(key, value, what) writes it and says so. */
const FROM = {
  solo(d, c, r, set) {
    const list = (c.osc ?? []).filter((x) => x && x.on !== false), noise = list.find((x) => x.wave === 'noise'), rest = list.filter((x) => x !== noise);
    let synth = 0, pcm = 2; const used = [];
    rest.forEach((x, i) => {
      const w = String(x.wave ?? 'saw'), rom = /^(rom|sample):/.test(w), at = rom ? (pcm < 4 ? pcm++ : -1) : synth < 2 ? synth++ : -1, what = `Oscillator ${i + 1}`;
      if (at < 0) { r.dropped.push(`${what} (${rom ? 'two PCM waves' : 'two synth waves'} at most)`); return; }
      used.push(at); set(S(0, at), 1);
      if (rom) { const n = nearestName(w.replace(/^\w+:/, ''), PCM), k = Math.max(0, n); set(S(3, at), 326 + k); (n >= 0 && PCM[n] === w.slice(4) ? r.mapped : r.approximated).push(`${what} ${w.replace(/^\w+:/, '')} as ${PCM[k]}`); }
      else { const pwm = num(x.pulseWidth) || w === 'pulse'; set(S(3, at), pwm ? waveNo('PWM') : PLAIN[w] ?? PLAIN.saw); (PLAIN[w] && !['supersaw', 'feedback', 'triangle-mod'].includes(w) ? r.mapped : r.approximated).push(`${what} ${w}`); if (pwm) { set(S(0x3a, at), (x.pulseWidth ?? 0) * 127); set(S(0x3c, at, 0), (x.pwmDepth ?? 0) * 63); } }
      const semi = (x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) + (num(x.fine) ? x.fine / 100 : 0);
      set(S(9, at), semi * 128 / 12, `${what} pitch`); set(S(0x2a, at), (x.level ?? 1) * 127);
      if (x.sync && at === 1) set(S(0x3d), 1, 'Oscillator sync');
    });
    if (rest.length) for (const i of [0, 1, 2, 3]) if (!used.includes(i)) set(S(0, i), 0);
    if (c.osc) { set(S(0, 5), noise ? 1 : 0); if (noise) set(S(0x2a, 5), (noise.level ?? 1) * 127, 'Noise'); }
    if (c.mix?.ring) r.dropped.push('Ring modulation'); if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const f = c.filter, a = c.amp, p = c.pitch, v = c.voice;
    const env = (e, from, blocks, what) => { if (!e) return; for (const b of blocks) { set(S(from, b), 0); set(S(from + 1, b), (e.attack ?? 0) * 127); set(S(from + 2, b), 127); set(S(from + 3, b), (e.decay ?? 0) * 127); set(S(from + 4, b), (e.sustain ?? 1) * 127); set(S(from + 5, b), (e.release ?? 0) * 127); set(S(from + 6, b), 0); set(S(from + 7, b), 0); set(S(from + 8, b), 0); } r.mapped.push(what); };
    if (f) {
      const type = FILTER.indexOf(f.type ?? 'lpf'); set(S(0x48), Math.max(0, type)); (type < 0 ? r.approximated : r.mapped).push(`Filter ${f.type ?? 'lpf'}`);
      set(S(0x49), (f.cutoff ?? 1) * 127); set(S(0x4a), (f.resonance ?? 0) * 127); set(S(0x4c), (f.keyTrack ?? 0) * 127); set(S(0x59), (f.envDepth ?? 0) * 63); set(S(0x4e, 0, 0), (f.lfo1 ?? 0) * 63); set(S(0x4e, 0, 1), (f.lfo2 ?? 0) * 63);
      env(f.env, 0x4f, [0], 'Filter envelope');
    }
    if (a) { env(a.env, 0x30, [0, 1, 2, 3, 5], 'Amplifier envelope'); for (const b of [0, 1, 2, 3, 5]) { set(S(0x2f, b, 0), (a.lfo1 ?? 0) * 63); set(S(0x2f, b, 1), (a.lfo2 ?? 0) * 63); } }
    if (p) for (const b of [0, 1, 2, 3]) { set(S(8, b, 0), (p.lfo1 ?? 0) * 63); set(S(8, b, 1), (p.lfo2 ?? 0) * 63); set(S(0x15, b), (p.envDepth ?? 0) * 63); if (p.envDepth) { set(S(0x0c, b), (p.env?.attack ?? 0) * 127); set(S(0x0d, b), 63); set(S(0x0e, b), (p.env?.decay ?? 0) * 127); } }
    if (v?.mode === 'poly' || v?.mode === 'unison') r.approximated.push('Voices: the Solo Synth plays one note');
    for (const b of [0, 1, 2, 3, 5]) set(S(6, b), v?.mode === 'legato' ? 1 : 0);
    if (v?.portamento) for (const b of [0, 1, 2, 3]) { set(S(4, b), v.portamento.on ? 1 : 0); set(S(5, b), (v.portamento.time ?? 0) * 127, 'Portamento'); }
    (c.lfo ?? []).slice(0, 2).forEach((l, i) => { if (!l) return; if (l.wave) set(S(0x5b, i), LFO_AT[l.wave] ?? 0); if (num(l.rate)) { set(S(0x5c, i), 0); set(S(0x5d, i), l.rate * 127, `LFO ${i + 1}`); } if (i === 0 || num(l.rate)) set(S(0x5e, i), 127); if (num(l.fade)) set(S(0x60, i), l.fade * 127); });
    if (c.velocity?.depths) { for (const b of [0, 1, 2, 3, 5]) set(S(0x2c, b), (c.velocity.depths.amp ?? c.velocity.depths.level ?? 0) * 63); set(S(0x4b), (c.velocity.depths.cutoff ?? 0) * 63); }
  },
  hex(d, c, r, set) {
    const list = (c.osc ?? []).filter((x) => x && x.on !== false).slice(0, 6);
    for (let i = 0; i < 6 && c.osc; i++) {
      const x = list[i]; set(H(0, i), x ? 1 : 0);
      if (!x) continue;
      const w = String(x.wave ?? 'saw').replace(/^\w+:/, ''), n = nearestName({ saw: 'Saw', sine: 'Sine', square: 'Square', triangle: 'Triang' }[w] ?? w, HEX), at = n < 0 ? HEX_SINE : n;
      set(H(2, i), 326 + at); (HEX[at] === w ? r.mapped : r.approximated).push(`Oscillator ${i + 1} ${w} as ${HEX[at]}`);
      set(H(4, i), num(x.coarse) ? x.coarse : 0); set(H(5, i), (x.fine ?? 0) * 2.56); set(H(0x0a, i), (x.level ?? 1) * 128 - 128);
      if (num(x.low)) set(H(0x0f, i), x.low); if (num(x.high)) set(H(0x10, i), x.high);
      const e = c.amp?.env; if (e) { set(H(6, i), ((e.attack ?? 0) - 0.1) * 256); set(H(7, i), ((e.decay ?? 0.5) - 0.5) * 256); set(H(8, i), ((e.sustain ?? 0.8) - 0.8) * 256); set(H(9, i), ((e.release ?? 0.3) - 0.3) * 256); }
      if (num(c.filter?.cutoff)) set(H(0x0b, i), c.filter.cutoff * 128 - 128);
      if (num(c.velocity?.depths?.amp)) set(H(0x0c, i), c.velocity.depths.amp * 127);
    }
    if ((c.osc ?? []).length > 6) r.dropped.push('Oscillators after the sixth');
    if (c.amp?.env) r.approximated.push('Envelope as changes from the waves\' own');
    if (c.filter?.type && c.filter.type !== 'lpf') r.dropped.push(`Filter ${c.filter.type}`); if (c.filter?.resonance) r.dropped.push('Resonance');
    const l = c.lfo?.[0]; if (l) { set(H(0x15), Math.min(6, LFO_AT[l.wave] ?? 0)); if (num(l.rate)) set(H(0x16), l.rate * 127, 'LFO 1'); if (num(l.fade)) set(H(0x18), l.fade * 127); }
    if (num(c.pitch?.lfo1)) set(H(0x19), c.pitch.lfo1 * 127);
  },
  organ(d, c, r, set) {
    const ratio = [-12, 0, 12, 24, 36, 7, 19, 28, 31];
    if (c.osc?.length) {
      const level = new Array(9).fill(0);
      for (const x of c.osc) { if (!x || x.on === false || x.wave === 'noise') continue; const s = num(x.coarse) ? x.coarse : 0, b = ratio.reduce((m, v, i) => (Math.abs(v - s) < Math.abs(ratio[m] - s) ? i : m), 0); level[b] = Math.max(level[b], x.level ?? 1); }
      level.forEach((v, b) => set(K(CAT.organ, 0, b), v * 8)); (c.osc.every((x) => !x || x.wave === 'sine') ? r.mapped : r.approximated).push('Oscillators as drawbars');
    }
    if (num(c.lfo?.[0]?.rate)) set(K(CAT.organ, 6), c.lfo[0].rate * 127, 'Vibrato'); if (num(c.pitch?.lfo1)) set(K(CAT.organ, 7), Math.abs(c.pitch.lfo1) * 127);
    if (c.filter) r.dropped.push('Filter');
  },
  pcm(d, c, r, set) {
    r.dropped.push('Waves: a PCM tone keeps those of the tone it starts from');
    if (num(c.voice?.octave)) set(M(0x1e), c.voice.octave, 'Octave');
    const e = c.amp?.env; if (e) { set(M(0x17), ((e.attack ?? 0.1) - 0.1) * 128); set(M(0x18), ((e.release ?? 0.3) - 0.3) * 128); r.approximated.push('Envelope: attack and release'); }
    if (num(c.filter?.cutoff)) { set(M(0x19), (c.filter.cutoff - 0.5) * 128); r.approximated.push('Cutoff'); }
    const l = c.lfo?.[0]; if (l) { set(M(0x1a), { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, pulse: 3 }[l.wave] ?? 0); if (num(l.rate)) set(M(0x1c), (l.rate - 0.5) * 128, 'Vibrato'); if (num(l.fade)) set(M(0x1d), l.fade * 128); }
    if (num(c.pitch?.lfo1)) set(M(0x1b), Math.max(0, c.pitch.lfo1) * 64);
  },
  drums(d, c, r, set) {
    if (!Array.isArray(c.keys)) { r.dropped.push('Sound settings (a drum kit has none of them)'); return; }
    let near = 0;
    for (const x of c.keys) { if (!(x?.note >= 0 && x.note < 128) || !x.name) continue; const i = nearestName(x.name, D.DRUM_NAMES); if (i < 0) { r.dropped.push(`${x.name} (no such instrument)`); continue; } if (D.DRUM_NAMES[i] !== x.name) near++; set(`k${x.note}i0`, P.DRUM_CHOICES[i][0]); }
    r[near ? 'approximated' : 'mapped'].push('Drum instruments by name');
  },
};

/** toCommon and fromCommon of one kind of tone. init(): its starting tone. */
export function toneTranslator(key, init) {
  const { params } = P.TONES[key], size = P.WRAP + SIZE[kindOf(key).cat];
  return {
    toCommon(d) {
      const { get } = paramIO(params, null);
      return { model: COMMON_MODEL, kind: key === 'drums' ? 'drumkit' : 'patch', name: P.TONE_NAME.get(d).trim(), ...TO[key](d, (k) => get(d, k)), effects: effects(d), extra: extraOf(key, d, 5) };
    },
    fromCommon(c, base) {
      const r = emptyReport(), whole = own(c, key, r, size);
      if (whole) return whole;
      const d = Uint8Array.from(base?.length === size ? base : init()), io = paramIO(params, r);
      FROM[key](d, c ?? {}, r, (k, v, what) => io.set(d, k, v, what));
      if (num(c.amp?.level)) io.set(d, K(3, 8), c.amp.level * 127, 'Volume');
      if (num(c.effects?.reverb?.level)) io.set(d, K(3, 1), c.effects.reverb.level * 127, 'Reverb send');
      const fx = c.effects?.delay ?? c.effects?.modulation;
      if (fx?.type) {
        const kind = effectKind(fx.type), types = key === 'solo' ? D.SOLO_DSP_TYPES : D.DSP_TYPES, t = kind && types.find((x) => effectKind(x[1].replace(/^\d+:/, '')) === kind);
        if (t) { io.set(d, K(3, 0x0b), t[0]); io.set(d, K(3, 4), 1); r.approximated.push(`Effect ${fx.type} as ${t[1].replace(/^\d+:/, '')}`); } else r.dropped.push(`Effect ${fx.type}`);
      }
      P.TONE_NAME.set(d, String(c.name ?? '').replace(/[^ -~]/g, ' '));
      return { data: d, report: tidy(r) };
    },
  };
}

// ---------------------------------------------------------------- performances
const F = (param, block = 0) => K(2, param, block);
const byKey = new Map(P.PERFORMANCE.map((p) => [p.key, p]));
export function performanceToCommon(d) {
  const g = (k) => readParam(d, byKey.get(k));
  const parts = P.PARTS.map((_, i) => {
    const n = g(F(0x69, i)), z = i < 4;
    return { on: !!g(F(0x68, i)), channel: g(F(0xc9, i)) - 1, bank: n < 629 ? 'preset' : 'user', program: n, name: D.TONE_NAMES[n] ?? P.toneLabel(n) ?? '', level: u(g(F(0x6c, i))), pan: bip(g(F(0x6e, i))), transpose: g(F(0x6b, i)) + (z ? g(F(0xbe, i)) + 12 * g(F(0xbd, i)) : 0), fine: g(F(0x6a, i)), low: z ? g(F(0xb9, i)) : 0, high: z ? g(F(0xba, i)) : 127 };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: P.PERFORMANCE_NAME.get(d).trim(), keyMode: 'multi', parts, tempo: g(F(0xa0)), extra: extraOf('performance', d, 232) };
}
export function performanceFromCommon(c, base, init) {
  const r = emptyReport(), whole = own(c, 'performance', r, SIZE[2]);
  if (whole) return whole;
  const d = Uint8Array.from(base?.length === SIZE[2] ? base : init()), io = paramIO(P.PERFORMANCE, r), set = (k, v) => { if (num(v)) io.set(d, k, v); };
  const parts = (c.parts ?? []).filter((p) => p && p.on !== false);
  parts.slice(0, 16).forEach((p, i) => {
    set(F(0x68, i), 1); if (Number.isInteger(p.channel)) set(F(0xc9, i), clamp(p.channel + 1, 0, 16)); set(F(0x6c, i), num(p.level) ? p.level * 127 : undefined); set(F(0x6e, i), num(p.pan) ? p.pan * 63 : undefined); set(F(0x6b, i), p.transpose); set(F(0x6a, i), p.fine);
    if (i < 4) { set(F(0xb8, i), 1); set(F(0xb9, i), p.low); set(F(0xba, i), p.high); }
  });
  if (parts.length) { r.mapped.push('Parts: channel, keys, volume, pan, transpose'); r.approximated.push('Tones left to choose (another instrument\'s program numbers do not apply)'); }
  if (parts.length > 16) r.dropped.push(`${parts.length - 16} part(s) beyond sixteen`);
  P.PERFORMANCE_NAME.set(d, String(c.name ?? '').replace(/[^ -~]/g, ' '));
  return { data: d, report: tidy(r) };
}
