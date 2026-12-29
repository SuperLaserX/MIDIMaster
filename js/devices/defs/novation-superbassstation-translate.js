// Programs of the Super Bass Station to and from the common sound format: two oscillators (pulse or sawtooth) with a sub oscillator, noise and ring
// modulator, a low-pass filter of 12 or 24 dB, two envelopes, two LFOs, chorus and distortion, one voice. No names.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './novation-superbassstation-data.js';

export const FAMILY = 'novation-super-bass-station';
const num = Number.isFinite, LFOS = ['sample-hold', 'triangle', 'saw', 'square'], MODES = ['mono', 'legato', 'legato', 'mono', 'mono', 'mono', 'mono', 'mono'], lim = (x) => Math.max(-1, Math.min(1, x));
const amount = (v) => P.bend(v) / 255, knob = (x) => P.unbend(lim(x) * 255);
// the louder oscillator is 1
const levels = (v) => { const [a, b] = P.mixLevels(v), top = Math.max(a, b) || 1; return v < 85 ? [a, 0] : [a / top, b / top]; };

export function programToCommon(d) {
  const { get } = paramIO(P.PARAMS), u = (k) => get(d, k) / 255, [l1, l2] = levels(get(d, 'mix')), hard = P.twelve(d);
  const osc = [1, 2].map((n) => {
    const wave = get(d, `wave${n}`) ? 'saw' : 'pulse', by = get(d, `widthBy${n}`), off = Math.abs(get(d, `width${n}`) - 128) / 128, cents = n === 1 ? 0 : 100 * get(d, 'semitone') + P.detuneCents(get(d, 'detune')), coarse = Math.round(cents / 100);
    const shape = wave === 'saw' ? {} : by === 1 ? { pulseWidth: (1 - off) / 2 } : { pulseWidth: 0.5, pwmDepth: off };
    return { on: (n === 1 ? l1 : l2) > 0, wave, coarse: coarse + (n === 2 ? 12 * (get(d, 'range2') - 1) : 0), fine: cents - 100 * coarse, level: n === 1 ? l1 : l2, ...(n === 2 && get(d, 'sync') ? { sync: true } : {}), ...shape };
  });
  if (get(d, 'noise')) osc.push({ on: true, wave: 'noise', level: u('noise') });
  const eg = (n) => adsr(u(`attack${n}`), u(`decay${n}`), u(`sustain${n}`), u(`release${n}`)), glide = get(d, 'portamento'), v1 = u('velocity1'), v2 = u('velocity2');
  // the pitch settings of each oscillator are its own: the common sound has one, of the louder oscillator
  const main = l1 >= l2 ? 1 : 2, bendBy = get(d, `bend${main}`), pitch = { lfo1: amount(get(d, `lfo${main}`)), envDepth: amount(get(d, `env${main}`)) }; if (pitch.envDepth) pitch.env = { attack: u('attack2'), decay: u('decay2') };
  const chorus = get(d, 'chorusType'), drive = get(d, 'drive'), effects = { ...(chorus ? { modulation: { type: 'Chorus', level: get(d, 'chorusDepth') / 99 } } : {}), ...(drive ? { distortion: { type: 'Distortion', level: drive / 99 } } : {}) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: MODES[get(d, 'trigger')], portamento: { on: glide > 0, time: glide / 255 }, bendUp: bendBy, bendDown: bendBy }, osc, mix: { sub: u('sub'), ring: get(d, 'ring') > 0 }, pitch,
    filter: { type: 'lpf', slope: hard ? 12 : 24, cutoff: hard ? Math.min(67, Math.max(0, d[24] - 64)) / 67 : u('cutoff'), resonance: u('resonance'), keyTrack: u('track'), envDepth: hard ? u('filterEnv') : amount(get(d, 'filterEnv')), lfo2: amount(get(d, 'filterLfo')), env: eg(2) },
    amp: { env: eg(1), pan: get(d, 'panBy') ? 'auto' : 'manual' }, lfo: [1, 2].map((n) => ({ wave: LFOS[get(d, `wave${n}l`)], rate: u(`speed${n}`), fade: u(`delay${n}`) })), ...(Object.keys(effects).length ? { effects } : {}),
    velocity: { on: v1 > 0 || v2 > 0, depths: { ...(v1 ? { level: v1 } : {}), ...(v2 ? { modEnvelope: v2 } : {}) } }, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base ?? P.initProgram()), { set } = paramIO(P.PARAMS, r), u = (k, v, what) => { if (num(v)) set(d, k, clamp(255 * v, 0, 255), what); };
  const all = (c?.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), pitchOf = (o) => 100 * (({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0)) + (Number(o.fine) || 0);
  const noise = all.find((o) => o.wave === 'noise'), noiseLevel = noise ? noise.level ?? 1 : Number(c?.mix?.noise) || 0; set(d, 'noise', clamp(255 * noiseLevel, 0, 255), noiseLevel ? 'noise' : undefined);
  const loud = all.filter((o) => o.wave !== 'noise').sort((a, b) => (b.level ?? 1) - (a.level ?? 1)), two = loud.slice(0, 2);
  // only oscillator 2 has a pitch of its own and is the one that sync moves: the higher or synced one goes there
  if (two.length === 2 && ((two[0].sync && !two[1].sync) || (!two[1].sync && pitchOf(two[0]) > pitchOf(two[1])))) two.reverse();
  // a third pulse one octave below oscillator 1 can be the sub oscillator
  const third = loud[2], isSub = third && /pulse|square/.test(third.wave) && Math.abs(pitchOf(third) - pitchOf(two[0]) + 1200) < 60, subLevel = isSub ? third.level ?? 1 : Number(c?.mix?.sub) || 0, more = loud.length - 2 - (isSub ? 1 : 0);
  set(d, 'sub', clamp(255 * subLevel, 0, 255), subLevel ? 'sub oscillator' : undefined); if (more > 0) r.dropped.push(`${more} more oscillator${more > 1 ? 's' : ''}`);
  if (two.length) {
    const [a, b] = two; if (Math.abs(pitchOf(a)) > 1) r.approximated.push("oscillator 1 at 8': play it from another octave");
    if (b) {
      const cents = pitchOf(b) - pitchOf(a); let best = null;
      for (let range = 0; range < 4; range++) for (let semi = 0; semi <= 12; semi++) { const left = cents - 1200 * (range - 1) - 100 * semi, off = Math.max(0, Math.abs(left) - 50), cost = off * 100 + Math.abs(left); if (!best || cost < best.cost) best = { range, semi, left, off, cost }; }
      let near = 128; for (let i = 0; i < 256; i++) if (Math.abs(P.detuneCents(i) - best.left) < Math.abs(P.detuneCents(near) - best.left)) near = i;
      set(d, 'range2', best.range, 'oscillator pitch'); set(d, 'semitone', best.semi); set(d, 'detune', near, Math.abs(best.left) > 1 ? 'detune' : undefined); if (best.off > 1) r.approximated.push('oscillator 2 pitch: the nearest the unit has'); set(d, 'sync', b.sync ? 1 : 0, b.sync ? 'oscillator sync' : undefined);
    }
    const [la, lb] = [a.level ?? 1, b?.level ?? 0]; set(d, 'mix', clamp(85 + (340 / Math.PI) * Math.atan2(lb, la), 85, 255), 'oscillator levels');
    two.forEach((o, i) => {
      const n = i + 1, pulse = /pulse|square/.test(o.wave); set(d, `wave${n}`, pulse ? 0 : 1, 'oscillator waves'); if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as sawtooth`);
      if (!pulse) return; const wide = o.wave === 'square' ? 0.5 : o.pulseWidth ?? 0.25; set(d, `widthBy${n}`, o.pwmDepth ? 0 : 1); set(d, `width${n}`, o.pwmDepth ? clamp(128 + 127 * o.pwmDepth, 128, 255) : clamp(128 + 256 * Math.abs(0.5 - wide), 128, 255), o.pwmDepth ? 'pulse width modulation' : 'pulse width'); if (o.pwmDepth) r.approximated.push('pulse width modulation: from LFO 2');
    });
  }
  const f = c?.filter, eg = (n, e, what) => { if (!e) return; u(`attack${n}`, e.attack, what); u(`decay${n}`, e.decay); u(`sustain${n}`, e.sustain); u(`release${n}`, e.release); };
  if (f) {
    const hard = num(f.slope) && f.slope < 18; set(d, 'slope', hard ? 0 : 1, 'filter slope'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    if (num(f.cutoff)) set(d, 'cutoff', hard ? clamp(64 + 67 * f.cutoff, 64, 131) : clamp(255 * f.cutoff, 0, 255), 'filter cutoff'); u('resonance', f.resonance, 'resonance');
    if (num(f.envDepth)) { set(d, 'filterEnv', hard ? clamp(255 * f.envDepth, 0, 255) : knob(f.envDepth), 'filter envelope depth'); if (hard && f.envDepth < 0) r.dropped.push('the downward filter envelope (not with 12 dB)'); }
    if (num(f.keyTrack)) set(d, 'track', clamp(255 * f.keyTrack, 0, 255), 'filter key follow'); const by = f.lfo2 || f.lfo1; if (num(by)) set(d, 'filterLfo', knob(by), by ? 'LFO to filter' : undefined); if (f.lfo1 && !f.lfo2) r.approximated.push('LFO 1 to filter: here from LFO 2'); eg(2, f.env, 'filter envelope');
  }
  eg(1, c?.amp?.env, 'amplifier envelope');
  const p = c?.pitch || {}; for (const n of [1, 2]) { if (num(p.lfo1)) set(d, `lfo${n}`, knob(p.lfo1), p.lfo1 ? 'LFO to pitch' : undefined); if (num(p.envDepth)) set(d, `env${n}`, knob(p.envDepth), p.envDepth ? 'envelope to pitch' : undefined); }
  if (p.envDepth && p.env && f?.env) r.approximated.push('pitch envelope: envelope 2, which also moves the filter'); if (p.lfo2) r.dropped.push('LFO 2 to pitch');
  const lfos = c?.lfo?.slice(0, 2) || []; if (lfos.length === 1 && f?.lfo1 && !f.lfo2) lfos.push(lfos[0]); // its one LFO also moves the filter: LFO 2 runs the same
  lfos.forEach((l, i) => { const n = i + 1; if (!l) return; u(`speed${n}`, l.rate, 'LFO speed'); u(`delay${n}`, l.fade); set(d, `clock${n}`, 0); if (l.wave) { const w = LFOS.indexOf(l.wave); set(d, `wave${n}l`, w < 0 ? 1 : w, w < 0 ? undefined : 'LFO waveform'); if (w < 0) r.approximated.push(`LFO waveform ${l.wave} as triangle`); } });
  const v = c?.voice || {}; if (v.portamento) set(d, 'portamento', v.portamento.on === false || !v.portamento.time ? 0 : clamp(255 * v.portamento.time, 1, 255), 'portamento'); if (v.mode) set(d, 'trigger', v.mode === 'legato' ? 1 : 0, 'triggering'); if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('one voice');
  if (num(v.bendUp)) { for (const n of [1, 2]) set(d, `bend${n}`, clamp(Math.abs(v.bendUp), 0, 12), 'pitch bend range'); if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('pitch bend range: the same up and down'); }
  if (c?.velocity) { const on = c.velocity.on !== false, x = c.velocity.depths || {}; set(d, 'velocity1', on ? clamp(255 * Math.max(0, x.level || 0), 0, 255) : 0, 'velocity'); set(d, 'velocity2', on ? clamp(255 * Math.max(0, x.modEnvelope || x.cutoff || 0), 0, 255) : 0); }
  const ring = c?.mix?.ring; if (ring !== undefined) set(d, 'ring', ring ? clamp(255 * (ring === true ? 0.6 : Math.max(0, ring)), 0, 255) : 0, ring ? 'ring modulator' : undefined); if (c?.mix?.crossMod) r.dropped.push('cross modulation'); if (c?.amp?.lfo1 || c?.amp?.lfo2) r.dropped.push('tremolo');
  set(d, 'chorusType', 0); set(d, 'drive', 0);
  for (const [key, e] of Object.entries(c?.effects || {})) {
    if (!(e?.level > 0)) continue; const type = `${key} ${e.type ?? ''}`.toLowerCase();
    if (/chorus|modulation|flang|phas/.test(type)) { set(d, 'chorusType', 1); set(d, 'chorusDepth', clamp(99 * e.level, 0, 99), 'chorus'); if (!/chorus/.test(type)) r.approximated.push(`${e.type || key} as chorus`); } else if (/dist|drive|fuzz/.test(type)) set(d, 'drive', clamp(99 * e.level, 1, 99), 'distortion'); else r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  }
  if (c?.name) r.dropped.push('the name (programs have numbers only)');
  return { data: P.usable(d), report: tidy(r) };
}
