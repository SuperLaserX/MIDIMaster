// Yamaha SY55 / TG55 voices, drum sets and multis <-> the shared model (core/mainlib/common.js).
//
// A voice is one, two or four elements, each a ROM wave with two filters, an amplitude and a pitch envelope and an LFO: the
// elements become the oscillators, the first of them gives the filter, the envelopes and the LFO. Both units keep the same bytes,
// so between them everything stays as it is (family "yamaha-sy55").
//
// Assumptions: rates run evenly from slow (0) to fast (63), levels are taken as fractions, a filter is 12 dB per octave (both 24).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { EFFECTS, WAVES, PRESET_VOICES } from './yamaha-sy55-data.js';
import * as F from './yamaha-sy55-format.js';

const FAMILY = 'yamaha-sy55', DEV = 'yamaha-sy55';
const PLAIN = { Saw: 'saw', 'Pulse 50': 'square', Tri: 'triangle', Noise: 'noise' };
const feats = optionFeatures('osc-wave', WAVES.map((w, i) => [i, w]), DEV).map((f) => ({ ...f, id: PLAIN[f.label] ?? null }));
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sine', 'sample-hold'];
const LFO_FROM = { triangle: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, sine: 4, 'sample-hold': 5, random: 5, 'sample-glide': 5 };
const kindOf = (t) => (t <= 8 ? 'reverb' : t <= 11 || t === 14 ? 'delay' : t <= 13 ? 'chorus' : t <= 21 ? 'reverb' : t <= 24 ? 'reverb+delay' : t === 25 || t === 28 ? 'eq' : t <= 30 ? 'delay' : t === 31 ? 'distortion+reverb' : t <= 33 ? 'distortion+delay' : 'distortion');
const slotOf = (k) => (k === 'reverb' || k === 'delay' ? k : 'modulation');
const u = (v, max) => Math.max(0, Math.min(1, v / max));
const signed = (b, max = 7) => ((b & 8) ? -(b & 7) : b & 7) / max;
const seven = (x) => { const v = clamp((x ?? 0) * 7, -7, 7); return v < 0 ? 8 | -v : v; };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function effectOf(d, send = 1) {
  const level = u(d[F.EFFECT + 1], 100) * send, out = {};
  if (level > 0) for (const k of kindOf(d[F.EFFECT]).split('+')) out[slotOf(k)] = { type: EFFECTS[d[F.EFFECT] - 1]?.[0] ?? '', level };
  return out;
}
/** The effect of another sound put into d; false: none. */
function putEffect(fx, d, r) {
  const want = Object.entries(fx || {}).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0 && (e.type || true)).map(([slot, e]) => ({ name: e.type || slot, level: e.level ?? 0.5, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type || '') || 'chorus' }));
  if (!want.length) { d[F.EFFECT + 1] = 0; return false; }
  let type = EFFECTS.findIndex(([n]) => want.some((w) => norm(w.name) === norm(n))) + 1;
  if (type) r.mapped.push(`Effect ${EFFECTS[type - 1][0]}`);
  else {
    const has = (k) => want.find((w) => w.kind === k), dist = has('distortion') || has('overdrive'), rev = has('reverb'), dly = has('delay'), cho = has('chorus') || has('flanger'), eq = has('eq');
    const n = String(rev?.name ?? '').toUpperCase(), used = dist ? [dist, rev ?? dly] : rev ? [rev, dly] : [dly ?? cho ?? eq];
    type = dist ? (rev ? 31 : dly ? 32 : 34) : rev ? (dly ? 22 : /ROOM/.test(n) ? 2 : /PLATE/.test(n) ? 3 : /GATE/.test(n) ? 17 : /EARLY/.test(n) ? 16 : /STAGE/.test(n) ? 6 : 1) : dly ? (/PING|PAN|CROSS/i.test(dly.name) ? 14 : 9) : cho ? 13 : eq ? 25 : 0;
    for (const w of want) if (!type || !used.includes(w)) r.dropped.push(`Effect ${w.name}`);
    if (!type) { d[F.EFFECT + 1] = 0; return false; }
    r.approximated.push(`Effect ${used.filter(Boolean).map((w) => w.name).join(' + ')} → ${EFFECTS[type - 1][0]}`);
  }
  d[F.EFFECT] = type; d[F.EFFECT + 1] = 100;
  F.effectStart(d);
  return Math.max(...want.map((w) => w.level));
}

