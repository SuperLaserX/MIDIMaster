// Programs of the Chroma Polaris to and from the common sound format: two oscillators (sawtooths or pulse), noise, a 24 dB low-pass
// filter, an envelope for filter, pulse width and oscillator 2, an envelope for the volume, and one sweep (LFO).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import * as P from './rhodes-polaris-common.js';

export const FAMILY = 'rhodes-chroma-polaris';
const num = Number.isFinite, NORMAL = 12; // a transpose of 12 plays the key's own pitch

export function toCommon(src) {
  const d = P.tidyProgram(src), g = (k) => P.get(d, k), osc = [];
  for (const n of [1, 2]) {
    const pulse = g(`wave${n}`), width = (g(`width${n}`) + 64) / 128, pwm = g(`pwm${n}`), x = g('detune'); if (pulse && g(`width${n}`) === -64 && !pwm && !g('ring')) continue; // a pulse of 0% is silent
    osc.push({ wave: pulse ? 'pulse' : 'saw', coarse: g(`transpose${n}`) - NORMAL, fine: n === 2 ? Math.round((x < 0 ? -x / 4 : (100 * x) / 63)) : 0, level: 1, ...(pulse ? { pulseWidth: width, pwmDepth: Math.abs(pwm) / 64 } : { control1: width }), ...(n === 2 && g('sync') ? { sync: true } : {}) });
  }
  if (g('noise')) osc.push({ wave: 'noise', level: 0.7 });
  const e = (k) => g(k) / 63, vib = g('vibrato1') / 64;
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', portamento: { on: g('glide') > 0, time: e('glide') }, bendUp: Math.round(12 * (Math.abs(g('bendRange')) / 15) ** 2), bendDown: Math.round(12 * (Math.abs(g('bendRange')) / 15) ** 2) }, osc,
    mix: g('ring') ? { ring: 1 } : {}, pitch: { lfo1: vib, ...(g('env2') ? { envDepth: g('env2') / 64, env: { attack: e('attack'), decay: e('decay') }, target: 'osc2' } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: g('cutoff') / 127, resonance: g('resonance') / 7, keyTrack: Math.max(-1, g('track') / 63), envDepth: g('envDepth') / 64, lfo1: g('sweep') / 64, env: { attack: e('attack'), decay: e('decay'), sustain: e('sustain'), release: e('release') } },
    amp: { level: g('volume') / 255, env: { attack: e('volAttack'), decay: e('volDecay'), sustain: g('volDecay') === 63 ? 1 : 0, release: e('volRelease') } },
    lfo: [{ wave: g('shape') ? 'square' : 'sine', rate: g('rate') / 127, fade: e('delay') }],
    velocity: { on: !!(g('envTouch') || g('volTouch')), depths: { ...(g('volTouch') ? { level: 1 } : {}), ...(g('envTouch') ? { filterEnv: 1 } : {}) } },
    extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (own?.length === P.PROGRAM) { r.mapped.push('the whole program (the same settings)'); return { data: P.tidyProgram(own), report: r }; }
  const d = Uint8Array.from(base ?? P.initProgram()), set = (k, v, what) => { if (!num(v)) return; const [a, b] = P.limits(k); P.set(d, k, clamp(v, a, b)); if (what) r.mapped.push(what); };
  const list = (c?.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = list.some((o) => o.wave === 'noise'), pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const loud = list.filter((o) => o.wave !== 'noise').sort((a, b) => (b.level ?? 1) - (a.level ?? 1)), two = loud.slice(0, 2);
  if (loud.length > 2) r.dropped.push(`${loud.length - 2} more oscillator${loud.length > 3 ? 's' : ''}`);
  // oscillator 2 has the sync, and only it can be sharp: it takes the synced one, else the higher one
  if (two[1] && (two[0].sync || (!two[1].sync && pitchOf(two[0]) > pitchOf(two[1])))) two.reverse();
  for (const n of [1, 2]) {
    const o = two[n - 1]; set(`pwm${n}`, 0); if (!o) { set(`wave${n}`, 1); set(`width${n}`, -64); continue; } // off: a pulse of 0%
    const pulse = /pulse|square|triangle|sine/.test(o.wave); set(`wave${n}`, pulse ? 1 : 0, 'oscillators'); set(`width${n}`, pulse ? (o.wave === 'pulse' && num(o.pulseWidth) ? 128 * o.pulseWidth - 64 : 0) : o.wave === 'supersaw' ? 0 : -64);
    if (pulse && P.get(d, `width${n}`) === -64) set(`width${n}`, -60);
    if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${pulse ? 'pulse' : 'sawtooths'}`);
    if (o.pwmDepth) { set(`pwm${n}`, 63 * o.pwmDepth, 'pulse width modulation'); set(`source${n}`, 0); }
    const p = pitchOf(o) - (two[0] ? 0 : 0), semi = Math.floor(p + 1e-6), cent = Math.round(100 * (p - semi)); set(`transpose${n}`, semi + NORMAL, 'oscillator pitch');
    if (semi + NORMAL !== P.get(d, `transpose${n}`)) r.approximated.push('oscillator pitch: the nearest the unit has');
    if (n === 2) set('detune', (63 * cent) / 100, cent ? 'detune' : ''); else if (cent) { set('transpose1', Math.round(p) + NORMAL); r.approximated.push('fine tuning: oscillator 2 only'); }
  }
  set('noise', noise ? 1 : 0, noise ? 'noise' : ''); set('sync', two[1]?.sync ? 1 : 0); set('ring', c?.mix?.ring > 0.3 ? 1 : 0, c?.mix?.ring > 0.3 ? 'ring modulation' : ''); if (c?.mix?.crossMod) r.dropped.push('cross modulation');
  const f = c?.filter, u = (k, v, what) => set(k, num(v) ? 63 * v : NaN, what);
  if (f) {
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); else if (f.slope && f.slope !== 24) r.approximated.push('filter slope: 24 dB');
    set('cutoff', num(f.cutoff) ? 127 * f.cutoff : NaN, 'filter cutoff'); set('resonance', num(f.resonance) ? 7 * f.resonance : NaN, 'resonance'); u('track', f.keyTrack, 'filter key follow'); u('envDepth', f.envDepth, 'filter envelope depth'); u('sweep', f.lfo1 ?? 0);
    if (f.lfo2) r.dropped.push('LFO 2 to the filter');
    if (f.env) { u('attack', f.env.attack, 'filter envelope'); u('decay', f.env.decay); u('sustain', f.env.sustain); u('release', f.env.release); set('sustainDecay', 63); }
  }
  const a = c?.amp;
  if (a?.env) { const s = a.env.sustain ?? 1; u('volAttack', a.env.attack, 'volume envelope'); u('volRelease', a.env.release); if (s >= 0.5) set('volDecay', 63); else u('volDecay', Math.min(62 / 63, a.env.decay ?? 1)); if (s > 0.02 && s < 0.98) r.approximated.push(`volume envelope: ${s >= 0.5 ? 'holds at full level' : 'falls to silence'} (no sustain level)`); }
  set('volume', num(a?.level) ? 255 * a.level : NaN, 'volume'); if (a?.lfo1 || a?.lfo2) r.dropped.push('tremolo');
  const l = c?.lfo?.[0], p = c?.pitch;
  if (l) { set('rate', num(l.rate) ? 127 * l.rate : NaN, 'sweep rate'); if (l.wave) { set('shape', l.wave === 'square' ? 1 : 0); if (!/^(sine|square)$/.test(l.wave)) r.approximated.push(`LFO waveform ${l.wave} as sine`); } u('delay', l.fade ?? 0); }
  if (c?.lfo?.[1] && (p?.lfo2 || f?.lfo2)) r.dropped.push('LFO 2');
  if (p) { set('vibrato1', 63 * (p.lfo1 || 0), p.lfo1 ? 'vibrato' : ''); set('vibrato2', -64); if (p.envDepth) { set('env2', 63 * p.envDepth, 'envelope to the pitch of oscillator 2'); r.approximated.push('pitch envelope: the filter envelope, on oscillator 2 only'); } else set('env2', 0); }
  const v = c?.voice || {};
  if (v.portamento) { set('glide', v.portamento.on === false ? 0 : 63 * (v.portamento.time ?? 0), 'glide'); if (v.portamento.on !== false && v.portamento.time) r.approximated.push('glide: heard while the sustain pedal is down'); }
  if (num(v.bendUp)) set('bendRange', 15 * Math.sqrt(Math.min(12, v.bendUp) / 12), 'bend range'); if (v.mode && v.mode !== 'poly') r.dropped.push('mono and unison');
  if (c?.velocity) { const on = c.velocity.on !== false, x = c.velocity.depths || {}; set('volTouch', on && x.level ? 1 : 0, 'velocity'); set('envTouch', on && Object.keys(x).some((k) => k !== 'level' && x[k]) ? 1 : 0); }
  for (const [key, e] of Object.entries(c?.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  if (c?.name) r.dropped.push('the name (programs have places, no names)');
  return { data: d, report: tidy(r) };
}
