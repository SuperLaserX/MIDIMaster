// OB-Mx instruments and multis to and from the common sound format. An instrument has two oscillators (pulse, triangle and
// sawtooth together), two filters side by side (MM: 24 dB low-pass; OB: low-, band- and high-pass at once), four envelopes
// (1: pitch and the MM filter, 2: the OB filter and the pulse width, 4: the level; 3 is free), three LFOs and 12 patches.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import * as D from './oberheim-obmx-data.js';

const FAMILY = 'oberheim-obmx', num = Number.isFinite, unitRange = (x) => Math.max(0, Math.min(1, x));
const SHAPES = ['saw', 'triangle', 'saw-down', 'sample-hold'], SHAPE_OF = { saw: 0, 'saw-up': 0, triangle: 1, sine: 1, square: 1, 'saw-down': 2, 'sample-hold': 3, random: 3, noise: 3 };
const SRC = { pressure: 1, velocity: 2, wheel: 4, lfo1: 13, lfo2: 14 }, DST = { level: D.DESTINATIONS.indexOf('MIX Level'), pan: D.DESTINATIONS.indexOf('MIX Pan'), pitch1: 1, pitch2: 7, mm: 16, ob: 23 };
const FILTER = { mm: 0x14, ob: 0x1c }, ENV = (n) => 0x33 + 9 * (n - 1);

export function instrumentToCommon(d) {
  const { get } = paramIO(D.INSTRUMENT_PARAMS), g = (n) => get(d, `p${n}`), b = (n, i) => get(d, `p${n}b${i}`), u = (n) => g(n) / 127, s = (n) => clamp(g(n) - 64, -63, 63) / 63;
  const env = (n) => adsr(u(ENV(n) + 1), u(ENV(n) + 3), u(ENV(n) + 5), u(ENV(n) + 7));
  const mm = u(0x5a), ob = [0x57, 0x58, 0x59].map(u), useOb = Math.max(...ob) > mm, F = useOb ? FILTER.ob : FILTER.mm, kind = useOb ? ['lpf', 'bpf', 'hpf'][ob.indexOf(Math.max(...ob))] : 'lpf';
  const waves = [['square', 0], ['triangle', 1], ['saw', 2]], osc = (n) => { const o = 10 * n, on = waves.filter(([, i]) => b(o + 5, i)); return (on.length ? on : [[null]]).map(([wave]) => ({ on: !!wave, wave: wave ?? 'saw', level: wave ? unitRange(u(F + n)) : 0, coarse: clamp(g(o) - 64, -64, 63), fine: Math.round(((g(o + 1) >> 1) - 32) * 3.125), pulseWidth: u(o + 4), pwmDepth: g(o + 9) > 64 ? (g(o + 9) - 64) / 63 : 0, sync: !!b(o + 5, 3) })); };
  const line = (src, ...dst) => { for (let i = 0; i < D.PATCHES; i++) if (get(d, `m${i}src`) === src && dst.includes(get(d, `m${i}dst`))) return D.multiplier(get(d, `m${i}amt`)); return 0; };
  const one = s(8), two = s(18);
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d), voice: { mode: 'poly', portamento: { on: g(3) > 2, time: u(3) } },
    osc: [...osc(0), ...osc(1), ...(g(F + 2) ? [{ on: true, wave: 'noise', level: u(F + 2) }] : [])],
    mix: { crossMod: Math.max(u(6), u(16)) },
    pitch: { lfo1: one || two, lfo2: line(SRC.lfo2, DST.pitch1, DST.pitch2), envDepth: s(7) || s(17), env: { attack: u(ENV(1) + 1), decay: u(ENV(1) + 3) }, target: one && !two ? 'osc1' : !one && two ? 'osc2' : 'osc1+2' },
    filter: { type: kind, slope: useOb ? 12 : 24, cutoff: u(F + 3), resonance: u(F + 4), keyTrack: [0, 1 / 3, 2 / 3, 1][g(F + 7)], envDepth: s(F + 5), lfo1: useOb ? line(SRC.lfo1, DST.ob) : s(F + 6), lfo2: useOb ? s(F + 6) : line(SRC.lfo2, DST.mm), env: env(useOb ? 2 : 1) },
    amp: { level: u(0x5c), lfo1: line(SRC.lfo1, DST.level), lfo2: line(SRC.lfo2, DST.level), pan: 'off', env: env(4) },
    lfo: [0x24, 0x29].map((a) => ({ wave: SHAPES[g(a + 4)] ?? 'triangle', rate: u(a + 1), fade: u(a) })),
    velocity: { on: !!(g(ENV(4) + 8) || g(ENV(useOb ? 2 : 1) + 8)), depths: { 'amp level': u(ENV(4) + 8), 'filter envelope': u(ENV(useOb ? 2 : 1) + 8) } },
    extra: { family: FAMILY, model: FAMILY, instrument: toBase64(d), match: hashBytes(d.subarray(D.NAME + 2)) },
  };
}

