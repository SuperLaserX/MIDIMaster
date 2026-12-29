// MSR-2 presets and layers to and from the common sound format. A preset has two oscillators (pulse, wave or both), a low-pass
// filter with its own envelope, a VCA envelope, a third envelope, two LFOs, two ramps and ten modulation lines.
// Assumed, the program does not show it: Frequency counts semitones, Detune about a cent a step, Shape -99 is the triangle side.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import * as D from './marion-msr2-data.js';

const FAMILY = 'marion-msr2', num = Number.isFinite;
const WAVES = ['sine', 'triangle', 'saw', 'saw-down', 'square', 'sample-hold', 'sample-hold'], WAVE_OF = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, square: 4, 'sample-hold': 5, random: 5, noise: 5 };
const SRC = { gen: 3, lfo1: 4, lfo2: 5 }, DST = { frq1: 0, frq2: 3, vcf: 8, vca: 10, pan: 11 };
const ENV = { vcf: 36, vca: 53, gen: 63 };

export function presetToCommon(d) {
  const { get } = paramIO(D.PRESET_PARAMS), g = (n) => get(d, `p${n}`), u = (n) => g(n) / 99;
  const env = (a) => adsr(u(a), u(a + 1), u(a + 2), u(a + 3));
  const lines = Array.from({ length: D.MATRIX }, (_, i) => ['src', 'dst', 'amt'].map((k) => get(d, `m${i}${k}`))), line = (src, ...dst) => (lines.find(([s, t, a]) => s === src && a && dst.includes(t))?.[2] ?? 0) / 99;
  const osc = (a, level, more) => { const w = g(a + 2), pulse = w === 1; return { on: w > 0, wave: pulse ? 'square' : g(a + 3) < -40 ? 'triangle' : 'saw', level, pulseWidth: u(a + 4), pwmDepth: Math.abs(u(a + 6)), ...more }; };
  const mix = u(26), mode = g(99), port = g(102);
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d),
    voice: { mode: mode === 5 ? 'mono' : mode > 5 ? 'unison' : 'poly', legato: !!g(105), portamento: { on: port > 0, time: port / 99 }, bendUp: g(111), bendDown: g(111) },
    osc: [osc(12, mix > 0 ? 1 - mix : 1, { coarse: g(12), fine: 0, sync: g(13) > 0 }), osc(19, mix < 0 ? 1 + mix : 1, { coarse: g(19), fine: g(20) }), ...(g(27) === 0 && g(28) ? [{ on: true, wave: 'noise', level: u(28) }] : [])],
    mix: { balance: mix, crossMod: u(46) },
    pitch: { lfo1: u(17) || u(24), lfo2: line(SRC.lfo2, DST.frq1, DST.frq2), envDepth: line(SRC.gen, DST.frq1, DST.frq2), env: { attack: u(63), decay: u(64) }, target: g(17) && !g(24) ? 'osc1' : !g(17) && g(24) ? 'osc2' : 'osc1+2' },
    filter: { type: 'lpf', slope: g(30) ? 24 : 12, cutoff: u(29), resonance: u(31), keyTrack: [0, 0.25, 0.5, 1][g(35)], envDepth: u(32), lfo1: line(SRC.lfo1, DST.vcf), lfo2: u(34), env: env(ENV.vcf) },
    amp: { level: u(49) * u(59), lfo1: line(SRC.lfo1, DST.vca), lfo2: line(SRC.lfo2, DST.vca), pan: 'off', env: env(ENV.vca) },
    lfo: [73, 83].map((a) => ({ wave: WAVES[g(a)], rate: u(a + 1), fade: u(a + 8) })),
    velocity: { on: !!(g(60) || g(43)), depths: { 'amp level': u(60), 'filter envelope': u(43) } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.subarray(12)) },
  };
}

