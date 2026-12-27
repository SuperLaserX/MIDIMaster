// CX-3 / BX-3 programs <-> the shared synth model (core/mainlib/common.js): sine partials at the pitches of the drawbars, percussion, effects.
// Between these two models a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import * as P from './korg-cx3-params.js';

const { AT, FAMILY, EX_PITCH, upTo } = P, SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], num = (v) => typeof v === 'number' && Number.isFinite(v);
const sine = (coarse, bar) => ({ on: bar > 0, wave: 'sine', coarse, fine: 0, level: bar / 8 });

export function programToCommon(d) {
  const ex = P.isEx(d), bars = SEMIS.map((s, i) => sine(s, d[AT.upper + i])), more = ex ? EX_PITCH[d[AT.exType] & 3].map((v, i) => sine(36 + v - 5, d[AT.exBars + i])).filter((o) => o.on) : [];
  const vc = d[AT.vc], speed = d[AT.speed] || (d[AT.stopOld] ? 4 : d[AT.fastOld] ? 1 : 2);
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d), voice: { mode: 'poly', octave: 0 }, osc: [...bars, ...more],
    amp: { level: d[0x0d] / 127, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, tone: { bass: (d[AT.bass] - 10) / 10, treble: (d[AT.treble] - 10) / 10 },
    effects: {
      ...(d[AT.vcUpper] ? { modulation: { type: vc & 1 ? 'chorus' : 'vibrato', rate: 0.5, level: ((vc >> 1) + 1) / 3 } } : {}), ...(d[AT.gain] ? { distortion: { type: 'overdrive', level: d[AT.gain] / 99 } } : {}),
      ...(d[AT.rotary] ? { rotary: { type: 'rotary', level: 1, rate: speed === 1 || speed === 3 ? 1 : speed === 4 ? 0 : 0.2 } } : {}), ...(d[AT.revMix] ? { reverb: { type: P.REVERBS[d[AT.revType] & 3], level: d[AT.revMix] / 99, time: P.reverbTimes(d[AT.revType])[d[AT.revTime] & 15] / 8.2 } } : {}),
    },
    extra: { family: FAMILY, model: 'CX-3', program: toBase64(Uint8Array.from(d)), match: hashBytes(P.withName(d, '')) },
  };
}
export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (the same instrument)'); return { data: P.withName(mine, c.name ?? P.nameOf(mine)), report: r }; }
  let d = base?.length === P.PROGRAM ? Uint8Array.from(base) : P.initProgram();
  if (P.isEx(d)) d = P.initProgram(); // a normal program: its place is in the banks A to H
  d = P.withName(d, c?.name || 'Organ'); r.mapped.push('Name');
  const all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), sampled = (o) => /^(rom|sample):/.test(o.wave || ''), organ = all.some((o) => sampled(o) && /organ|drawb|b-?3/i.test(o.wave)), bars = Array(9).fill(0); let far = false, used = 0;
  for (const o of all) {
    if (sampled(o) || o.wave === 'noise') { if (!organ || o.wave === 'noise') r.dropped.push(o.wave === 'noise' ? 'Noise' : `${o.wave.replace(/^\w+:/, '')} (an organ has no such sound)`); continue; }
    const semi = num(o.coarse) ? o.coarse : 0, i = upTo(9).sort((a, b) => Math.abs(SEMIS[a] - semi) - Math.abs(SEMIS[b] - semi))[0];
    if (SEMIS[i] !== semi || o.wave !== 'sine') far = true; bars[i] = Math.max(bars[i], clamp(8 * Math.min(1, o.level ?? 1), 0, 8)); used++;
  }
  if (organ || !used) { bars.fill(8, 0, 3); far = true; }
  d.set(bars, AT.upper); (far ? r.approximated : r.mapped).push(far ? 'Oscillators as drawbars (sine tones at fixed pitches)' : 'Drawbars');
  if (num(c?.tone?.bass) || num(c?.tone?.treble)) { d[AT.bass] = clamp(10 + 10 * (c.tone.bass || 0), 0, 20); d[AT.treble] = clamp(10 + 10 * (c.tone.treble || 0), 0, 20); r.mapped.push('Bass and treble'); }
  if (num(c?.amp?.level)) d[0x0d] = clamp(127 * c.amp.level, 0, 127);
  d[AT.vcUpper] = d[AT.vcLower] = d[AT.gain] = d[AT.revMix] = d[AT.rotary] = 0;
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = `${k} ${e.type || ''}`.toLowerCase(), level = Math.min(1, e.level);
    if (/rotary|leslie/.test(t)) { d[AT.rotary] = 1; const fast = num(e.rate) && e.rate > 0.5; d[AT.speed] = fast ? 1 : 2; d[AT.fastOld] = fast ? 1 : 0; d[AT.stopOld] = 0; r.mapped.push('Rotary speaker'); }
    else if (/dist|drive|fuzz|amp/.test(t)) { d[AT.gain] = clamp(99 * level, 0, 99); r.approximated.push(`${e.type || k} as Amp Gain`); }
    else if (/chor|ensemble|vibr/.test(t)) { d[AT.vcUpper] = 1; d[AT.vc] = 2 * clamp(3 * level - 1, 0, 2) + (/vibr/.test(t) ? 0 : 1); r.approximated.push(`${e.type || k} as vibrato and chorus`); }
    else if (/reverb|hall|room|plate|church/.test(t)) { d[AT.revMix] = clamp(99 * level, 0, 99); d[AT.revType] = /room/.test(t) ? 0 : /plate/.test(t) ? 2 : /dark/.test(t) ? 3 : 1; if (num(e.time)) { const t = P.reverbTimes(d[AT.revType]); d[AT.revTime] = upTo(16).sort((a, b) => Math.abs(t[a] - 8.2 * e.time) - Math.abs(t[b] - 8.2 * e.time))[0]; } r.mapped.push('Reverb'); }
    else r.dropped.push(`Effect ${e.type || k}`);
  }
  if (c?.filter) r.dropped.push('Filter (an organ has none)');
  if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes (an organ has none)');
  if (c?.lfo?.length) r.dropped.push('LFOs'); if (c?.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison');
  return { data: d, report: tidy(r) };
}