const exact = (key, d, unnamed) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(unnamed) });
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  d.set(fromBase64(c.extra[key]).subarray(0, d.length));
  r.mapped.push(`all ${d.length} bytes (the same family)`);
  return true;
}
const waveId = (bank, w) => (bank ? `rom:Card ${w + 1}` : PLAIN[WAVES[w]] ?? `rom:${WAVES[w] ?? w + 1}`);

// ------------------------------------------------------------------ voices
export function voiceToCommon(d) {
  const n = F.elements(d), at = F.elAt(0), a = at + 0x4f, f = at + 0x1a, hold = d[a];
  const falls = d[a + 4] > 0; // Rate 4 runs from Level 3 down to nothing while the key is held
  const top = Math.max(...Array.from({ length: 5 }, (_, i) => Math.abs(d[f + 9 + i] - 64)), 1), peak = [1, 2, 3, 4].map((i) => d[f + 9 + i] - 64).reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0);
  const osc = Array.from({ length: n }, (_, e) => { const m = F.mixAt(e), o = F.elAt(e); return { wave: waveId(d[o], d[o + 1]), coarse: d[m + 2] - 64, fine: 0, level: u(d[m], 127), pan: (d[m + 7] - 32) / 31 }; });
  const through = d[f] === 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: 'poly', bendUp: d[0x10], bendDown: d[0x10] }, osc,
    pitch: { lfo1: u(d[at + 0x14], 127) * (d[at + 5] / 7) },
    filter: { type: d[f] === 2 ? 'hpf' : 'lpf', slope: d[f] === 1 && d[f + 0x19] === 1 ? 24 : 12, cutoff: through ? 1 : u(d[f + 1], 127), resonance: through ? 0 : u(d[at + 0x4c], 99), envDepth: through || d[f + 2] === 1 ? 0 : peak / 64, lfo1: d[f + 2] === 1 ? u(d[at + 0x16], 127) : 0,
      env: { attack: 1 - d[f + 3] / 63, decay: 1 - d[f + 4] / 63, sustain: u(Math.abs(d[f + 0x0d] - 64), top), release: 1 - d[f + 7] / 63 } },
    amp: { level: u(d[0x22], 127), lfo1: u(d[at + 0x15], 127) * Math.abs(signed(d[at + 0x62])), pan: osc.every((o) => Math.abs(o.pan) < 0.02) ? 'off' : 'manual',
      env: { attack: hold ? 0 : 1 - d[a + 1] / 63, decay: 1 - d[a + (falls && d[a + 6] === 63 && d[a + 7] === 63 ? 4 : 2)] / 63, sustain: falls ? 0 : u(d[a + 7], 63), release: 1 - d[a + 5] / 63 } },
    lfo: [{ wave: LFO[d[at + 0x17]] ?? 'triangle', rate: u(d[at + 0x12], 99), fade: u(d[at + 0x13], 99) }],
    effects: effectOf(d, u(Math.max(...Array.from({ length: n }, (_, e) => d[F.mixAt(e) + 8])), 100)),
    velocity: { on: d[at + 0x60] !== 0, depths: { amp: signed(d[at + 0x60]), cutoff: signed(d[at + 0x4d]) } },
    extra: exact('voice', d, Uint8Array.from([d[0], ...d.subarray(0x0b)])),
  };
}

