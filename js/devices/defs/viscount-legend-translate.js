// Viscount Legend panels <-> the shared synth model of the Head Library (core/mainlib/common.js). The organ is nine sine partials for the upper manual.
// Between two organs of this family a panel comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { BARS, PANEL_SIZE, AT, SET_B, initPanel, offsetOf } from './viscount-legend-params.js';

const FAMILY = 'viscount-legend', SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], num = (v) => typeof v === 'number' && Number.isFinite(v), at = offsetOf;
/** What a value outside the ranges would do is not known, so none goes in. */
const safe = (d) => { for (let i = 0; i < d.length; i++) d[i] &= 127; if (d[at(0, 22)] > 5) d[at(0, 22)] = 2; for (const i of [AT.upper, AT.lower]) if (d[i] > 11) d[i] = SET_B; return d; };

export function translator(U) {
  function toCommon(d) {
    const effects = {}, v = d[at(0, 93)]; if (d[at(0, 95)] > 63) effects.vibrato = { type: v < 66 ? 'vibrato' : 'chorus', rate: 0.5, level: [0.33, 0.66, 1][Math.floor(v / 22) % 3] };
    if (d[at(0, 4)] < 64) effects.rotary = { type: 'rotary', level: 1, rate: d[at(0, 68)] > 95 ? 1 : 0.2 };
    if (d[at(0, 9)]) effects.drive = { type: 'overdrive', level: unit(d[at(0, 9)]) }; if (d[at(0, 91)]) effects.reverb = { type: d[at(0, 10)] > 63 ? 'spring' : 'hall', level: unit(d[at(0, 91)]) };
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', octave: 0 }, osc: SEMIS.map((s, i) => ({ on: d[BARS.u[i]] > 0, wave: 'sine', coarse: s, fine: 0, level: unit(d[BARS.u[i]]) })),
      amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, effects, extra: { family: FAMILY, model: U.name, match: hashBytes(d), panel: toBase64(d) },
    };
  }
  function fromCommon(c) {
    const r = emptyReport(); if (c?.extra?.family === FAMILY && c.extra.panel) {
      const d = fromBase64(c.extra.panel); if (d.length === PANEL_SIZE) { const o = safe(Uint8Array.from(d)); for (const i of [AT.upper, AT.lower]) if (o[i] < 10 && o[i] > U.presets) { o[i] = SET_B; r.approximated.push('Preset → drawbars'); } r.mapped.push('the whole panel'); return { data: o, report: tidy(r) }; }
    }
    const d = initPanel(), bars = Array(9).fill(0); let far = false, organ = false;
    for (const o of (c?.osc || []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0)) {
      const word = String(o.wave || ''), level = clamp(127 * Math.min(1, o.level ?? 1), 1, 127); if (/^(rom|sample):/.test(word)) { if (/organ|drawb|b-?3/i.test(word)) { for (const i of [0, 1, 2]) bars[i] = Math.max(bars[i], level); far = organ = true; } else r.dropped.push(word.replace(/^\w+:/, '')); continue; }
      if (word === 'noise') { r.dropped.push('Noise'); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, [off, n] = SEMIS.map((p, k) => [Math.abs(p - semi), k]).sort((a, b) => a[0] - b[0])[0]; if (off || word !== 'sine') far = true; bars[n] = Math.max(bars[n], level); organ = true;
    }
    if (organ) { bars.forEach((v, i) => { d[BARS.u[i]] = v; }); (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars'); } else r.dropped.push('No tone that drawbars can make: the start values stay');
    d[at(0, 91)] = 0; d[at(0, 4)] = 127;
    for (const [k, e] of Object.entries(c?.effects || {})) {
      if (!e || (e.level ?? 0) <= 0) continue; const word = e.type || k, t = `${k} ${word}`.toLowerCase(), level = clamp(127 * Math.min(1, e.level), 0, 127);
      if (/rotary|leslie/.test(t)) { d[at(0, 4)] = 0; d[at(0, 68)] = num(e.rate) && e.rate > 0.5 ? 127 : 64; r.mapped.push('Rotary speaker'); } else if (/reverb|hall|room|plate|spring|church|cathed/.test(t)) { d[at(0, 10)] = /spring/.test(t) ? 127 : 0; d[at(0, 91)] = level; (/hall|spring/.test(t) ? r.mapped : r.approximated).push('Reverb'); }
      else if (/vibr|chorus/.test(t)) { d[at(0, 95)] = 127; d[at(0, 93)] = 22 * ((/chorus/.test(word) ? 3 : 0) + clamp(e.level * 3 - 1, 0, 2)); (/vibr/.test(k) ? r.mapped : r.approximated).push('Vibrato and chorus'); } else if (['overdrive', 'distortion'].includes(effectKind(word))) { d[at(0, 9)] = level; r.mapped.push('Overdrive'); } else r.dropped.push(`Effect ${word}`);
    }
    if (c?.filter) r.dropped.push('Filter'); if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes'); if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
