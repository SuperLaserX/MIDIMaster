// EaganMatrix presets <-> the shared synth model of the Head Library (core/mainlib/common.js). A preset is a free matrix, so only its
// waves, first filter, output effect and name can be described; `extra` brings a preset back exactly.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { AT, SIZE, FORMULAS, ROWS, range, cellAt, formAt, emptyPreset, putText, textOf, plainName } from './haken-continuum-model.js';
import { textParts, bankOf } from './haken-continuum-params.js';
import { KINDS } from './haken-continuum-data.js';

const FAMILY = 'haken-continuum', ONE = 50, FRACTION = 49, Z = 48, X = 46, DIRECT = 13, FILTER = { lpf: 5, hpf: 6, bpf: 7, notch: 8 }, BY_TYPE = { 5: 'lpf', 12: 'lpf', 19: 'lpf', 6: 'hpf', 13: 'hpf', 7: 'bpf', 8: 'notch' }, OSC = { 0: 'saw', 1: 'saw', 18: 'triangle', 2: 'saw', 3: 'sine', 4: 'noise' }, WAVES = ['saw', 'square', 'triangle', 'saw'];
const REVERBS = new Set([0, 6]), set = (d, r, c, v, hundredths = 0) => { const at = cellAt(r, c); d[at] = v; d[at + 1] = v === FRACTION ? hundredths : 0; d[at + 2] = 0; }, level = (d, r, c, v) => (v >= 0.995 ? set(d, r, c, ONE) : set(d, r, c, FRACTION, clamp(v * 100, 1, 99))), form = (d, f, o) => { for (const [k, v] of Object.entries(o)) d[formAt(f, Number(k))] = v; };
/** A constant number: three decimal places at most, by the height and the power of ten of W. */
const constant = (d, f, v) => { let e = 0; while (e < 6 && v > 1.27 * 10 ** (e - 3)) e++; form(d, f, { 40: 0, 41: e, 42: clamp(v / 10 ** (e - 3) * 100, 1, 127), 13: 0 }); }, constantOf = (d, f) => (!f || f > FORMULAS || d[formAt(f, 40)] || d[formAt(f, 39)] || [45, 46, 51, 52, 58, 59].some((id) => d[formAt(f, id)]) ? null : d[formAt(f, 42)] / 100 * 10 ** (d[formAt(f, 41)] - 3));
/** The pitch of the key in kHz, moved by octaves (steps ×0.25, ×0.5, ×2, ×4). */
const pitch = (d, f, octave) => form(d, f, { 85: 1, 15: 1, 45: 0, 46: 100, ...(octave ? { 7: 0, 56: 0, 57: { '-2': 1, '-1': 2, 1: 5, 2: 7 }[octave] } : {}) });
/**
 * A preset that sounds: up to two waves of the wave banks, one filter, the pressure of the finger as the level.
 * oscs: [{wave: 0..3, octave, level}], filter: {type, kHz, bandwidth, cascade}
 */