export function presetFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.preset ? fromBase64(c.extra.preset) : null;
  if (mine?.length === D.PRESET) { r.mapped.push('the whole preset'); return { data: mine, report: r }; }
  const d = base?.length === D.PRESET ? Uint8Array.from(base) : D.initPreset(), { set } = paramIO(D.PRESET_PARAMS, r), p = (n, v, what) => { if (num(v)) set(d, `p${n}`, v, what); }, u = (n, v, what) => { if (num(v)) p(n, 99 * v, what); };
  if (c.name) D.putName(d, c.name);
  let next = 0;
  for (let i = 0; i < D.MATRIX; i++) for (const k of ['src', 'dst', 'amt']) set(d, `m${i}${k}`, 0);
  const line = (src, dst, v, what) => { if (!v) return; set(d, `m${next}src`, src); set(d, `m${next}dst`, dst); set(d, `m${next}amt`, 99 * v, what); next++; };
  // the voices
  const v = c.voice || {};
  if (v.mode) { p(99, { mono: 5, legato: 5, unison: 6 }[v.mode] ?? 0, 'voice mode'); if (v.mode === 'unison') r.approximated.push('unison with 2 voices'); }
  if (v.portamento) p(102, v.portamento.on ? Math.max(1, 99 * (v.portamento.time ?? 0)) : 0, 'portamento');
  if (v.legato !== undefined || v.mode === 'legato') p(105, v.legato || v.mode === 'legato' ? 1 : 0);
  p(111, num(v.bendUp) ? clamp(Math.abs(v.bendUp), 0, 12) : undefined, 'bend range');
  // the oscillators
  const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0), noise = all.find((o) => o.wave === 'noise'), [one, two, ...more] = all.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (v.octave || 0);
  const osc = (a, o) => {
    if (!o) { p(a + 2, 0); return; }
    const w = String(o.wave ?? 'saw'), pulse = /square|pulse/.test(w), tri = /triangle|sine/.test(w);
    p(a + 2, pulse ? 1 : 2, 'oscillator waves'); p(a + 3, tri ? -99 : 0); u(a + 4, o.pulseWidth ?? (pulse ? 0.5 : undefined)); u(a + 6, o.pwmDepth); p(a, clamp(pitchOf(o), -99, 99), 'oscillator pitch');
    if (!/^(saw|square|triangle)$/.test(w)) r.approximated.push(`waveform ${w.replace(/^rom:/, '')} as ${pulse ? 'pulse' : tri ? 'triangle' : 'saw'}`);
  };
  osc(12, one); osc(19, two); p(20, two ? clamp((two.fine ?? 0) - (one?.fine ?? 0), -99, 99) : 0, two?.fine && 'detune'); p(13, one?.sync || two?.sync ? 3 : 0, (one?.sync || two?.sync) && 'sync');
  const a = one?.level ?? 1, b = two?.level ?? 1; p(26, two ? 99 * (num(c.mix?.balance) ? c.mix.balance : a > b ? b / a - 1 : 1 - a / b) : -99, 'oscillator mix');
  if (noise) p(27, 0); u(28, noise ? noise.level ?? 1 : 0, noise && 'noise');
  if (num(c.mix?.crossMod)) { u(46, Math.abs(c.mix.crossMod)); if (c.mix.crossMod) r.approximated.push('cross modulation as FM of the filter'); }
  if (c.mix?.ring) r.dropped.push('ring modulation'); if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  // the filter, the envelopes, the LFOs
  const env = (at, e, what) => { if (!e) return; u(at, e.attack, what); u(at + 1, e.decay); u(at + 2, e.sustain); u(at + 3, e.release); p(at + 4, 0); p(at + 5, 0); p(at + 6, 99); };
  const f = c.filter || {}, q = c.pitch || {}, m = c.amp || {}, target = q.target ?? 'osc1+2';
  u(29, f.cutoff, 'filter cutoff'); u(31, f.resonance, 'resonance'); u(32, f.envDepth, 'filter envelope depth'); u(34, f.lfo2, 'filter LFO depth');
  if (num(f.slope)) { p(30, f.slope >= 18 ? 1 : 0, 'filter slope'); if (![12, 24].includes(f.slope)) r.approximated.push(`filter slope ${f.slope} dB`); }
  if (num(f.keyTrack)) p(35, [0, 0.25, 0.5, 1].reduce((best, x, i, l) => (Math.abs(x - f.keyTrack) < Math.abs(l[best] - f.keyTrack) ? i : best), 0), 'filter key track');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  env(ENV.vcf, f.env, 'filter envelope'); env(ENV.vca, m.env, 'amplifier envelope'); u(49, m.level, 'level');
  if (num(q.lfo1)) { u(17, target === 'osc2' ? 0 : q.lfo1, 'pitch LFO depth'); u(24, target === 'osc1' ? 0 : q.lfo1); }
  if (q.envDepth) { env(ENV.gen, { ...q.env, sustain: 0, release: q.env?.decay }, 'pitch envelope'); if (target !== 'osc2') line(SRC.gen, DST.frq1, q.envDepth); if (target !== 'osc1') line(SRC.gen, DST.frq2, q.envDepth); }
  if (q.lfo2) { line(SRC.lfo2, DST.frq1, q.lfo2, 'pitch by LFO 2'); line(SRC.lfo2, DST.frq2, q.lfo2); }
  line(SRC.lfo1, DST.vcf, f.lfo1, 'filter by LFO 1'); line(SRC.lfo1, DST.vca, m.lfo1, 'level by LFO 1'); line(SRC.lfo2, DST.vca, m.lfo2, 'level by LFO 2');
  (c.lfo || []).slice(0, 2).forEach((l, i) => { if (!l) return; const at = 73 + 10 * i, w = WAVE_OF[l.wave]; p(at, w ?? 1, `LFO ${i + 1}`); if (l.wave && w === undefined) r.approximated.push(`LFO ${i + 1} wave as triangle`); u(at + 1, l.rate); u(at + 8, l.fade ?? 0); });
  const depth = c.velocity?.depths; if (depth) { u(60, c.velocity.on === false ? 0 : depth['amp level'] ?? 0, 'velocity'); u(43, c.velocity.on === false ? 0 : depth['filter envelope'] ?? 0); }
  if (Object.values(c.effects || {}).some((e) => (e?.level ?? 0) > 0)) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}

