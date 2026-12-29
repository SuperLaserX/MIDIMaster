// Nord Modular G2 patches <-> the shared synth model (core/mainlib/common.js). A patch is any circuit, so reading one is a
// guess: the outputs are followed back to their filter, oscillators and envelopes, and what was left out is said.
// Writing one builds a plain subtractive patch. A G2 patch comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { chainOf } from '../../core/ui/patchbay/graph.js';
import { MODULES } from './clavia-g2-modules.js';
import * as F from './clavia-g2-format.js';
import * as D from './clavia-g2-data.js';
import { rates } from './clavia-g2-kit.js';

const FAMILY = 'clavia-nord-modular-g2', num = (v) => typeof v === 'number' && Number.isFinite(v), last = (type) => MODULES[type].params.length;
const WAVE4 = ['sine', 'triangle', 'saw', 'square', 'supersaw'], WAVE6 = ['sine', 'triangle', 'saw', 'square', 'pulse', 'pulse'];
// oscillators: [the place of the waveform, its names]
const OSCS = { 7: [8, WAVE4], 97: [4, WAVE6], 8: [null, 'sine'], 9: [last(9), WAVE6], 96: [last(96), WAVE6], 164: [null, 'saw'], 163: [9, WAVE6], 31: [null, 'noise'], 106: [null, 'noise'], 13: [null, 'pluck'], 183: [null, 'sine'], 196: [null, 'sine'], 58: [null, 'sine'], 180: [null, 'sine'] };
// filters: [cutoff, resonance, key tracking, depth of the first modulation]
const FILTERS = { 51: [0, 4, 2, 1], 92: [0, 3, 2, 1], 49: [0, 4, 2, 1] }, ENVS = { 20: [1, 2, 3, 4], 23: [0, 1, 2, 3] };
const LFOS = { 26: [0, 4, 7], 190: [0, 4, 2], 24: [0, last(24), 3], 25: [0, 11, 1] }, LFO_WAVES = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-hold', 'sample-hold', 'sample-hold'];
const OUTS = [3, 4], G = { volume: 1, glide: 2, bend: 3, arp: 5, octave: 6 };

