// Voices of the Oxford OSCar to and from the common sound format. The unit is a mono synth (or two notes in DUO) with two oscillators, noise, two
// filters in a row, one LFO and two envelopes; it has no names, no velocity and no effects.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './oxford-oscar-data.js';

export const FAMILY = 'oxford-oscar';
const num = Number.isFinite, WAVES = ['triangle', 'saw', 'square', 'pulse', 'pulse'], LFOS = ['triangle', 'saw', 'square', null, null, 'sample-hold'], TYPES = ['lpf', 'bpf', 'hpf'];
/** A knob with 0 in its middle, as -1 ... 1, and the knob for such a value. */
const middle = (key) => (v) => Math.max(-1, Math.min(1, (P.working(key, v) - 128) / 112));
const knobFor = (key, x) => P.upTo(256).reduce((best, v) => (Math.abs(middle(key)(v) - x) < Math.abs(middle(key)(best) - x) ? v : best), 128);
const centsOf = (v) => ((128 - P.working('detune', v)) * 200) / 256;
const sides = (v) => [v < 128 ? 1 : (255 - v) / 127, v < 128 ? v / 127 : 1];
const balanceFor = (a, b) => { const top = Math.max(a, b); return top <= 0 ? 0 : a >= b ? clamp((127 * b) / top, 0, 127) : clamp(255 - (127 * a) / top, 128, 255); };

export function voiceToCommon(d) {
  const { get } = paramIO(P.PARAMS), u = (k) => get(d, k) / 255, w1 = get(d, 'wave1'), w2 = get(d, 'wave2');
  const [one, two] = sides(get(d, 'oscBalance')), [osc, noise] = sides(get(d, 'noiseBalance')), base = 7 - get(d, 'transpose') + 12 * (get(d, 'octave') - 4);
  const make = (w, coarse, fine, level) => ({ wave: w < 5 ? WAVES[w] : `rom:OSCar ${w < 11 ? `preset -${w - 3}` : `user ${P.waveLabel(w - 11)}`}`, coarse, fine, level, ...(w === 3 ? { pulseWidth: 0.5 * (1 - u('pw')) } : w === 4 ? { pulseWidth: 0.5, pwmDepth: u('pw') } : {}) });
  const list = [];
  if (w1 !== 5 && one * osc > 0) list.push(make(w1, base, 0, one * osc));
  if ((w2 === 5 ? w1 : w2) !== 5 && two * osc > 0) list.push(make(w2 === 5 ? w1 : w2, base + 12 * (get(d, 'shift') - 2) + 7 - get(d, 'interval'), Math.round(centsOf(get(d, 'detune'))), two * osc));
  if (noise > 0) list.push({ wave: 'noise', level: noise });
  const type = get(d, 'filterType'), glide = get(d, 'glide'), lfo = LFOS[get(d, 'lfoWave')], bend = Math.round(14 * u('bend')), lfoPitch = -middle('lfoPitch')(get(d, 'lfoPitch'));
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: get(d, 'trigger') === 0 ? 'legato' : 'mono', bendUp: bend, bendDown: bend, portamento: { on: glide > 0, time: glide / 255 } },
    osc: list, pitch: { lfo1: lfo ? lfoPitch : 0 },
    filter: { type: TYPES[type & 3] ?? 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('q'), keyTrack: type & 4 ? 0 : 1, envDepth: middle('envFilter')(get(d, 'envFilter')), lfo1: lfo ? middle('lfoFilter')(get(d, 'lfoFilter')) : 0, env: adsr(u('attack2'), u('decay2'), u('sustain2'), u('release2')) },
    amp: { level: 1, env: adsr(u('attack1'), u('decay1'), u('sustain1'), u('release1')) },
    lfo: [{ ...(lfo ? { wave: lfo } : {}), rate: u('lfoRate'), fade: u('intro') }],
    extra: { family: FAMILY, voice: toBase64(d), match: hashBytes(d) },
  };
}

