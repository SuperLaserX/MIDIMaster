// Nord Modular patches <-> the shared synth model (core/mainlib/common.js). A patch is any circuit, so reading one is a
// guess: the first output is followed back to its filter, oscillators and envelopes, and what was left out is said.
// Writing one builds a plain subtractive patch. A Nord Modular patch comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { chainOf } from '../../core/ui/patchbay/graph.js';
import * as D from './clavia-nordmodular-data.js';

const FAMILY = 'clavia-nordmodular';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const OSCS = { 7: 4, 8: 3, 9: -1, 14: 2, 10: -1, 11: -1, 12: -1, 13: -1, 31: -1, 85: -1, 95: -1, 96: -1, 107: -1, 58: -1, 106: -1 }; // the place of its waveform
const FIXED = { 9: 'sine', 10: 'square', 11: 'saw', 12: 'triangle', 13: 'sine', 31: 'noise', 85: 'sine', 95: 'sine', 96: 'pulse', 107: 'saw', 58: 'sine', 106: 'sine' };
const WAVES = ['sine', 'triangle', 'saw', 'square'];
// filters: [cutoff, resonance, key tracking, first modulation amount]
const FILTERS = { 51: [3, 6, 4, 2], 49: [0, 2, 1, -1], 50: [0, 1, -1, -1], 92: [0, 2, 1, 3], 86: [0, -1, -1, -1], 87: [0, -1, -1, -1] };
const ENVS = { 20: [1, 2, 3, 4], 23: [0, 1, 2, 3] };
const LFOS = { 24: [0, 2], 25: [0, 2], 26: [0, 2], 80: [0, 2] };
const LFO_WAVES = { 24: ['sine', 'triangle', 'saw', 'saw', 'square'], 26: ['sine', 'triangle', 'saw', 'saw', 'square'], 80: ['sine', 'triangle', 'saw', 'saw', 'square'], 25: ['square', 'square', 'square', 'square', 'square'] };