export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (keep(c, 'voice', d, r)) return { data: d, report: r, choices };
  const on = (c.osc || []).filter((o) => o && o.on !== false), list = on.slice(0, 4), a = c.amp || {}, f = c.filter || {}, v = c.voice || {}, ph = c.pitch || {}, lfo = c.lfo?.[0], bal = c.mix?.balance ?? 0;
  if (on.length > 4) r.dropped.push(`${on.length - 4} oscillator(s) beyond four elements`);
  if (!list.length) list.push({ wave: 'saw' });
  if (list.length === 3) r.approximated.push('Three oscillators → four elements, the fourth silent');
  d[F.MODE] = [5, 6, 7, 7][list.length - 1];
  const effect = putEffect(c.effects, d, r), rate = (t) => clamp((1 - (t ?? 0)) * 63, 0, 63);
  for (let e = 0; e < F.elements(d); e++) {
    F.elementInit(d, e);
    const o = list[e] ?? { ...list[0], level: 0 }, m = F.mixAt(e), at = F.elAt(e), what = `Element ${e + 1}`;
    if (list[e]) {
      const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, WAVES) : -1;
      if (near >= 0 && norm(WAVES[near]) === norm(name)) { d[at + 1] = near; r.mapped.push(`${what} wave`); }
      else { const all = near >= 0 ? feats.map((x, i) => (i === near ? { ...x, id: x.id ?? 'relative' } : x)) : feats; d[at + 1] = placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', id, all, near >= 0 ? all[near].id : 'saw', { apply: (x, w) => { x[at] = 0; x[at + 1] = Number(w ?? 38); } }) ?? 38; }
    }
    d[m] = clamp((o.level ?? (e === 0 ? Math.min(1, 1 - bal) : e === 1 ? Math.min(1, 1 + bal) : 1)) * 127, 0, 127);
    const shift = typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0;
    d[m + 2] = 64 + clamp(shift, -64, 63);
    if (typeof o.coarse === 'string') r.approximated.push(`${what} range ${o.coarse} → two octaves`);
    if (Math.round(o.fine ?? 0)) { const x = clamp(o.fine / 4, -7, 7); d[m + 1] = x < 0 ? 8 | -x : x; r.approximated.push('Fine tune → Detune (-7 to +7)'); }
    if (typeof o.pan === 'number') d[m + 7] = 32 + clamp(o.pan * 31, -31, 31);
    d[m + 8] = effect ? clamp(effect * 100, 1, 100) : 0;
    if (a.env) { const x = a.env, s = clamp((x.sustain ?? 1) * 63, 0, 63); d.set([0, rate(x.attack), rate(x.decay), 63, 0, rate(x.release), s, s], at + 0x4f); }
    if (c.velocity?.depths) { if (typeof c.velocity.depths.amp === 'number') d[at + 0x60] = seven(c.velocity.depths.amp); if (typeof c.velocity.depths.cutoff === 'number') d[at + 0x4d] = seven(c.velocity.depths.cutoff); }
    if (c.filter && f.type !== 'bpf') {
      const cut = clamp((f.cutoff ?? 1) * 127, 0, 127), depth = clamp((f.envDepth ?? 0) * 63, -63, 63), env = f.env || {}, sus = clamp(depth * (env.sustain ?? 0), -63, 63), steep = f.type !== 'hpf' && (f.slope ?? 12) >= 24, byLfo = f.lfo1 && !depth;
      for (const [k, q] of [[1, at + 0x1a], [2, at + 0x33]]) {
        if (k === 2 && !steep) continue;
        d.set([f.type === 'hpf' ? 2 : 1, f.type === 'hpf' ? Math.min(114, cut) : cut, byLfo ? 1 : 0, rate(env.attack), rate(env.decay), 63, 63, rate(env.release), 63, 64, 64 + depth, 64 + sus, 64 + sus, 64 + sus, 64, 64], q);
      }
      d[at + 0x4c] = clamp((f.resonance ?? 0) * 99, 0, 99);
      if (byLfo) d[at + 0x16] = clamp(Math.abs(f.lfo1) * 127, 0, 127);
    } else if (c.filter) { // a band pass: high pass, then low pass
      const cut = clamp((f.cutoff ?? 1) * 127, 0, 127);
      d[at + 0x1a] = 2; d[at + 0x1b] = Math.min(114, cut); d[at + 0x33] = 1; d[at + 0x34] = cut; d[at + 0x4c] = clamp((f.resonance ?? 0) * 99, 0, 99);
    }
    if (lfo) { d[at + 0x17] = LFO_FROM[lfo.wave] ?? 0; d[at + 0x12] = clamp((lfo.rate ?? 0.5) * 99, 0, 99); d[at + 0x13] = clamp((lfo.fade ?? 0) * 99, 0, 99); }
    if (ph.lfo1) { d[at + 5] = 7; d[at + 0x14] = clamp(Math.abs(ph.lfo1) * 127, 0, 127); }
    if (a.lfo1) { d[at + 0x62] = 7; d[at + 0x15] = clamp(Math.abs(a.lfo1) * 127, 0, 127); }
    if (ph.envDepth) { // from the depth back to the note
      d.set([rate(ph.env?.attack), rate(ph.env?.decay), 63, 63, 64, 64 + clamp(ph.envDepth * 63, -63, 63), 64, 64, 64], at + 6);
    }
  }
  r.mapped.push('Elements: level, note shift');
  if (a.env) r.mapped.push('Amplitude envelope');
  if (c.filter) { r.mapped.push('Filter cutoff, resonance'); if (f.type === 'bpf') r.approximated.push('Band pass → high pass and low pass'); if (f.envDepth) r.mapped.push('Filter envelope'); if (f.lfo1 && f.envDepth) r.dropped.push('Filter LFO (a filter follows its envelope or the LFO)'); if (f.keyTrack) r.dropped.push('Filter key tracking (set it with the filter\'s level scaling)'); if (f.type && !['lpf', 'hpf', 'bpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`); }
  if (lfo) { r.mapped.push('LFO'); if (lfo.wave && LFO_FROM[lfo.wave] === undefined) r.approximated.push(`LFO ${lfo.wave} → triangle`); }
  if (ph.lfo1) r.mapped.push('Pitch LFO depth');
  if (a.lfo1) r.mapped.push('Amplitude LFO depth');
  if (ph.envDepth) r.approximated.push('Pitch envelope');
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (v.bendUp !== undefined || v.bendDown !== undefined) { d[0x10] = clamp(Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)), 0, 12); r.mapped.push('Pitch bend range'); }
  if (a.level !== undefined) d[0x22] = clamp(a.level * 127, 0, 127);
  if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode} (voices are polyphonic)`);
  if (v.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (list.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (list.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ drum sets
const keyAt = (i) => F.KEY_AT + 8 * i;
export function drumToCommon(d) {
  const notes = Array.from({ length: F.KEYS }, (_, i) => i).filter((i) => d[keyAt(i)] & F.KEY_ON).map((i) => {
    const k = keyAt(i), name = d[k + 1] ? `Card ${d[k + 2] + 1}` : WAVES[d[k + 2]] ?? '';
    return { note: F.FIRST_KEY + i, wave: `rom:${name}`, name, coarse: d[k + 5] - 64, level: u(d[k + 3], 127), pan: (d[k + 6] - 32) / 31 };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: effectOf(d), extra: exact('drum', d, d.subarray(0x0b)) };
}
// what a drum of another instrument is, by its name, then by the General MIDI note
const DRUM = [[/open.*(hh|hat)|(hh|hat).*op/i, 68], [/hat|\bhh/i, 67], [/crash|splash|china/i, 69], [/ride|cymb/i, 70], [/rim|stick/i, 64], [/clap/i, 71], [/cow/i, 72], [/shak|cabasa|marac|tamb/i, 73], [/tom/i, 65], [/snare|\bsd|\bsn/i, 61], [/kick|bass ?dr|\bbd/i, 58]];
const GM = { 35: 59, 36: 58, 37: 64, 38: 61, 39: 71, 40: 62, 41: 66, 42: 67, 43: 66, 44: 67, 45: 65, 46: 68, 47: 65, 48: 65, 49: 69, 50: 65, 51: 70, 52: 69, 53: 70, 54: 73, 55: 69, 56: 72, 57: 69, 59: 70, 69: 73, 70: 73 };
export function drumFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'drum', d, r)) return { data: d, report: r };
  for (let i = 0; i < F.KEYS; i++) d.set([0, 0, 0, 110, 64, 64, 32, 20], keyAt(i));
  let out = 0, off = 0;
  for (const n of c.notes || []) {
    const i = n.note - F.FIRST_KEY, text = String(n.name || n.label || String(n.wave ?? '').replace(/^rom:/, ''));
    if (!(i >= 0 && i < F.KEYS)) { out++; continue; }
    const same = WAVES.findIndex((w) => norm(w) === norm(text)), wave = same >= 0 ? same : DRUM.find(([re]) => re.test(text))?.[1] ?? GM[n.note];
    if (wave === undefined) { off++; continue; }
    if (same < 0) r.approximated.push(`${F.noteName(n.note)} ${text} → ${WAVES[wave]}`);
    d.set([F.KEY_ON, 0, wave, clamp((n.level ?? 0.85) * 127, 0, 127), 64, 64 + clamp(same >= 0 ? n.coarse ?? 0 : 0, -48, 36), 32 + clamp((n.pan ?? 0) * 31, -31, 31), 20], keyAt(i));
  }
  r.mapped.push('Keys: wave, volume, pan');
  if (out) r.dropped.push(`${out} note(s) outside C1 - C6`);
  if (off) r.dropped.push(`${off} instrument(s) with no wave like it`);
  putEffect(c.effects, d, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ multis
export function multiToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: F.nameOf(d, 0),
    parts: Array.from({ length: 16 }, (_, n) => {
      const p = d.subarray(F.PART_AT + 9 * n, F.PART_AT + 9 * n + 9);
      return { on: !!(p[0] & 0x40), channel: n, program: p[2], bank: p[1] ? 'preset' : 'internal', ...(p[1] ? { name: PRESET_VOICES[p[2]] } : {}), level: u(p[3], 127), transpose: p[5] - 64, fine: 0, ...(p[6] ? { pan: (p[6] - 32) / 31 } : {}), ...(p[2] >= 62 ? { rhythm: true } : {}) };
    }),
    effects: d[0x0a] ? {} : effectOf(d), extra: exact('multi', d, d.subarray(0x0a)),
  };
}
export function multiFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'multi', d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter((p) => p && p.on !== false), at = new Array(16).fill(null);
  let moved = 0, other = 0;
  for (const p of parts) {
    const own = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16, n = own && !at[p.channel] ? p.channel : at.indexOf(null);
    if (n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (own && n !== p.channel) moved++;
    at[n] = p;
  }
  const effect = putEffect(c.effects, d, r);
  d[0x0a] = 0;
  at.forEach((p, n) => {
    const to = F.PART_AT + 9 * n;
    if (!p) { d[to] &= ~F.PART_ON; return; }
    const v = p.name ? nearestName(p.name, PRESET_VOICES) : -1;
    if (v < 0) other++; else if (norm(PRESET_VOICES[v]) !== norm(p.name)) r.approximated.push(`${p.name} → ${PRESET_VOICES[v]}`);
    d.set([0x40, v < 0 ? 0 : 1, v < 0 ? (p.rhythm ? 62 : 0) : v, clamp((p.level ?? 1) * 127, 0, 127), 64, 64 + clamp(p.transpose ?? 0, -64, 63), typeof p.pan === 'number' ? 32 + clamp(p.pan * 31, -31, 31) : 0, effect ? clamp(effect * 100, 1, 100) : 0, 0], to);
  });
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) r.mapped.push('Parts: on, volume, note shift, pan');
  if (other) r.approximated.push(`${other} part voice(s) left to choose`);
  if (parts.some((p) => Math.round(p.fine ?? 0))) r.dropped.push('Part fine tune');
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (c.tempo) r.dropped.push('Tempo and arpeggio');
  if (c.name) F.setName(d, c.name, 0);
  return { data: d, report: tidy(r) };
}