export function voiceFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.voice ? fromBase64(c.extra.voice) : null;
  if (mine?.length === P.VOICE) { r.mapped.push('the whole voice (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base ?? P.initVoice()), { set } = paramIO(P.PARAMS, r), u = (k, v, what) => { if (num(v)) set(d, k, clamp(255 * v, 0, 255), what); };
  const oscs = (c?.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), tuned = oscs.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  // the two loudest; one that only repeats another adds nothing
  const list = []; for (const o of [...tuned].sort((a, b) => (b.level ?? 1) - (a.level ?? 1))) if (!list.some((x) => x.wave === o.wave && Math.abs(pitchOf(x) - pitchOf(o)) < 0.005)) list.push(o);
  if (list.length > 2) r.dropped.push(`${list.length - 2} more oscillator${list.length > 3 ? 's' : ''}`);
  const place = (o, key) => {
    const rom = /^rom:OSCar (preset|user) -(\d+)/.exec(o.wave), w = o.wave;
    const at = rom ? Number(rom[2]) + 3 : /pulse/.test(w) ? (o.pwmDepth ? 4 : 3) : /square/.test(w) ? (o.pwmDepth ? 4 : 2) : /triangle|sine/.test(w) ? 0 : 1;
    set(d, key, at, 'oscillator waveforms'); if (rom?.[1] === 'user') r.approximated.push('a user waveform: the one that this unit holds under the number');
    if (!rom && !/^(triangle|saw|square|pulse)$/.test(w)) r.approximated.push(`waveform ${String(w).replace(/^rom:/, '')} as ${['triangle', 'sawtooth', 'square', 'pulse', 'PWM'][at]}`);
    if (at === 3) u('pw', 1 - 2 * Math.min(0.5, o.pulseWidth ?? 0.25), 'pulse width'); if (at === 4) u('pw', o.pwmDepth, 'pulse width modulation');
    if (o.sync) r.dropped.push('oscillator sync');
  };
  const [one, two] = list.length ? list : [null, null];
  if (one) {
    place(one, 'wave1');
    const at = Math.round(pitchOf(one)), octave = clamp(Math.round(at / 12), -2, 2), semi = clamp(at - 12 * octave, -7, 7);
    set(d, 'octave', 4 + octave, 'oscillator pitch'); set(d, 'transpose', 7 - semi); if (Math.abs(at - 12 * octave - semi) > 0.5) r.approximated.push('oscillator pitch: the nearest the unit has');
    if (two) {
      place(two, 'wave2');
      const apart = pitchOf(two) - pitchOf(one), whole = Math.round(apart), shift = clamp(Math.round(whole / 12), -2, 3), step = clamp(whole - 12 * shift, -7, 7), cents = Math.round(100 * (apart - whole));
      set(d, 'shift', 2 + shift, 'second oscillator'); set(d, 'interval', 7 - step);
      set(d, 'detune', cents ? P.upTo(256).reduce((x, v) => (Math.abs(centsOf(v) - cents) < Math.abs(centsOf(x) - cents) ? v : x), 128) : 128, 'detune');
    }
    set(d, 'oscBalance', two ? balanceFor(one.level ?? 1, two.level ?? 1) : 0, 'levels');
  } else set(d, 'wave1', 5);
  set(d, 'noiseBalance', noise ? (one ? balanceFor(Math.max(one.level ?? 1, two?.level ?? 0), noise.level ?? 1) : 255) : 0, noise ? 'noise' : undefined);
  const f = c?.filter, eg = (n, x, what) => { if (!x) return; u(`attack${n}`, x.attack, what); u(`decay${n}`, x.decay); u(`sustain${n}`, x.sustain); u(`release${n}`, x.release); };
  if (f) {
    const t = TYPES.indexOf(f.type ?? 'lpf'); if (t < 0) r.approximated.push(`filter type ${f.type} as low-pass`);
    set(d, 'filterType', Math.max(0, t) + ((f.keyTrack ?? 1) < 0.5 ? 4 : 0), 'filter type'); if (num(f.keyTrack) && f.keyTrack > 0.02 && f.keyTrack < 0.98) r.approximated.push('filter key follow: on or off only');
    u('cutoff', f.cutoff, 'filter cutoff'); u('q', f.resonance, 'resonance'); set(d, 'separation', 0); if (num(f.envDepth)) set(d, 'envFilter', knobFor('envFilter', f.envDepth), 'filter envelope depth');
    eg(2, f.env, 'filter envelope'); if (d[11] < 4) d[11] = 4; // (0 turns Release into a delay)
  }
  eg(1, c?.amp?.env, 'amplifier envelope');
  const depth = (k) => Math.abs(c?.pitch?.[k] || 0) + Math.abs(f?.[k] || 0), k = depth('lfo2') > depth('lfo1') ? 'lfo2' : 'lfo1', l = c?.lfo?.[k === 'lfo2' ? 1 : 0] ?? c?.lfo?.[0];
  if (l) { u('lfoRate', l.rate, 'LFO speed'); u('intro', l.fade ?? 0); const w = LFOS.indexOf(l.wave); if (l.wave) { set(d, 'lfoWave', w < 0 ? 0 : w, w < 0 ? undefined : 'LFO waveform'); if (w < 0) r.approximated.push(`LFO waveform ${l.wave} as triangle`); } }
  set(d, 'lfoPitch', knobFor('lfoPitch', -(c?.pitch?.[k] || 0)), depth(k) ? 'LFO depth' : undefined); set(d, 'lfoFilter', knobFor('lfoFilter', f?.[k] || 0));
  if (depth(k === 'lfo1' ? 'lfo2' : 'lfo1')) r.dropped.push('the second LFO (the unit has one)');
  if (c?.amp?.lfo1 || c?.amp?.lfo2) r.dropped.push('tremolo');
  const v = c?.voice || {};
  if (num(v.bendUp)) set(d, 'bend', clamp((255 * v.bendUp) / 14, 0, 255), 'bend range');
  if (v.portamento) { set(d, 'glideType', 0); set(d, 'glide', v.portamento.on === false ? 0 : clamp(255 * (v.portamento.time ?? 0), 0, 255), 'portamento'); }
  if (v.mode) set(d, 'trigger', v.mode === 'legato' ? 0 : 1, 'triggering'); if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('one voice: the unit is a mono synth');
  if (c?.pitch?.envDepth) r.dropped.push('pitch envelope'); if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c?.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity');
  for (const [key, e] of Object.entries(c?.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  if (c?.name) r.dropped.push('the name (voices have numbers only)');
  return { data: d, report: tidy(r) };
}