/** A layer as a performance: four parts, each with a preset number, key and velocity range. */
export function layerToCommon(d) {
  const { get } = paramIO(D.LAYER_PARAMS), parts = Array.from({ length: D.ELEMENTS }, (_, i) => { const g = (n) => get(d, `e${i}n${n}`), prog = g(135), level = g(139); return { on: prog >= 0, program: Math.max(0, prog), low: g(133), high: g(134), velLow: g(136), velHigh: g(137), transpose: g(141) + 12 * g(142), fine: g(138), level: level < 0 ? 1 : level / 127, pan: g(140) < 0 ? 0 : clamp(g(140), 0, 127) / 63.5 - 1 }; });
  const on = parts.filter((p) => p.on), split = on.length > 1 && on.some((p) => p.low > 0 || p.high < 127);
  return { model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d), keyMode: on.length < 2 ? 'single' : split ? 'split' : 'layer', ...(split ? { splitPoint: Math.max(...on.map((p) => p.low)) } : {}), parts, extra: { family: FAMILY, model: FAMILY, layer: toBase64(d), match: hashBytes(d.subarray(12)) } };
}
export function layerFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.layer ? fromBase64(c.extra.layer) : null;
  if (mine?.length === D.LAYER) { r.mapped.push('the whole layer'); return { data: mine, report: r }; }
  const d = base?.length === D.LAYER ? Uint8Array.from(base) : D.initLayer(), { set } = paramIO(D.LAYER_PARAMS, r), parts = (c.parts || []).filter((p) => p && p.on !== false);
  if (c.name) D.putName(d, c.name);
  if (parts.length > D.ELEMENTS) r.dropped.push(`${parts.length - D.ELEMENTS} more parts`);
  for (let i = 0; i < D.ELEMENTS; i++) {
    const p = parts[i], s = (n, v, what) => { if (num(v)) set(d, `e${i}n${n}`, v, what); };
    if (!p) { s(135, -1); continue; }
    s(135, i); const split = c.keyMode === 'split' && num(c.splitPoint) && !num(p.low) && !num(p.high) && parts.length === 2;
    s(133, p.low ?? (split && i ? c.splitPoint : 0), 'key ranges'); s(134, p.high ?? (split && !i ? c.splitPoint - 1 : 127)); s(136, p.velLow ?? 0); s(137, p.velHigh ?? 127);
    s(139, 127 * clamp01(p.level ?? 1), 'levels'); s(140, num(p.pan) ? 63.5 * (p.pan + 1) : 64);
    if (num(p.transpose)) { const oct = clamp(Math.trunc(p.transpose / 12), -5, 5); s(142, oct, 'transpose'); s(141, clamp(p.transpose - 12 * oct, -12, 12)); }
    s(138, num(p.fine) ? clamp(p.fine, -99, 99) : 0);
  }
  r.approximated.push('The presets: choose them, the numbers of another instrument do not name these sounds'); if (c.effects) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