export function instrumentFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.instrument ? fromBase64(c.extra.instrument) : null;
  if (mine?.length === D.INSTRUMENT) { r.mapped.push('the whole instrument'); return { data: mine, report: r }; }
  const d = base?.length === D.INSTRUMENT ? Uint8Array.from(base) : D.initInstrument(), { set } = paramIO(D.INSTRUMENT_PARAMS, r);
  const p = (n, v, what) => { if (num(v)) set(d, `p${n}`, clamp(v, 0, 127), what); }, u = (n, v, what) => { if (num(v)) p(n, 127 * unitRange(v), what); }, s = (n, v, what) => { if (num(v)) p(n, 64 + clamp(63 * v, -63, 63), what); };
  if (c.name) D.putName(d, c.name);
  let next = 0; for (let i = 0; i < D.PATCHES; i++) { set(d, `m${i}src`, 0); set(d, `m${i}amt`, 64); set(d, `m${i}dst`, 0); }
  const line = (src, dst, v, what) => { if (!v || next >= D.PATCHES) return; set(d, `m${next}src`, src); set(d, `m${next}dst`, dst); set(d, `m${next}amt`, D.multiplierTo(v), what); next++; };
  const v = c.voice || {}, f = c.filter || {}, q = c.pitch || {}, m = c.amp || {};
  if (v.portamento) for (const n of [3, 13]) p(n, v.portamento.on ? Math.max(3, 127 * (v.portamento.time ?? 0)) : 0, 'portamento');
  if (v.mode && v.mode !== 'poly') r.dropped.push(`${v.mode} mode (the voices are a setting of the unit: Global settings, Voices)`);
  // waves of one pitch share an oscillator
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (v.octave || 0), bit = (o) => (/square|pulse/.test(o.wave) ? 1 : /triangle|sine/.test(o.wave) ? 2 : 4);
  const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0), noise = all.find((o) => o.wave === 'noise'), groups = [];
  for (const o of all.filter((x) => x.wave !== 'noise')) {
    const same = groups.find((x) => x.pitch === pitchOf(o) && x.fine === (o.fine ?? 0) && !(x.waves & bit(o))); if (same) { same.waves |= bit(o); same.level = Math.max(same.level, o.level ?? 1); same.pulse ??= bit(o) === 1 ? o : null; same.sync ||= !!o.sync; } else groups.push({ pitch: pitchOf(o), fine: o.fine ?? 0, waves: bit(o), level: o.level ?? 1, pulse: bit(o) === 1 ? o : null, sync: !!o.sync });
    if (!/^(saw|square|triangle)$/.test(o.wave ?? 'saw')) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${{ 1: 'pulse', 2: 'triangle', 4: 'sawtooth' }[bit(o)]}`);
  }
  if (groups.length > 2) r.dropped.push(`${groups.length - 2} more oscillator${groups.length > 3 ? 's' : ''}`);
  const bal = num(c.mix?.balance) ? c.mix.balance : 0, level = [0, 1].map((i) => (groups[i] ? groups[i].level * (i ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 0));
  [0, 1].forEach((i) => { const o = 10 * i, x = groups[i]; for (let k = 0; k < 4; k++) set(d, `p${o + 5}b${k}`, x ? (k < 3 ? (x.waves >> k) & 1 : x.sync ? 1 : 0) : 0, x && k === 0 && 'oscillator waves'); if (!x) return; p(o, 64 + x.pitch, 'oscillator pitch'); p(o + 1, 64 + 2 * clamp(x.fine / 3.125, -31, 31), x.fine && 'detune'); if (x.pulse) { u(o + 4, x.pulse.pulseWidth ?? 0.5, 'pulse width'); p(o + 9, 64 + 63 * unitRange(Math.abs(x.pulse.pwmDepth ?? 0))); if (x.pulse.pwmDepth) r.approximated.push('pulse width modulation by LFO 2'); } });
  if (num(c.mix?.crossMod)) u(6, Math.abs(c.mix.crossMod), c.mix.crossMod && 'cross modulation');
  if (c.mix?.ring) r.dropped.push('ring modulation');
  // the filter: 24 dB low-pass is MM, all others OB
  const kind = /bpf|band/.test(f.type ?? '') ? 1 : /hpf|high/.test(f.type ?? '') ? 2 : 0, useOb = kind > 0 || (num(f.slope) && f.slope < 18), F = useOb ? FILTER.ob : FILTER.mm, fe = useOb ? 2 : 1;
  if (f.type && !/^(lpf|bpf|hpf)$/.test(f.type)) r.approximated.push(`filter type ${f.type} as ${['low-pass', 'band-pass', 'high-pass'][kind]}`);
  p(0x5a, useOb ? 0 : 127, 'filter type'); [0x57, 0x58, 0x59].forEach((n, i) => p(n, useOb && i === kind ? 127 : 0));
  for (const at of [FILTER.mm, FILTER.ob]) { u(at, level[0], 'oscillator levels'); u(at + 1, level[1]); u(at + 2, noise ? noise.level ?? 1 : 0, noise && 'noise'); }
  u(F + 3, f.cutoff, 'filter cutoff'); u(F + 4, f.resonance, 'resonance'); s(F + 5, f.envDepth, 'filter envelope depth'); if (num(f.keyTrack)) set(d, `p${F + 7}`, clamp(3 * f.keyTrack, 0, 3), 'filter key track');
  s(F + 6, (useOb ? f.lfo2 : f.lfo1) ?? 0, 'filter LFO depth'); line(useOb ? SRC.lfo1 : SRC.lfo2, useOb ? DST.ob : DST.mm, useOb ? f.lfo1 : f.lfo2, 'filter by the other LFO');
  const env = (n, e, what) => { if (!e) return; const a = ENV(n); for (let i = 0; i < 5; i++) set(d, `p${a}b${i}`, 0); u(a + 1, e.attack, what); p(a + 2, 0); u(a + 3, e.decay); p(a + 4, 0); u(a + 5, e.sustain); p(a + 6, 127); if (num(e.release)) p(a + 7, 126 * unitRange(e.release)); };
  env(fe, f.env, 'filter envelope'); env(4, m.env, 'amplifier envelope'); u(0x5c, m.level, 'level');
  const target = q.target ?? 'osc1+2';
  if (num(q.lfo1)) { s(8, target === 'osc2' ? 0 : q.lfo1, 'pitch LFO depth'); s(18, target === 'osc1' ? 0 : q.lfo1); }
  if (num(q.envDepth)) { s(7, target === 'osc2' ? 0 : q.envDepth, q.envDepth && 'pitch envelope'); s(17, target === 'osc1' ? 0 : q.envDepth); if (q.envDepth && useOb) env(1, { ...q.env, sustain: 0, release: q.env?.decay }); else if (q.envDepth) r.approximated.push('pitch envelope: it is the envelope of the filter'); }
  if (q.lfo2) { line(SRC.lfo2, DST.pitch1, q.lfo2, 'pitch by LFO 2'); line(SRC.lfo2, DST.pitch2, q.lfo2); }
  line(SRC.lfo1, DST.level, m.lfo1, 'level by LFO 1'); line(SRC.lfo2, DST.level, m.lfo2, 'level by LFO 2');
  (c.lfo || []).slice(0, 2).forEach((l, i) => { if (!l) return; const a = 0x24 + 5 * i, w = SHAPE_OF[l.wave]; p(a + 4, w ?? 1, `LFO ${i + 1}`); if (l.wave && (w === undefined || /sine|square/.test(l.wave))) r.approximated.push(`LFO ${i + 1} wave as triangle`); u(a + 1, l.rate); u(a, l.fade ?? 0); });
  const depth = c.velocity?.depths; if (depth) { u(ENV(4) + 8, c.velocity.on === false ? 0 : depth['amp level'] ?? 0, 'velocity'); u(ENV(fe) + 8, c.velocity.on === false ? 0 : depth['filter envelope'] ?? 0); }
  if (Object.values(c.effects || {}).some((e) => (e?.level ?? 0) > 0)) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}

export function multiToCommon(d) {
  const { get } = paramIO(D.MULTI_PARAMS), parts = Array.from({ length: D.PARTS }, (_, i) => { const g = (k) => get(d, `c${i}${k}`); return { on: !!g('on'), program: g('prog'), channel: g('ch'), low: g('low'), high: g('high'), level: unitRange(g('att') / 125), pan: clamp((g('pan') - 62) / 5, -10, 10) / 10, transpose: g('tr') - 64 }; });
  const on = parts.filter((p) => p.on), split = on.length > 1 && on.some((p) => p.low > 0 || p.high < 127);
  return { model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d), keyMode: on.length < 2 ? 'single' : split ? 'split' : 'layer', ...(split ? { splitPoint: Math.max(...on.map((p) => p.low)) } : {}), parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(d), match: hashBytes(d.subarray(D.NAME + 2)) } };
}
export function multiFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.multi ? fromBase64(c.extra.multi) : null;
  if (mine?.length === D.MULTI) { r.mapped.push('the whole multi'); return { data: mine, report: r }; }
  const d = base?.length === D.MULTI ? Uint8Array.from(base) : D.initMulti(), { set } = paramIO(D.MULTI_PARAMS, r), parts = (c.parts || []).filter((p) => p && p.on !== false);
  if (c.name) D.putName(d, c.name);
  if (parts.length > D.PARTS) r.dropped.push(`${parts.length - D.PARTS} more parts`);
  for (let i = 0; i < D.PARTS; i++) {
    const p = parts[i], s = (k, v, what) => { if (num(v)) set(d, `c${i}${k}`, v, what); }; s('on', p || !i ? 1 : 0); if (!p) continue;
    const halves = c.keyMode === 'split' && num(c.splitPoint) && !num(p.low) && !num(p.high) && parts.length === 2;
    s('prog', i); s('ch', num(p.channel) ? clamp(p.channel, 0, 15) : 0, 'channels'); s('low', p.low ?? (halves && i ? c.splitPoint : 0), 'key ranges'); s('high', p.high ?? (halves && !i ? c.splitPoint - 1 : 127));
    s('att', clamp(125 * unitRange(p.level ?? 1), 0, 127), 'levels'); s('pan', clamp(62 + 50 * (p.pan || 0), 0, 127)); s('tr', clamp(64 + (p.transpose || 0), 4, 124), 'transpose');
  }
  set(d, 'user', 0); if (parts.length) r.approximated.push('The instruments: choose them, the numbers of another unit do not name these sounds'); if (c.effects) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}