export function simplePreset({ name = 'Init', oscs = [{ wave: 0, octave: 0, level: 1 }], filter = { type: 'lpf', kHz: 6, bandwidth: 0.7, cascade: 0 } } = {}) {
  let d = emptyPreset(); d[AT.CC + 24] = 0; oscs.slice(0, 2).forEach((o, i) => {
    const c = 27 + 8 * i; d[AT.MAT + 91 + i] = 5; d[AT.MAT + 99 - i] = o.wave; set(d, DIRECT, c, ONE); if (o.octave) { pitch(d, 2 + i, o.octave); set(d, DIRECT, c + 1, 2 + i); } else set(d, DIRECT, c + 1, X); level(d, 6 + i, 12, o.level);
  });
  d[AT.MAT + 72] = FILTER[filter.type] ?? 5; d[AT.MAT + 77] = filter.cascade || 0; constant(d, 1, filter.kHz); set(d, DIRECT, 13, 1); level(d, DIRECT, 14, filter.bandwidth); set(d, 1, 0, Z); set(d, 1, 1, Z); d = putText(d, name); return d;
}
const kHzOf = (cutoff) => 0.02 * 1000 ** cutoff, cutoffOf = (kHz) => clamp(Math.log(Math.max(0.02, kHz) / 0.02) / Math.log(1000) * 1000, 0, 1000) / 1000;
export const presetPart = {
  toCommon(d) {
    const used = (c) => range(ROWS).some((r) => d[cellAt(r, c)] & 63 && !(d[cellAt(r, c)] & 64)), osc = [];
    for (const i of range(5)) { const t = d[AT.MAT + 72 + i], c = 12 + 3 * i; if (OSC[t] && used(t === 4 ? c : c + 1)) osc.push({ on: true, wave: OSC[t], coarse: 0, fine: 0 }); }
    for (const b of range(2)) { const c = 27 + 8 * b; if (!used(c + 1)) continue; const type = d[AT.MAT + 91 + b]; if (type === 5) osc.push({ on: true, wave: WAVES[d[AT.MAT + 99 - b]] ?? 'saw', coarse: 0, fine: 0 }); else if ([3, 4, 10].includes(type)) osc.push({ on: true, wave: 'sine', coarse: 0, fine: 0 }); else osc.push({ on: true, wave: `rom:${bankOf(d, b)?.name.split(' (')[0] ?? 'modes'}`, coarse: 0, fine: 0 }); }
    const out = { model: COMMON_MODEL, kind: 'patch', name: plainName(textOf(d)), voice: { mode: d[AT.MAT + 39] === 1 ? 'mono' : 'poly', portamento: { on: false, time: 0 }, bendUp: 2, bendDown: 2, octave: 0 }, osc: osc.slice(0, 4), effects: {}, extra: { family: FAMILY, match: hashBytes(d), data: toBase64(d) } };
    const at = range(5).find((i) => BY_TYPE[d[AT.MAT + 72 + i]] && used(12 + 3 * i)); if (at !== undefined) {
      const c = 13 + 3 * at, cell = d[cellAt(DIRECT, c)] & 63, kHz = constantOf(d, cell), b = cellAt(DIRECT, c + 1), band = (d[b] & 63) === FRACTION ? d[b + 1] / 100 : (d[b] & 63) === ONE ? 1 : null, type = d[AT.MAT + 72 + at];
      out.filter = { type: BY_TYPE[type], slope: type === 12 || type === 13 ? 6 : 12 * (1 + d[AT.MAT + 77 + at] % 4), cutoff: kHz ? cutoffOf(kHz) : 0.6, resonance: band === null ? 0.3 : type === 19 ? band : 1 - band };
    }
    if (d[AT.CC + 24] && !d[AT.MAT + 15]) out.effects[REVERBS.has(d[AT.MAT + 62]) ? 'reverb' : 'delay'] = { type: REVERBS.has(d[AT.MAT + 62]) ? 'hall' : 'delay', level: d[AT.CC + 24] / 127 };
    return out;
  },
  fromCommon(c, _base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.data) { const own = fromBase64(x.data); if (own.length === SIZE) { r.mapped.push('the whole preset'); return { data: own, report: tidy(r) }; } }
    const list = (c?.osc || []).filter((o) => o && o.on !== false), take = list.slice(0, 2).map((o, i) => { const w = String(o.wave || 'saw'), semis = (Number.isFinite(o.coarse) ? o.coarse : 0) + 12 * (c?.voice?.octave || 0), octave = Math.max(-2, Math.min(2, Math.round(semis / 12))); (/^(saw|square|triangle)$/.test(w) ? r.mapped : r.approximated).push(`Oscillator ${i + 1}: wave`); if (octave * 12 !== semis || o.fine) r.approximated.push(`Oscillator ${i + 1}: pitch, to the nearest octave`); return { wave: /square|pulse/.test(w) ? 1 : /tri|sine/.test(w) ? 2 : 0, octave, level: o.level ?? 1 }; });
    if (list.length > 2) r.dropped.push('Oscillators after the second'); const f = c?.filter, type = FILTER[f?.type] ? f.type : 'lpf'; if (f) r.approximated.push('Filter');
    const loud = take.some((o) => o.level > 0) ? take : [{ wave: 0, octave: 0, level: 1 }], total = Math.max(1, loud.reduce((a, o) => a + o.level, 0)); for (const o of loud) o.level = Math.max(0.01, o.level / total);
    let d = simplePreset({ name: String(c?.name || 'Init').slice(0, 24), oscs: loud, filter: { type, kHz: kHzOf(f?.cutoff ?? 0.85), bandwidth: Math.max(0.05, 1 - (f?.resonance ?? 0.2)), cascade: f?.slope > 12 ? 1 : 0 } });
    if (c?.filter?.env || c?.amp?.env) r.dropped.push('Envelopes: the finger makes the level here'); if (c?.lfo?.some((l) => l?.wave)) r.dropped.push('LFOs'); if (['mono', 'legato', 'unison'].includes(c?.voice?.mode)) { d[AT.MAT + 39] = 1; r.mapped.push('Voice mode'); }
    for (const [key, e] of Object.entries(c?.effects || {})) { if (!e || (e.level ?? 0) <= 0) continue; const t = `${key} ${e.type || ''}`.toLowerCase(), kind = effectKind(e.type || key), at = /reverb|hall|room|plate|spring/.test(t) || kind === 'reverb' ? 0 : /delay|echo/.test(t) || kind === 'delay' ? 4 : -1; if (at < 0 || d[AT.CC + 24]) { r.dropped.push(`Effect ${e.type || key}`); continue; } d[AT.MAT + 62] = at; d[AT.CC + 24] = clamp(e.level * 90, 1, 127); r.approximated.push(at ? 'Delay' : 'Reverb'); }
    return { data: d, report: tidy(r) };
  },
};
const CATEGORY = { ST: 'strings', WI: 'wind', VO: 'vocal', KY: 'keys', CL: 'keys', PE: 'drums', PT: 'mallet', PR: 'fx', DO: 'pad' };
export const kindOf = (d) => (textParts(d).C || '').split(/[_\s]/)[0], kindName = (d) => KINDS.find(([k]) => k === kindOf(d))?.[1] ?? '', categoryOf = (d) => CATEGORY[kindOf(d)] ?? 'synth';