export function toCommon(data) {
  const p = D.unpackPatch(data), A = p.areas[F.VOICE].modules.length ? p.areas[F.VOICE] : p.areas[F.FX], by = new Map(A.modules.map((m) => [m.index, m])), set = (g) => p.settings[g][p.head.variation] || p.settings[g][0];
  const source = (m, pin) => { const s = chainOf(A, { module: m.index, out: 0, pin }).source; return s && by.get(s.module); };
  const start = A.modules.filter((m) => OUTS.includes(m.type)), seen = new Set(), found = [], todo = start.map((m) => [m, 'audio']);
  while (todo.length) { const [m, kind] = todo.shift(); if (!m || seen.has(m.index)) continue; seen.add(m.index); found.push(m); MODULES[m.type].ins.forEach((c, pin) => { const s = source(m, pin); if (s) { if (c.kind === 'audio' || kind !== 'audio') todo.unshift([s, c.kind]); else todo.push([s, c.kind]); } }); }
  const filter = found.find((m) => FILTERS[m.type]), oscs = found.filter((m) => m.type in OSCS).slice(0, 4), envs = found.filter((m) => ENVS[m.type]);
  const fed = filter && envs.find((e) => MODULES[filter.type].ins.some((c, i) => c.name === 'Pitch mod' && source(filter, i) === e)), amp = envs.find((e) => e !== fed) || envs[0];
  const env = (m) => { const [a, d, s, r] = ENVS[m.type].map((i) => unit(m.values[i])); return { attack: a, decay: d, sustain: s, release: r }; };
  const C = filter && FILTERS[filter.type], v = filter?.values, lfos = found.filter((m) => LFOS[m.type]).slice(0, 2), bend = set(G.bend), glide = set(G.glide), arp = set(G.arp), at = (m, name) => m.values[MODULES[m.type].params.findIndex((x) => x[0] === name)];
  return {
    model: COMMON_MODEL, kind: 'patch', name: p.name,
    voice: { mode: ['poly', 'mono', 'legato'][p.head.mono] || 'poly', portamento: { on: glide[0] > 0, time: unit(glide[1]) }, octave: set(G.octave)[0] - 2, bendUp: bend[0] ? bend[1] + 1 : 0, bendDown: bend[0] ? bend[1] + 1 : 0 },
    osc: oscs.map((m) => { const [i, w] = OSCS[m.type], fixed = i == null, pitched = MODULES[m.type].params[0]?.[0] === 'Coarse' && !(at(m, 'Tune mode') > 0); return { on: true, wave: fixed ? w : w[m.values[i]] || 'saw', ...(pitched ? { coarse: Math.max(-60, Math.min(60, m.values[0] - 64)), fine: Math.round((m.values[1] - 64) * 50 / 64) } : {}) }; }),
    ...(filter ? { filter: { type: filter.type === 51 ? ['lpf', 'bpf', 'hpf', 'notch'][v[8]] : 'lpf', slope: filter.type === 92 ? [12, 18, 24][v[4]] : [12, 24][v[5]], cutoff: unit(v[C[0]]), resonance: unit(v[C[1]]), keyTrack: v[C[2]] / 4, envDepth: fed ? unit(v[C[3]]) : 0, ...(fed ? { env: env(fed) } : {}) } } : {}),
    amp: { level: unit(set(G.volume)[0]), ...(amp ? { env: env(amp) } : {}) },
    lfo: lfos.map((m) => ({ wave: LFO_WAVES[m.values[LFOS[m.type][1]]] || 'sine', rate: unit(m.values[0]) })),
    ...(arp[0] ? { arp: { on: true } } : {}),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(data), patch: toBase64(data) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.patch) { const d = fromBase64(x.patch); if (hashBytes(d) === x.match) { r.mapped.push('Every setting (the same instrument)'); return { data: d, report: tidy(r) }; } }
  const p = F.emptyPatch((c.name || 'Init').slice(0, 16)), A = p.areas[F.VOICE], X = p.areas[F.FX], h = p.head, voices = base?.length > D.NAME ? D.unpackPatch(base).head.voices : 1;
  const add = (area, type, x0, y, name, set = {}) => { const m = F.newModule(type, area.modules.length + 1, x0, y, name); for (const [i, v] of Object.entries(set)) if (num(v)) m.values[i] = Math.max(0, Math.min(MODULES[type].params[i]?.[1] ?? 63, Math.round(v))); area.modules.push(m); return m; };
  const wire = (area, a, pin, b, to, fromOut = 1) => area.cables.push({ color: 0, from: a.index, fromPin: pin, fromOut, to: b.index, toPin: to }), all = (g, i, v) => { for (const row of p.settings[g]) row[i] = v; };
  const v = c.voice || {}, sounding = (c.osc || []).filter((o) => o.on !== false && (o.level ?? 1) > 0), list = sounding.slice(0, 4); if (sounding.length > 4) r.dropped.push(`${sounding.length - 4} oscillator(s) beyond four`);
  h.mono = { mono: 1, legato: 2 }[v.mode] ?? 0; h.voices = h.mono ? 1 : Math.max(8, voices); if (v.portamento) { all(G.glide, 0, v.portamento.on === false || !(v.portamento.time > 0) ? 0 : 1); all(G.glide, 1, fromUnit(v.portamento.time ?? 0)); }
  if (num(v.octave)) all(G.octave, 0, 2 + Math.max(-2, Math.min(2, Math.round(v.octave)))); if (num(v.bendUp)) { all(G.bend, 0, v.bendUp > 0 ? 1 : 0); all(G.bend, 1, Math.max(0, Math.min(23, Math.round(v.bendUp) - 1))); } if (num(c.amp?.level)) all(G.volume, 0, fromUnit(c.amp.level)); r.mapped.push('Voices, glide, bend, level');
  const mix = add(A, 19, 1, 0, 'Mixer'), filt = add(A, 51, 1, 2, 'Filter'), rowsAfter = (m) => m.y + MODULES[m.type].height, fEnv = add(A, 20, 1, rowsAfter(filt), 'Filter env'), aEnv = add(A, 20, 1, rowsAfter(fEnv), 'Amp env'), out = add(A, 4, 1, rowsAfter(aEnv), 'Output');
  let y = 0; const oscs = list.map((o, i) => {
    if (o.wave === 'noise') { const m = add(A, 31, 0, y, 'Noise'); y = rowsAfter(m); return m; } const known = { sine: 0, triangle: 1, saw: 2, square: 3, pulse: 3, supersaw: 4 }[o.wave];
    if (known == null) r.approximated.push(`Oscillator ${i + 1}: ${o.wave || 'unknown wave'} → sawtooth`); else r.mapped.push(`Oscillator ${i + 1} wave`);
    const m = add(A, 7, 0, y, `Osc ${i + 1}`, { 0: 64 + (num(o.coarse) ? o.coarse : 0), 1: 64 + (o.fine || 0) * 64 / 50, 6: num(o.pulseWidth) ? Math.abs(o.pulseWidth) * 127 : 0, 8: known ?? 2 }); y = rowsAfter(m); return m;
  });
  oscs.forEach((m, i) => { wire(A, m, 0, mix, i); mix.values[i] = Math.round((list[i].level ?? 1) * 100 / Math.max(1, Math.sqrt(list.length))); if (list[i].sync && i && oscs[0].type === 7 && m.type === 7) { wire(A, oscs[0], 0, m, 2); r.mapped.push(`Oscillator ${i + 1} sync`); } });
  if (c.mix && num(c.mix.balance) && list.length === 2) { mix.values[0] = Math.round(100 * Math.min(1, 1 - c.mix.balance)); mix.values[1] = Math.round(100 * Math.min(1, 1 + c.mix.balance)); r.mapped.push('Mix'); }
  const f = c.filter || {}, type = { lpf: 0, bpf: 1, hpf: 2, notch: 3 }; if (f.type && !(f.type in type)) r.approximated.push(`Filter type ${f.type} → low pass`); filt.values[8] = type[f.type] ?? 0; filt.values[5] = (f.slope ?? 24) >= 18 ? 1 : 0;
  const put = (m, i, u) => { if (num(u)) m.values[i] = fromUnit(Math.min(1, Math.abs(u))); }; put(filt, 0, f.cutoff ?? 1); put(filt, 4, f.resonance ?? 0); filt.values[2] = num(f.keyTrack) ? Math.round(Math.max(0, Math.min(1, f.keyTrack)) * 4) : 0; put(filt, 1, f.envDepth ?? 0); r.mapped.push('Filter');
  if ((f.envDepth ?? 0) < 0) { fEnv.values[5] = 1; r.mapped.push('Negative filter envelope'); }
  const env = (m, e, what) => { if (!e) return; ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => put(m, i + 1, e[k])); r.mapped.push(what); }; env(fEnv, f.env, 'Filter envelope'); env(aEnv, c.amp?.env, 'Amplifier envelope');
  wire(A, mix, 0, filt, 0); wire(A, filt, 0, aEnv, 0); wire(A, aEnv, 1, out, 0); wire(A, out, 0, out, 1, 0); wire(A, fEnv, 0, filt, 1);
  const lfo = (n, pitch, cut) => {
    const l = c.lfo?.[n]; if (!l || !(pitch || cut)) return; const m = add(A, 26, 0, y, `LFO ${n + 1}`, { 0: fromUnit(l.rate ?? 0.5), 4: { sine: 0, triangle: 1, saw: 2, square: 3, 'sample-hold': 4 }[l.wave] ?? 0 }); y = rowsAfter(m);
    if (pitch) oscs.forEach((o) => { if (o.type !== 7) return; wire(A, m, 0, o, 1); o.values[3] = Math.round(Math.abs(pitch) * 60); }); if (cut) { const amt = add(A, 195, 0, y, `LFO ${n + 1} depth`, { 0: fromUnit(Math.min(1, Math.abs(cut))) }); y = rowsAfter(amt); r.approximated.push(`LFO ${n + 1} to the filter → its FM input`); wire(A, m, 0, amt, 0); wire(A, amt, 0, filt, 3); filt.values[7] = 64; } r.mapped.push(`LFO ${n + 1}`);
  };
  lfo(0, c.pitch?.lfo1, f.lfo1); if (c.lfo?.[1] && (c.pitch?.lfo2 || f.lfo2)) { if (c.pitch?.lfo1 || f.lfo1) r.dropped.push('LFO 2'); else lfo(1, c.pitch?.lfo2, f.lfo2); } if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  const e = c.effects || {}, mod = e.modulation?.level > 0, del = e.delay?.level > 0, rev = e.reverb?.level > 0;
  if (mod || del || rev) { // the voices go through the FX area
    out.values[0] = 2; let last0 = add(X, 127, 0, 0, 'Voices in'), pins = [0, 1], row = 2; const chain = (t, name, set, ins, outs) => { const m = add(X, t, 0, row, name, set); row = rowsAfter(m); ins.forEach((i) => wire(X, last0, pins[Math.min(i, pins.length - 1)], m, i)); last0 = m; pins = outs; return m; };
    if (mod) { chain(94, 'Chorus', { 1: fromUnit(e.modulation.level) }, [0], [0, 1]); (/chorus/i.test(e.modulation.type || 'chorus') ? r.mapped : r.approximated).push('Chorus'); } if (del) { chain(176, 'Delay', { 0: fromUnit(e.delay.time ?? 0.5), 1: fromUnit(e.delay.feedback ?? 0.4), 3: fromUnit(e.delay.level) / 2 }, [0], [0]); r.approximated.push('Delay time'); } if (rev) { chain(12, 'Reverb', { 0: fromUnit(e.reverb.time ?? 0.5), 2: fromUnit(e.reverb.level) }, [0, 1], [0, 1]); r.mapped.push('Reverb'); }
    chain(4, 'FX output', {}, [0, 1], []);
  }
  if (c.arp?.on) { all(G.arp, 0, 1); r.approximated.push('Arpeggiator: on, with the G2\'s own pattern'); }
  for (const [k, on] of [['Ring modulation', c.mix?.ring], ['Cross modulation', c.mix?.crossMod], ['Velocity', Object.keys(c.velocity?.depths || {}).length]]) if (on) r.dropped.push(k);
  for (const a of p.areas) { for (const m of a.modules) m.vars = m.vars.map(() => m.values.slice(0, m.vars[0].length)); rates(a); } return { data: D.packPatch(p), report: tidy(r) };
}