export function toCommon(data) {
  const p = D.unpack(data), A = p.areas[D.POLY].modules.length ? p.areas[D.POLY] : p.areas[D.COMMON], by = new Map(A.modules.map((m) => [m.index, m]));
  const source = (m, pin) => { const s = chainOf(A, { module: m.index, out: 0, pin }).source; return s && by.get(s.module); };
  const start = A.modules.filter((m) => [3, 4, 5].includes(m.type)), seen = new Set(), found = [], todo = start.map((m) => [m, 'audio']);
  while (todo.length) { const [m, kind] = todo.shift(); if (!m || seen.has(m.index)) continue; seen.add(m.index); found.push(m); D.connectorsOf(m.type).ins.forEach((c, pin) => { const s = source(m, pin); if (s) { if (c.kind === 'audio' || kind !== 'audio') todo.unshift([s, c.kind]); else todo.push([s, c.kind]); } }); }
  const v = (m, i) => (i >= 0 ? m.values[i] : undefined), filter = found.find((m) => FILTERS[m.type]), oscs = found.filter((m) => m.type in OSCS).slice(0, 4), envs = found.filter((m) => ENVS[m.type]);
  const fed = filter && envs.find((e) => D.connectorsOf(filter.type).ins.some((_, i) => source(filter, i) === e)), amp = envs.find((e) => e !== fed) || envs[0];
  const env = (m) => { const [a, d, s, r] = ENVS[m.type].map((i) => unit(m.values[i])); return { attack: a, decay: d, sustain: s, release: r }; };
  const F = filter && FILTERS[filter.type], lfos = found.filter((m) => LFOS[m.type]).slice(0, 2);
  return {
    model: COMMON_MODEL, kind: 'patch', name: p.name,
    voice: { mode: p.head.voices === 1 ? 'mono' : 'poly', portamento: { on: p.head.portamento > 0, time: unit(p.head.portamento) }, octave: p.head.octave - 2, bendUp: p.head.bend, bendDown: p.head.bend },
    osc: oscs.map((m) => { const w = OSCS[m.type]; return { on: true, wave: w >= 0 ? WAVES[m.values[w]] : FIXED[m.type], ...(m.type === 31 ? {} : { coarse: Math.max(-60, Math.min(60, m.values[0] - 64)), fine: Math.round((m.values[1] - 64) * 50 / 64) }) }; }),
    ...(filter ? { filter: { type: filter.type === 51 ? ['lpf', 'bpf', 'hpf', 'notch'][filter.values[0]] : 'lpf', slope: filter.type === 51 ? [12, 24][filter.values[7]] : filter.type === 92 ? [12, 18, 24][filter.values[5]] : 12, cutoff: unit(v(filter, F[0])), ...(F[1] >= 0 ? { resonance: unit(v(filter, F[1])) } : {}), ...(F[2] >= 0 ? { keyTrack: Math.min(1, v(filter, F[2]) / 64) } : {}), envDepth: fed && F[3] >= 0 ? unit(v(filter, F[3])) : 0, ...(fed ? { env: env(fed) } : {}) } } : {}),
    amp: { level: start[0] ? unit(start[0].values[0]) : 0.8, ...(amp ? { env: env(amp) } : {}) },
    lfo: lfos.map((m) => ({ wave: LFO_WAVES[m.type][m.values[LFOS[m.type][1]]] || 'sine', rate: unit(m.values[LFOS[m.type][0]]) })),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(data), patch: toBase64(data) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.patch) { const d = fromBase64(x.patch); if (hashBytes(d) === x.match) { r.mapped.push('Every setting (the same instrument)'); return { data: d, report: tidy(r) }; } }
  const p = D.emptyPatch((c.name || 'Init').slice(0, 16)), A = p.areas[D.POLY], h = p.head, room = D.unpack(base).head;
  const add = (type, col, y, name, set = {}) => { const m = D.newModule(type, A.modules.length + 1, col, y, name); for (const [i, v] of Object.entries(set)) if (num(v)) m.values[i] = Math.max(0, Math.min(D.paramsOf(type)[i][1], Math.round(v))); A.modules.push(m); return m; };
  const wire = (a, pin, b, to, color) => A.cables.push({ color, from: a.index, fromPin: pin, fromOut: 1, to: b.index, toPin: to });
  const v = c.voice || {}, all = (c.osc || []).filter((o) => o.on !== false && (o.level ?? 1) > 0), list = all.slice(0, 3);
  h.voices = v.mode === 'mono' || v.mode === 'legato' ? 1 : Math.max(4, room.voices); h.portamento = v.portamento?.on === false ? 0 : fromUnit(v.portamento?.time ?? 0); h.octave = 2 + Math.max(-2, Math.min(2, v.octave ?? 0)); if (num(v.bendUp)) h.bend = Math.max(0, Math.min(24, v.bendUp)); r.mapped.push('Voices, glide, bend');
  if (all.length > 3) r.dropped.push(`${all.length - 3} oscillator(s) beyond three`);
  const key = add(1, 0, 0, 'Keyboard'), fEnv = add(20, 1, 8, 'Filter env'), aEnv = add(20, 1, 13, 'Amp env'), mix = add(19, 1, 0, 'Mixer'), filt = add(51, 1, 2, 'Filter'), out = add(4, 1, 18, 'Output', { 0: fromUnit(c.amp?.level ?? 0.8) });
  let y = 2; const oscs = list.map((o, i) => {
    if (o.wave === 'noise') { const m = add(31, 0, y, 'Noise'); y += 2; return m; }
    const known = { sine: 0, triangle: 1, saw: 2, supersaw: 2, square: 3, pulse: 3 }[o.wave]; if (known == null) r.approximated.push(`Oscillator ${i + 1}: ${o.wave || 'unknown wave'} → sawtooth`); else r.mapped.push(`Oscillator ${i + 1} wave`);
    const m = add(7, 0, y, `Osc ${i + 1}`, { 0: 64 + (num(o.coarse) ? o.coarse : 0), 1: 64 + (o.fine || 0) * 64 / 50, 3: num(o.pulseWidth) ? 64 + o.pulseWidth * 63 : 64, 4: known ?? 2 }); y += 6; if (o.sync) r.dropped.push(`Oscillator ${i + 1} sync`); return m;
  });
  oscs.forEach((m, i) => { wire(m, 0, mix, i, 0); mix.values[i] = Math.round((list[i].level ?? 1) * 100 / Math.max(1, Math.sqrt(list.length))); });
  if (c.mix && num(c.mix.balance) && list.length === 2) { mix.values[0] = Math.round(100 * Math.min(1, 1 - c.mix.balance)); mix.values[1] = Math.round(100 * Math.min(1, 1 + c.mix.balance)); r.mapped.push('Mix'); }
  const f = c.filter || {}, type = { lpf: 0, bpf: 1, hpf: 2, notch: 3 }[f.type] ?? 0; if (f.type && !(f.type in { lpf: 1, bpf: 1, hpf: 1, notch: 1 })) r.approximated.push(`Filter type ${f.type} → low pass`);
  const put = (m, i, u) => { if (num(u)) m.values[i] = fromUnit(Math.min(1, Math.abs(u))); }; filt.values[0] = type; filt.values[7] = (f.slope ?? 24) >= 18 ? 1 : 0; put(filt, 3, f.cutoff ?? 1); put(filt, 6, f.resonance ?? 0); if (num(f.keyTrack)) filt.values[4] = Math.round(Math.max(0, Math.min(1, f.keyTrack)) * 64); put(filt, 2, f.envDepth ?? 0); r.mapped.push('Filter');
  if ((f.envDepth ?? 0) < 0) { fEnv.values[5] = 1; r.approximated.push('Negative filter envelope → inverted envelope'); }
  const env = (m, e, what) => { if (!e) return; ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => put(m, i + 1, e[k])); r.mapped.push(what); }; env(fEnv, f.env, 'Filter envelope'); env(aEnv, c.amp?.env, 'Amplifier envelope');
  wire(mix, 0, filt, 2, 0); wire(filt, 0, aEnv, 0, 0); wire(aEnv, 1, out, 0, 0); A.cables.push({ color: 0, from: out.index, fromPin: 0, fromOut: 0, to: out.index, toPin: 1 }); wire(fEnv, 0, filt, 3, 1); wire(key, 1, aEnv, 1, 2); A.cables.push({ color: 2, from: aEnv.index, fromPin: 1, fromOut: 0, to: fEnv.index, toPin: 1 });
  const l1 = c.lfo?.[0], pitch = c.pitch?.lfo1, cut = f.lfo1;
  if (l1 && (pitch || cut)) {
    const m = add(24, 0, y, 'LFO 1', { 0: fromUnit(l1.rate ?? 0.5), 2: { sine: 0, triangle: 1, saw: 2, square: 4 }[l1.wave] ?? 0 });
    if (pitch) oscs.forEach((o, i) => { if (o.type !== 7) return; wire(m, 1, o, 2, 1); o.values[5] = Math.round(Math.abs(pitch) * 60); }); if (cut) { wire(m, 1, filt, 0, 1); put(filt, 8, cut); } r.mapped.push('LFO 1');
  }
  if (c.lfo?.[1] && (c.pitch?.lfo2 || f.lfo2 || c.amp?.lfo2)) r.dropped.push('LFO 2'); if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  for (const [k, on] of [['Ring modulation', c.mix?.ring], ['Cross modulation', c.mix?.crossMod], ['Effects', Object.values(c.effects || {}).some((e) => e?.level > 0)], ['Velocity', Object.keys(c.velocity?.depths || {}).length], ['Arpeggiator', c.arp?.on]]) if (on) r.dropped.push(k);
  return { data: D.pack(p), report: tidy(r) };
}
