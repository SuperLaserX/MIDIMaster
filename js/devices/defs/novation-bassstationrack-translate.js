// Programs of the Bass Station Rack to and from the common sound format: two oscillators (pulse or sawtooth), a low-pass filter of 12 or 24 dB, two
// envelopes, one LFO, one voice. No names, no noise and no effects.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './novation-bassstationrack-data.js';

export const FAMILY = 'novation-bass-station-rack';
const num = Number.isFinite, LFOS = ['sample-hold', 'triangle', 'saw'], MODES = ['mono', 'legato', 'legato'], lim = (x) => Math.max(-1, Math.min(1, x));
const amount = (v) => P.bend(v) / 128, knob = (x) => P.unbend(lim(x) * 127);
// the louder oscillator is 1
const levels = (v) => { const [a, b] = P.mixLevels(v), top = Math.max(a, b) || 1; return v < 85 ? [a, 0] : [a / top, b / top]; };

export function programToCommon(d) {
  const { get } = paramIO(P.PARAMS), u = (k) => get(d, k) / 255, [l1, l2] = levels(get(d, 'mix')), hard = P.twelve(d);
  const osc = [1, 2].map((n) => {
    const wave = get(d, `wave${n}`) ? 'saw' : 'pulse', by = get(d, `widthBy${n}`), off = Math.abs(get(d, `width${n}`) - 128) / 128, cents = n === 1 ? 0 : 100 * get(d, 'semitone') + P.detuneCents(get(d, 'detune')), coarse = Math.round(cents / 100);
    const shape = wave === 'saw' ? {} : by === 1 ? (off ? { pulseWidth: (1 - off) / 2 } : { pulseWidth: 0.5 }) : { pulseWidth: 0.5, pwmDepth: off };
    return { on: (n === 1 ? l1 : l2) > 0, wave, coarse: coarse + (n === 2 ? 12 * (get(d, 'range2') - 1) : 0), fine: cents - 100 * coarse, level: n === 1 ? l1 : l2, ...(n === 2 && get(d, 'sync') ? { sync: true } : {}), ...shape };
  });
  const eg = (n) => adsr(u(`attack${n}`), u(`decay${n}`), u(`sustain${n}`), u(`release${n}`)), glide = get(d, 'portamento'), v1 = u('velocity1'), v2 = u('velocity2'), bendBy = get(d, 'bendRange');
  // the pitch settings of each oscillator are its own: the common sound has one, of the louder oscillator
  const main = l1 >= l2 ? 1 : 2, pitch = { lfo1: amount(get(d, `lfo${main}`)), envDepth: amount(get(d, `env${main}`)) }; if (pitch.envDepth) pitch.env = { attack: u('attack2'), decay: u('decay2') };
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: MODES[get(d, 'trigger')], portamento: { on: glide > 3, time: Math.max(0, glide - 3) / 252 }, bendUp: bendBy, bendDown: bendBy }, osc, pitch,
    filter: { type: 'lpf', slope: hard ? 12 : 24, cutoff: hard ? (Math.max(64, Math.min(199, d[9])) - 64) / 135 : u('cutoff'), resonance: u('resonance'), envDepth: hard ? u('filterEnv') : amount(get(d, 'filterEnv')), lfo1: amount(get(d, 'filterLfo')), env: eg(2) },
    amp: { env: eg(1) }, lfo: [{ wave: LFOS[get(d, 'lfoWave')] ?? 'triangle', rate: u('speed'), fade: u('delay') }],
    velocity: { on: v1 > 0 || v2 > 0, depths: { ...(v1 ? { level: v1 } : {}), ...(v2 ? { modEnvelope: v2 } : {}) } }, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base ?? P.initProgram()), { set } = paramIO(P.PARAMS, r), u = (k, v, what) => { if (num(v)) set(d, k, clamp(255 * v, 0, 255), what); };
  const all = (c?.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), pitchOf = (o) => 100 * (({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0)) + (Number(o.fine) || 0);
  if (all.some((o) => o.wave === 'noise')) r.dropped.push('noise');
  const loud = all.filter((o) => o.wave !== 'noise').sort((a, b) => (b.level ?? 1) - (a.level ?? 1)), two = loud.slice(0, 2); if (loud.length > 2) r.dropped.push(`${loud.length - 2} more oscillator${loud.length > 3 ? 's' : ''}`);
  // only oscillator 2 has a pitch of its own and is the one that sync moves: the higher or synced one goes there
  if (two.length === 2 && ((two[0].sync && !two[1].sync) || (!two[1].sync && pitchOf(two[0]) > pitchOf(two[1])))) two.reverse();
  if (two.length) {
    const [a, b] = two; if (Math.abs(pitchOf(a)) > 1) r.approximated.push("oscillator 1 at 8': play it from another octave");
    if (b) {
      const cents = pitchOf(b) - pitchOf(a); let best = null;
      for (let range = 0; range < 4; range++) for (let semi = 0; semi <= 12; semi++) { const left = cents - 1200 * (range - 1) - 100 * semi, off = Math.max(0, Math.abs(left) - 396), cost = off * 100 + Math.abs(left); if (!best || cost < best.cost) best = { range, semi, left, off, cost }; }
      set(d, 'range2', best.range, 'oscillator pitch'); set(d, 'semitone', best.semi); set(d, 'detune', P.unbend(best.left / 3.125), Math.abs(best.left) > 1 ? 'detune' : undefined); if (best.off > 1) r.approximated.push('oscillator 2 pitch: the nearest the unit has'); set(d, 'sync', b.sync ? 1 : 0, b.sync ? 'oscillator sync' : undefined);
    }
    const [la, lb] = [a.level ?? 1, b?.level ?? 0]; set(d, 'mix', clamp(85 + (340 / Math.PI) * Math.atan2(lb, la), 85, 255), 'oscillator levels');
    two.forEach((o, i) => {
      const n = i + 1, pulse = /pulse|square/.test(o.wave); set(d, `wave${n}`, pulse ? 0 : 1, 'oscillator waves'); if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as sawtooth`);
      if (!pulse) return; const wide = o.wave === 'square' ? 0.5 : o.pulseWidth ?? 0.25; set(d, `widthBy${n}`, o.pwmDepth ? 0 : 1); set(d, `width${n}`, o.pwmDepth ? clamp(128 + 127 * o.pwmDepth, 128, 255) : clamp(128 + 256 * Math.abs(0.5 - wide), 128, 255), o.pwmDepth ? 'pulse width modulation' : 'pulse width'); if (o.pwmDepth) r.approximated.push('pulse width modulation: from the second LFO, with its fixed speed');
    });
  }
  const f = c?.filter, eg = (n, e, what) => { if (!e) return; u(`attack${n}`, e.attack, what); u(`decay${n}`, e.decay); u(`sustain${n}`, e.sustain); u(`release${n}`, e.release); };
  if (f) {
    const hard = num(f.slope) && f.slope < 18; set(d, 'slope', hard ? 1 : 0, 'filter slope'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    if (num(f.cutoff)) set(d, 'cutoff', hard ? clamp(64 + 135 * f.cutoff, 64, 199) : clamp(255 * f.cutoff, 0, 255), 'filter cutoff'); u('resonance', f.resonance, 'resonance');
    if (num(f.envDepth)) { set(d, 'filterEnv', hard ? clamp(255 * f.envDepth, 0, 255) : knob(f.envDepth), 'filter envelope depth'); if (hard && f.envDepth < 0) r.dropped.push('the downward filter envelope (not with 12 dB)'); }
    if (num(f.lfo1)) set(d, 'filterLfo', knob(f.lfo1), f.lfo1 ? 'LFO to filter' : undefined); if (f.lfo2) r.dropped.push('LFO 2 to filter'); if (num(f.keyTrack) && f.keyTrack !== 1) r.dropped.push('filter key follow'); eg(2, f.env, 'filter envelope');
  }
  eg(1, c?.amp?.env, 'amplifier envelope');
  const p = c?.pitch || {}; for (const n of [1, 2]) { if (num(p.lfo1)) set(d, `lfo${n}`, knob(p.lfo1), p.lfo1 ? 'LFO to pitch' : undefined); if (num(p.envDepth)) set(d, `env${n}`, knob(p.envDepth), p.envDepth ? 'envelope to pitch' : undefined); }
  if (p.envDepth && p.env && f?.env) r.approximated.push('pitch envelope: envelope 2, which also moves the filter'); if (p.lfo2) r.dropped.push('LFO 2 to pitch');
  const l = c?.lfo?.[0]; if (l) { u('speed', l.rate, 'LFO speed'); u('delay', l.fade); set(d, 'clock', 0); if (l.wave) { const w = LFOS.indexOf(l.wave); set(d, 'lfoWave', w < 0 ? 1 : w, w < 0 ? undefined : 'LFO waveform'); if (w < 0) r.approximated.push(`LFO waveform ${l.wave} as triangle`); } } if (c?.lfo?.[1]) r.dropped.push('LFO 2');
  const v = c?.voice || {}; if (v.portamento) set(d, 'portamento', v.portamento.on === false || !v.portamento.time ? 0 : clamp(3 + 252 * v.portamento.time, 4, 255), 'portamento'); if (v.mode) set(d, 'trigger', v.mode === 'legato' ? 1 : 0, 'triggering'); if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('one voice');
  if (num(v.bendUp)) { set(d, 'bendRange', clamp(Math.abs(v.bendUp), 0, 12), 'pitch bend range'); if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('pitch bend range: the same up and down'); }
  if (c?.velocity) { const on = c.velocity.on !== false, x = c.velocity.depths || {}; set(d, 'velocity1', on ? clamp(255 * Math.max(0, x.level || 0), 0, 255) : 0, 'velocity'); set(d, 'velocity2', on ? clamp(255 * Math.max(0, x.modEnvelope || x.cutoff || 0), 0, 255) : 0); }
  if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation'); if (c?.amp?.lfo1 || c?.amp?.lfo2) r.dropped.push('tremolo'); for (const [key, e] of Object.entries(c?.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key); if (c?.name) r.dropped.push('the name (programs have numbers only)');
  return { data: P.usable(d), report: tidy(r) };
}
