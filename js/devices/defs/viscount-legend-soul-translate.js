// Viscount Legend Soul programs and drawbar presets <-> the shared synth model of the Head Library (core/mainlib/common.js).
// The drawbars are not in a program, so a program gives the usual first three of its organ. A drawbar preset is nine tones. `extra` brings both back exactly.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { SIZE, P, PB, PRESET_SIZE, BARSETS, FX_KINDS, clean, nameOf, setName, initProgram, initPreset, groupOf } from './viscount-legend-soul-params.js';

const FAMILY = 'viscount-legend-soul', PRESETS = 'viscount-legend-soul-bars', num = (v) => typeof v === 'number' && Number.isFinite(v), AMP = { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } };
/** The pitch of each drawbar in semitones, and its wave, for the four sets of drawbars. */
const TONES = [[-12, 7, 0, 12, 19, 24, 28, 31, 36].map((s) => [s, 'sine']), [[-12, 'sine'], [0, 'sine'], [0, 'triangle'], [0, 'saw'], [12, 'sine'], [12, 'triangle'], [24, 'triangle'], [31, 'saw'], [0, 'square']], [[-12, 'square'], [-12, 'saw'], [0, 'sine'], [0, 'square'], [0, 'pulse'], [0, 'saw'], [12, 'sine'], [12, 'saw'], [19, 'sine']], [[-12, 'square'], [0, 'square'], [12, 'square'], [24, 'square'], [19, 'square'], [28, 'square'], [31, 'square'], [0, 'sine'], [0, 'triangle']]];
const tone = ([coarse, wave], level) => ({ on: level > 0, wave, coarse, fine: 0, level }), KIND = ['ring', 'overdrive', 'phaser', 'wah', 'tremolo', 'delay'];
const exact = (c, family, size) => { const x = c?.extra; if (x?.family !== family || !x.data) return null; const d = fromBase64(x.data); return d.length === size ? Uint8Array.from(d, (v) => v & 127) : null; };

