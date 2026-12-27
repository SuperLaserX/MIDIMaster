// SV-1 sounds <-> the shared synth model (core/mainlib/common.js). The unit has no message for the instrument itself (which piano, which organ):
// it is named for other units; what comes from them sets the equalizer and the effects. Between SV-1 sounds everything comes back from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy } from './translate-helpers.js';
import * as P from './korg-sv1-params.js';

const by = (k) => P.SOUND_PARAMS.find((p) => p.key === k), read = (d, k) => by(k).get(d), write = (d, k, v) => { const p = by(k); p.set(d, clamp(v, p.min, p.max)); };
const TYPES = { pre: ['compressor', 'overdrive', 'u-vibe', 'vibrato', 'tremolo', 'wah'], mod: ['chorus', 'chorus', 'phaser', 'phaser', 'flanger', 'rotary'], rev: ['room', 'plate', 'hall', 'spring', 'tape echo', 'stereo delay'] };
/** The dry / wet setting and the speed of each effect used here: [effect number, setting]. */
const WET = [4, 7, 7, 4, 6, 10], RATE = { pre: [null, null, 0, null, 0, null], mod: [0, 0, 0, 0, 0, null] };
const PLACE_WAVE = ['Tine E.Piano', 'Reed E.Piano', 'Clav', 'Acoustic Piano', 'Organ', null];
export const waveOf = (d) => PLACE_WAVE[P.placeOf(d) < P.SOUNDS ? Math.floor(P.placeOf(d) / 6) : 9] ?? P.nameOf(d);

export function soundToCommon(d) {
  const e = {}, fx = (s) => P.fxOf(d, s), t = (s) => P.typeOf(d, s), val = (id, k) => read(d, `f${id}_${k}`);
  const rate = (key, s) => { const k = RATE[key][t(s)]; return typeof k === 'number' ? { rate: (val(fx(s), k) - 5) / 205 } : {}; };
  if (read(d, 'preOn')) e.insert = { type: TYPES.pre[t(0)], level: 1, ...rate('pre', 0) };
  if (read(d, 'ampOn')) { const id = fx(1); e.distortion = { type: 'amp', level: val(id, id === 158 ? 4 : id === 98 ? 1 : 0) / 100 }; }
  if (read(d, 'modOn')) { const r = t(3) === 5; e[r ? 'rotary' : 'modulation'] = { type: TYPES.mod[t(3)], level: 1, ...(r ? { rate: val(54, 3) ? 1 : 0.2 } : rate('mod', 3)) }; }
  if (read(d, 'revOn')) { const k = t(4), id = fx(4), level = val(id, WET[k]) / 100; if (k < 4) e.reverb = { type: TYPES.rev[k], level, time: val(id, 0) / 100 }; else e.delay = { type: TYPES.rev[k], level, ...(k === 4 ? { time: val(id, 0) / 2700, feedback: val(id, 1) / 100 } : { feedback: Math.abs(val(id, 13)) / 100 }) }; }
  return { model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d), voice: { mode: 'poly', octave: 0 }, osc: [{ wave: `rom:${waveOf(d)}`, coarse: 0, fine: 0, level: 1 }], amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0.7, sustain: 0.3, release: 0.1 } },
    ...(read(d, 'eqOn') ? { tone: { bass: read(d, 'eqBass') / 36, treble: read(d, 'eqTreble') / 36 } } : {}), effects: e, extra: { family: P.FAMILY, model: 'SV-1', sound: toBase64(Uint8Array.from(d)) } };
}
export function soundFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === P.FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === P.SOUND) { r.mapped.push('every setting (the same model)'); return { data: P.withName(mine, c.name ?? P.nameOf(mine)), report: r }; }
  const d = P.withName(base?.length === P.SOUND ? base : P.initSound(), c?.name || 'Sound'), num = (v) => typeof v === 'number' && Number.isFinite(v); r.mapped.push('Name');
  for (const s of P.SLOTS) write(d, `${s.key}On`, 0);
  const id = (s) => P.fxOf(d, s), use = (key, s, type) => { write(d, `${key}Type`, type); write(d, `${key}On`, 1); return id(s); };
  write(d, 'eqOn', 0);
  if (num(c?.tone?.bass) || num(c?.tone?.treble)) { write(d, 'eqOn', 1); write(d, 'eqBass', 36 * (c.tone.bass || 0)); write(d, 'eqMid', 0); write(d, 'eqTreble', 36 * (c.tone.treble || 0)); r.mapped.push('Bass and treble'); }
  const busy = {}; const slot = (k, what) => { if (busy[k]) { r.dropped.push(`Effect ${what}: its place is taken`); return false; } busy[k] = true; return true; };
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = `${k} ${e.type || ''}`.toLowerCase(), what = e.type || k, level = Math.min(1, e.level ?? 1), speed = (n, i) => { if (num(e.rate)) write(d, `f${n}_${i}`, 5 + 205 * e.rate); };
    if (/rotary|leslie/.test(t)) { if (slot('mod', what)) { const n = use('mod', 3, 5); write(d, `f${n}_3`, num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Rotary speaker'); } }
    else if (/wah|trem|u-vibe|univibe|compress|boost/.test(t)) { if (slot('pre', what)) { const type = /wah/.test(t) ? 5 : /trem/.test(t) ? 4 : /vibe/.test(t) ? 2 : /boost/.test(t) ? 1 : 0, n = use('pre', 0, type); if (type === 4 || type === 2) speed(n, 0); r.approximated.push(`${what} as Pre-FX`); } }
    else if (/dist|drive|fuzz|amp\b/.test(t)) { if (slot('amp', what)) { const n = use('amp', 1, 1); write(d, `f${n}_0`, 100 * level); write(d, 'cabOn', 1); r.approximated.push(`${what} as an amp model`); } }
    else if (/chor|ensemble|flang|phas/.test(t)) { if (slot('mod', what)) { const n = use('mod', 3, /flang/.test(t) ? 4 : /phas/.test(t) ? 2 : 0); speed(n, 0); r.approximated.push(`${what} as Modulation FX`); } }
    else if (/delay|echo/.test(t)) { if (slot('rev', what)) { const n = use('rev', 4, 4); write(d, `f${n}_6`, 100 * level); if (num(e.time)) write(d, `f${n}_0`, 2700 * e.time); if (num(e.feedback)) write(d, `f${n}_1`, 100 * e.feedback); r.approximated.push(`${what} as Tape Echo`); } }
    else if (/reverb|hall|room|plate|spring|church/.test(t)) { if (slot('rev', what)) { const type = /room/.test(t) ? 0 : /plate/.test(t) ? 1 : /spring/.test(t) ? 3 : 2, n = use('rev', 4, type); write(d, `f${n}_${WET[type]}`, 100 * level); if (num(e.time)) write(d, `f${n}_0`, 100 * e.time); r.mapped.push('Reverb'); } }
    else r.dropped.push(`Effect ${what}`);
  }
  if (c?.osc?.length) r.dropped.push('Oscillators and waves (the SV-1 keeps the instrument of the place that plays)');
  if (c?.filter) r.dropped.push('Filter'); if (c?.amp?.env) r.dropped.push('Envelopes'); if (c?.lfo?.length) r.dropped.push('LFOs');
  return { data: d, report: tidy(r) };
}
