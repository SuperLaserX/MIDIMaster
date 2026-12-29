// Programs of the Voyetra Eight to and from the common sound format: two VCOs whose waves can sound together, noise, a 24 dB low-pass filter, two
// envelopes, two LFOs and four modulation banks. No names and no effects.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './octave-voyetra8-data.js';

export const FAMILY = 'voyetra-8';
const num = Number.isFinite, LFOS = ['sine', 'triangle', 'saw', 'sample-hold'], LFO1 = 2, LFO2 = 1, ADSR1 = 6, BANKS = ['a', 'b', 'c', 'd'];

export function programToCommon(d) {
  const { get } = paramIO(P.PARAMS), u = (k) => get(d, k) / 127, osc = [];
  for (const n of [1, 2]) {
    const level = u(`vol${n}`), coarse = get(d, `freq${n}`) - P.NULL_PITCH, fine = n === 1 ? Math.round((get(d, 'detune') - 64) / 0.128) / 10 : 0; if (!level) continue;
    const add = (wave, more = {}, down = 0) => osc.push({ wave, coarse: coarse - down, fine, level, ...(n === 1 && get(d, 'sync') ? { sync: true } : {}), ...more });
    if (get(d, `saw${n}`)) add('saw'); if (get(d, `tri${n}`)) add('triangle'); if (get(d, `pulse${n}`)) add('pulse', { pulseWidth: u(`pw${n}`), pwmDepth: get(d, `pwm${n}`) / 15 }); if (get(d, `sub${n}`)) add('square', {}, 12);
  }
  if (get(d, 'noise')) osc.push({ wave: 'noise', level: u('noise') });
  // a bank without a controller works all the time; the others wait for the joystick, pressure or velocity
  const pitch = {}, filter = {};
  for (const k of BANKS) {
    if (get(d, `${k}Touch`) || get(d, `${k}PlusX`) || get(d, `${k}MinusX`) || get(d, `${k}Pressure`) || !get(d, `${k}Depth`)) continue;
    const depth = (get(d, `${k}Invert`) ? -1 : 1) * (get(d, `${k}Depth`) / 255), what = { [LFO1]: 'lfo1', [LFO2]: 'lfo2', [ADSR1]: 'envDepth' }[get(d, `${k}Source`)]; if (!what) continue;
    if (get(d, `${k}Vco1`) || get(d, `${k}Vco2`)) pitch[what] = depth;
    if (get(d, `${k}Cutoff`) && what !== 'envDepth') filter[what] = depth;
  }
  if (pitch.envDepth) pitch.env = { attack: u('attack1'), decay: u('decay1') };
  const glide = get(d, 'glide'), lfo = (n) => ({ wave: LFOS[get(d, `wave${n}`)], rate: u(`rate${n}`), ...(n === 1 ? { fade: get(d, 'delay') / 15 } : {}) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', portamento: { on: glide > 0, time: glide / 127 } }, osc, pitch,
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('q'), keyTrack: get(d, 'fTrack') ? (get(d, 'fHalf') ? 0.5 : 1) : 0, envDepth: u('envDepth'), ...filter, env: adsr(u('attack1'), u('decay1'), u('sustain1'), u('release1')) },
    amp: { level: u('volume'), env: adsr(u('attack2'), u('decay2'), u('sustain2'), u('release2')) }, lfo: [lfo(1), lfo(2)],
    velocity: { on: !!get(d, 'vca'), depths: get(d, 'vca') ? { level: 1 } : {} }, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base ?? P.initProgram()), { set } = paramIO(P.PARAMS, r), u = (k, v, what) => { if (num(v)) set(d, k, clamp(127 * v, 0, 127), what); };
  const oscs = (c?.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  // waves of one pitch go together into one VCO; a square an octave lower is its sub octave
  const groups = [], loud = oscs.filter((o) => o.wave !== 'noise').sort((a, b) => (b.level ?? 1) - (a.level ?? 1)), kindOf = (w) => (/pulse|square/.test(w) ? 'pulse' : /triangle|sine/.test(w) ? 'tri' : 'saw');
  let lost = 0;
  for (const o of loud) {
    const at = pitchOf(o), kind = kindOf(o.wave), near = (g, x) => Math.abs(g.at - x) < 0.005, same = groups.find((g) => near(g, at) && !g.waves[kind]), sub = o.wave === 'square' && groups.find((g) => near(g, at + 12) && !g.waves.sub);
    if (sub) sub.waves.sub = o; else if (same) same.waves[kind] = o; else if (groups.length < 2) groups.push({ at, level: o.level ?? 1, waves: { [kind]: o } }); else { lost++; continue; }
    if (!/^(saw|square|pulse|triangle)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${{ pulse: 'pulse', tri: 'triangle', saw: 'sawtooth' }[kind]}`);
  }
  if (lost) r.dropped.push(`${lost} more oscillator${lost > 1 ? 's' : ''}`);
  // only VCO 1 has fine tuning and sync: the one that needs it goes there
  const off = (g) => Math.abs(g.at - Math.round(g.at)) > 0.005, synced = (g) => Object.values(g.waves).some((o) => o.sync); if (groups[1] && (synced(groups[1]) || (off(groups[1]) && !off(groups[0]) && !synced(groups[0])))) groups.reverse();
  for (const n of [1, 2]) {
    const g = groups[n - 1]; for (const k of ['saw', 'tri', 'pulse', 'sub']) set(d, `${k}${n}`, g?.waves[k] ? 1 : 0); set(d, `vol${n}`, g ? clamp(127 * g.level, 0, 127) : 0, g ? 'oscillators' : undefined); set(d, `pwm${n}`, 0); if (!g) continue;
    const semi = Math.round(g.at), cent = 100 * (g.at - semi), f = clamp(semi + P.NULL_PITCH, 0, 127); set(d, `freq${n}`, f, 'oscillator pitch'); if (f !== semi + P.NULL_PITCH) r.approximated.push('oscillator pitch: the nearest the unit has');
    if (n === 1) set(d, 'detune', clamp(64 + 1.28 * cent, 0, 127), Math.abs(cent) > 0.5 ? 'detune' : undefined); else if (Math.abs(cent) > 0.5) r.approximated.push('fine tuning: VCO 1 only');
    const p = g.waves.pulse; if (p) { u(`pw${n}`, p.wave === 'square' ? 0.5 : p.pulseWidth ?? 0.25, 'pulse width'); if (p.pwmDepth) { set(d, `pwm${n}`, clamp(15 * p.pwmDepth, 0, 15), 'pulse width modulation'); set(d, `pwmSource${n}`, 0); } }
  }
  set(d, 'sync', groups[0] && synced(groups[0]) ? 1 : 0); set(d, 'bypass', 0); set(d, 'fm', 0); u('noise', noise ? noise.level ?? 1 : 0, noise ? 'noise' : undefined);
  const f = c?.filter, eg = (n, e, what) => { if (!e) return; u(`attack${n}`, e.attack, what); u(`decay${n}`, e.decay); u(`sustain${n}`, e.sustain); u(`release${n}`, e.release); set(d, `mode${n}`, 3); };
  if (f) {
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); else if (f.slope && f.slope !== 24) r.approximated.push('filter slope: 24 dB');
    u('cutoff', f.cutoff, 'filter cutoff'); u('q', f.resonance, 'resonance'); if (num(f.keyTrack)) { set(d, 'fTrack', f.keyTrack >= 0.25 ? 1 : 0, 'filter key follow'); set(d, 'fHalf', f.keyTrack >= 0.25 && f.keyTrack < 0.75 ? 1 : 0); }
    if (num(f.envDepth)) { u('envDepth', Math.max(0, f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.dropped.push('the downward filter envelope'); } eg(1, f.env, 'filter envelope');
  }
  eg(2, c?.amp?.env, 'amplifier envelope'); u('volume', c?.amp?.level, 'volume');
  for (const n of [1, 2]) { const l = c?.lfo?.[n - 1]; if (!l) continue; u(`rate${n}`, l.rate, 'LFO speed'); if (l.wave) { const w = LFOS.indexOf(l.wave); set(d, `wave${n}`, w < 0 ? 1 : w, w < 0 ? undefined : 'LFO waveform'); if (w < 0) r.approximated.push(`LFO waveform ${l.wave} as triangle`); } if (n === 1 && num(l.fade)) set(d, 'delay', clamp(15 * l.fade, 0, 15)); }
  // the banks: what works all the time first, the joystick vibrato of the start sound stays when there is room
  const jobs = [['lfo1', LFO1], ['lfo2', LFO2], ['envDepth', ADSR1]].flatMap(([k, source]) => { const p = c?.pitch?.[k] || 0, x = k === 'envDepth' ? 0 : f?.[k] || 0; return p && p === x ? [{ source, v: p, pitch: 1, cutoff: 1 }] : [p && { source, v: p, pitch: 1 }, x && { source, v: x, cutoff: 1 }].filter(Boolean); });
  if (jobs.length > 4) r.dropped.push(`${jobs.length - 4} modulations`);
  jobs.slice(0, 4).forEach((j, i) => { const k = BANKS[(i + 1) % 4], on = { Source: j.source, Invert: j.v < 0 ? 1 : 0, Depth: clamp(255 * Math.abs(j.v), 0, 255), Touch: 0, PlusX: 0, MinusX: 0, Pressure: 0, Vco1: j.pitch ? 1 : 0, Vco2: j.pitch ? 1 : 0, Cutoff: j.cutoff ? 1 : 0, Q: 0 }; for (const [x, v] of Object.entries(on)) set(d, k + x, v); r.mapped.push('modulation'); });
  if (c?.pitch?.envDepth && c.pitch.env) r.approximated.push('pitch envelope: ADSR 1, which also moves the filter');
  const v = c?.voice || {}; if (v.portamento) { set(d, 'glide', v.portamento.on === false ? 0 : clamp(127 * (v.portamento.time ?? 0), 0, 127), 'portamento'); set(d, 'glideType', 1); }
  if (v.mode && v.mode !== 'poly') r.dropped.push('mono and unison (a step sets them)'); if (c?.velocity) set(d, 'vca', c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean) ? 1 : 0, 'velocity');
  if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation'); if (c?.amp?.lfo1 || c?.amp?.lfo2) r.dropped.push('tremolo');
  for (const [key, e] of Object.entries(c?.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  if (c?.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidy(r) };
}