export function programTranslator(U) {
  function toCommon(d0) {
    const d = clean(d0), effects = {}, vc = d[P.vcType]; if (d[P.vcUpper]) effects.vibrato = { type: vc < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: [0.33, 0.66, 1][vc % 3] };
    if (!d[P.bypass]) { if (d[P.rotary] < 11) effects.rotary = { type: 'rotary', level: 1, rate: 0.2 }; if (d[P.gain]) effects.drive = { type: 'overdrive', level: unit(d[P.gain]) }; }
    if (d[P.fxOn]) effects.effect = { type: KIND[d[P.fxKind]], level: unit(d[P.amount]), rate: unit(d[P.rate]) }; if (d[P.reverbLevel]) effects.reverb = { type: ['hall', 'hall', 'room', 'room', 'hall', 'hall', 'hall', 'hall', 'hall', 'plate', 'plate', 'spring', 'spring', 'hall', 'hall'][d[P.reverb]], level: unit(d[P.reverbLevel]) };
    return { model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly', octave: 0 }, osc: TONES[groupOf(d)].map((t, i) => tone(t, i < 3 ? 1 : 0)), amp: AMP, effects, extra: { family: FAMILY, model: U.name, match: hashBytes(d), data: toBase64(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), own = exact(c, FAMILY, SIZE); if (own) { const d = clean(own); for (const i of [P.setUpper, P.setLower]) if (d[i] < 10 && d[i] > U.presets) { d[i] = 11; r.approximated.push('Preset → Set B'); } r.mapped.push('the whole program'); return { data: d, report: tidy(r) }; }
    const d = clean(base || initProgram()); setName(d, c?.name || 'Init'); const word = `${c?.name || ''} ${(c?.osc || []).map((o) => o?.wave || '').join(' ')}`; const pipe = /pipe|church|cathed/i.test(word); d[P.type] = d[P.kind] = pipe ? 1 : 0; d[P.model] = pipe ? 0 : 2; d[P.pedalKind] = d[P.pedal] = pipe ? 1 : 0;
    r.dropped.push('Tones: the drawbars are not part of a program'); d[P.fxOn] = d[P.vcUpper] = d[P.reverbLevel] = d[P.gain] = 0; d[P.bypass] = 1; if (pipe) r.approximated.push('Organ model');
    for (const [k, e] of Object.entries(c?.effects || {})) {
      if (!e || (e.level ?? 0) <= 0) continue; const w = e.type || k, t = `${k} ${w}`.toLowerCase(), level = clamp(Math.round(127 * Math.min(1, e.level)), 0, 127), kind = effectKind(w), rate = num(e.rate) ? clamp(Math.round(127 * e.rate), 0, 127) : 64;
      if (/rotary|leslie/.test(t)) { d[P.bypass] = 0; d[P.rotary] = 2; r.mapped.push('Rotary speaker'); } else if (/reverb|hall|room|plate|spring|church|cathed/.test(t)) { d[P.reverb] = /room/.test(t) ? 2 : /plate/.test(t) ? 9 : /spring/.test(t) ? 11 : 5; d[P.reverbLevel] = level; r.mapped.push('Reverb'); }
      else if (/vibr/.test(t) || (/chorus/.test(t) && !d[P.vcUpper])) { d[P.vcUpper] = 1; d[P.vcType] = (/chorus/.test(w) ? 3 : 0) + clamp(Math.round(e.level * 3 - 1), 0, 2); (/vibr/.test(k) ? r.mapped : r.approximated).push('Vibrato and chorus'); } else if (k === 'drive' && ['overdrive', 'distortion'].includes(kind)) { d[P.bypass] = 0; d[P.gain] = level; r.mapped.push('Rotary/amp gain'); }
      else { const i = KIND.findIndex((x) => t.includes(x) || (x === 'phaser' && /flang/.test(t)) || (x === 'overdrive' && ['overdrive', 'distortion'].includes(kind)) || (x === 'delay' && /echo/.test(t))); if (i < 0 || d[P.fxOn]) r.dropped.push(`Effect ${w}`); else { d[P.fxOn] = 1; d[P.fxKind] = i; d[P.fx] = 2; d[P.amount] = level; d[P.rate] = rate; r.approximated.push(`Effect ${FX_KINDS[i]}`); } }
    }
    if (c?.filter) r.dropped.push('Filter'); if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes'); if (c?.lfo?.length) r.dropped.push('LFOs'); return { data: clean(d), report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

export function presetTranslator() {
  function toCommon(d) { const g = d[0] >> 1; return { model: COMMON_MODEL, kind: 'patch', name: nameOf(d, 2), voice: { mode: 'poly', octave: 0 }, osc: TONES[g].map((t, i) => tone(t, unit(d[PB + i]))), amp: AMP, effects: {}, extra: { family: PRESETS, model: BARSETS[g], match: hashBytes(d), data: toBase64(d) } }; }
  /** The base says which set of drawbars: 1 Pipe and 2 Farf have tabs. */
  function fromCommon(c, base) {
    const r = emptyReport(), own = exact(c, PRESETS, PRESET_SIZE); if (own && own[0] < 8 && own[1] < 9) { r.mapped.push('the whole preset'); return { data: own, report: tidy(r) }; }
    const d = base ? Uint8Array.from(base) : initPreset(), g = d[0] >> 1, bars = Array(9).fill(0); setName(d, c?.name || 'Init', 2); let far = false, any = false;
    for (const o of (c?.osc || []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0)) {
      const w = String(o.wave || ''), level = clamp(Math.round(127 * Math.min(1, o.level ?? 1)), 1, 127); if (/^(rom|sample):/.test(w)) { if (/organ|drawb|b-?3/i.test(w)) { for (const i of [0, 1, 2]) bars[i] = Math.max(bars[i], level); far = any = true; } else r.dropped.push(w.replace(/^\w+:/, '')); continue; } if (w === 'noise') { r.dropped.push('Noise'); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, [off, n] = TONES[g].map(([p, x], i) => [Math.abs(p - semi) + (x === w ? 0 : 0.5), i]).sort((a, b) => a[0] - b[0])[0]; if (off) far = true; bars[n] = Math.max(bars[n], level); any = true;
    }
    if (any) { bars.forEach((v, i) => { d[PB + i] = g === 1 || g === 2 ? (v > 31 ? 127 : 0) : v; }); (far ? r.approximated : r.mapped).push('Oscillators → drawbars'); } else r.dropped.push('No tone that drawbars can make: the start values stay');
    for (const k of Object.keys(c?.effects || {})) r.dropped.push(`Effect ${k}`); if (c?.filter) r.dropped.push('Filter'); return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
