// Yamaha TG500 voices, drum sets, performances and multis <-> the shared model (core/mainlib/common.js).
//
// A voice is one ROM wave with a filter, three envelopes and an LFO; several oscillators need a performance of several voices,
// so of another instrument's sound only the first (the loudest) oscillator stays.
//
// The SY85 has the same voices without the second wave bank, and other memories: yamaha-sy85-translate.js passes its own (`set`, `unit`).
//
// Assumptions: rates run evenly from slow (0) to fast (63), levels and depths are taken as fractions.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { EFFECTS, WAVES, PRESET_VOICES, PRESET_DRUMS, PRESET_PERFORMANCES } from './yamaha-tg500-data.js';
import * as F from './yamaha-tg500-format.js';

const FAMILY = 'yamaha-tg500', SAW = 220;
const PLAIN = { 219: 'noise', 220: 'saw', 224: 'square', 243: 'triangle', 244: 'sine' };
/** The waves a unit has: the banks of WAVES up to `banks`. */
export function waveSet(banks) {
  const all = WAVES.slice(0, banks).flatMap((w, bank) => w.map((name, i) => ({ bank, no: i + 1, name })));
  return { all, banks, names: all.map((w) => w.name), feats: optionFeatures('osc-wave', all.map((w, i) => [i, w.name]), FAMILY).map((f) => ({ ...f, id: all[f.value].bank === 0 ? PLAIN[all[f.value].no] ?? null : null })) };
}
const BOTH = waveSet(2), known = (set, ...bytes) => bytes.every((b) => (b & 3) > 1 || (b & 3) < set.banks);
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sine', 'sample-hold'];
const LFO_FROM = { triangle: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, sine: 4, 'sample-hold': 5, random: 5, 'sample-glide': 5 };
const u = (v, max) => Math.max(0, Math.min(1, v / max));
const nib = (b) => ((b & 8) ? -(b & 7) : b & 7) / 7;
const toNib = (x) => { const v = clamp((x ?? 0) * 7, -7, 7); return v < 0 ? 8 | -v : v; };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// ------------------------------------------------------------------ effects
const KIND = [[/Rev|ER|Early|Hall|Room|Plate|Gate|Stage/, 'reverb'], [/Dly|Echo/, 'delay'], [/Flg|Flanger/, 'flanger'], [/Cho|Sym/, 'chorus'], [/Pha/, 'phaser'], [/Dist/, 'distortion'], [/Pit/, 'pitch'], [/Pan|Rotary/, 'rotary'], [/EQ/, 'eq'], [/Exc/, 'exciter'], [/Ring/, 'ring'], [/Wah/, 'wah']];
function effectsOf(d, send = 1) {
  const out = {};
  if (!d[1]) return out;
  const level = Math.max(d[0x27], d[0x28]) / 100 * send;
  if (level > 0) for (const t of [d[2], d[3]]) for (const word of (EFFECTS[t]?.[0] ?? '').split(/ → | & /)) {
    const kind = t && KIND.find(([re]) => re.test(word))?.[1], slot = kind === 'reverb' || kind === 'delay' ? kind : 'modulation';
    if (kind && !out[slot]) out[slot] = { type: slot === kind ? EFFECTS[t][0] : kind, level };
  }
  return out;
}
const TYPE = { reverb: 1, delay: 17, chorus: 25, flanger: 24, phaser: 27, distortion: 39, overdrive: 39, pitch: 20, rotary: 28, exciter: 23, ring: 29, wah: 30, eq: 50 };
function putEffects(fx, d, r) {
  const want = Object.entries(fx || {}).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0).map(([slot, e]) => ({ name: String(e.type || slot), level: e.level ?? 0.5, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type || '') || 'chorus' }));
  if (!want.length) { d[1] = 0; return; }
  const types = [];
  for (const w of want) {
    const own = EFFECTS.findIndex(([n], i) => i && norm(n) === norm(w.name)), n = w.name.toUpperCase();
    const t = own > 0 ? own : w.kind === 'reverb' ? (/ROOM/.test(n) ? 3 : /STAGE/.test(n) ? 6 : /PLATE/.test(n) ? 8 : /GATE/.test(n) ? 15 : /EARLY/.test(n) ? 13 : 1) : TYPE[w.kind];
    if (types.includes(t)) continue;
    if (!t || types.length === 2) { r.dropped.push(`Effect ${w.name}`); continue; }
    if (own > 0) r.mapped.push(`Effect ${EFFECTS[t][0]}`); else r.approximated.push(`Effect ${w.name} → ${EFFECTS[t][0]}`);
    types.push(t);
  }
  d[1] = types.length ? 2 : 0; d[2] = types[0] ?? 0; d[3] = types[1] ?? 0;
  F.effectStart(d, 0); F.effectStart(d, 1);
  d[0x27] = d[0x28] = clamp(Math.max(...want.map((w) => w.level)) * 100, 1, 100);
}

const exact = (key, d, family = FAMILY) => { const unnamed = Uint8Array.from(d); unnamed.fill(0, F.NAME_AT, F.NAME_AT + F.NAME_LEN); return { family, model: family, [key]: toBase64(d), match: hashBytes(unnamed) }; };
function keep(c, key, d, r, fits = () => true, family = FAMILY) {
  if (c.extra?.family !== family || !c.extra[key]) return false;
  const own = fromBase64(c.extra[key]).subarray(0, d.length);
  if (!fits(own)) return false;
  d.set(own);
  r.mapped.push(`all ${d.length} bytes (the same family)`);
  return true;
}
const waveName = (bank, no) => (bank < 2 ? WAVES[bank][no - 1] ?? String(no) : F.waveText(bank, no));
const waveId = (bank, no) => (bank === 0 && PLAIN[no]) || `rom:${waveName(bank, no)}`;

// ------------------------------------------------------------------ voices
export function voiceToCommon(d) {
  const type = d[0x84] & 7, through = !type, hold = !!(d[0x72] & 64), falls = d[0x76] > 0, moved = !(d[0x84] & 32); // Rate 4 runs from Level 3 down to nothing while the key is held
  const lv = [0x92, 0x93, 0x94, 0x95, 0x96].map((i) => d[i] - 64), top = Math.max(...lv.map(Math.abs), 1), peak = lv.slice(1).reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0);
  const vel = d[0x86] & 64 ? -(d[0x86] & 63) : d[0x86] & 63;
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: 'poly', bendUp: d[0x4d] & 15, bendDown: d[0x4d] & 15 },
    osc: [{ wave: waveId(d[0x57] & 3, d[0x58]), coarse: d[0x59] & 128 ? 0 : d[0x59] - 64, fine: 0, level: 1 }],
    pitch: { lfo1: u(d[0x6a], 127) },
    filter: { type: { 2: 'hpf', 3: 'bpf' }[type] ?? 'lpf', slope: type === 1 ? 24 : 12, cutoff: through ? 1 : u(d[0x8b], 127), resonance: type === 1 ? u(d[0x85], 99) : 0, envDepth: through || !moved ? 0 : peak / 64, lfo1: through ? 0 : u(d[0x6c], 127),
      env: { attack: 1 - d[0x8c] / 63, decay: 1 - d[0x8d] / 63, sustain: u(Math.abs(lv[4]), top), release: 1 - d[0x90] / 63 } },
    amp: { level: u(d[0x55], 127), lfo1: u(d[0x6b], 127), pan: 'off',
      env: { attack: hold ? 0 : 1 - d[0x73] / 63, decay: 1 - d[falls && d[0x78] === 63 && d[0x79] === 63 ? 0x76 : 0x74] / 63, sustain: falls ? 0 : u(d[0x79], 63), release: 1 - d[0x77] / 63 } },
    lfo: [{ wave: LFO[d[0x6d]] ?? 'triangle', rate: u(d[0x68], 99), fade: u(d[0x69], 99) }],
    effects: effectsOf(d, u(d[0x56], 127)),
    velocity: { on: (d[0x82] & 7) !== 0, depths: { amp: nib(d[0x82]), cutoff: vel / 63 } },
    extra: exact('voice', d),
  };
}

export const voiceFrom = (set) => (c, base) => {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  const { all: ALL, names: NAMES, feats } = set;
  if (keep(c, 'voice', d, r, (x) => known(set, x[0x57]))) return { data: d, report: r, choices };
  const on = (c.osc || []).filter((o) => o && o.on !== false), bal = c.mix?.balance ?? 0, levelOf = (o, i) => o.level ?? (i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
  const o = on.map((x, i) => [x, levelOf(x, i)]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? { wave: 'saw' }, a = c.amp || {}, f = c.filter || {}, v = c.voice || {}, ph = c.pitch || {}, lfo = c.lfo?.[0];
  if (on.length > 1) r.dropped.push(`${on.length - 1} oscillator(s): a voice has one wave (a performance joins four voices)`);
  const rate = (t) => clamp((1 - (t ?? 0)) * 63, 0, 63), put = (i) => { const w = ALL[i] ?? { bank: 0, no: SAW }; d[0x57] = w.bank; d[0x58] = w.no; };
  const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, NAMES) : -1;
  if (near >= 0 && norm(NAMES[near]) === norm(name)) { put(near); r.mapped.push('Wave'); }
  else { const all = near >= 0 ? feats.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : feats; put(Number(placeFeatureReported(r, choices, 'Wave', 'osc-wave', id, all, near >= 0 ? all.find((x) => x.value === near).id : 'saw', { apply: (x, w) => { const q = ALL[Number(w ?? SAW - 1)]; x[0x57] = (x[0x57] & ~3) | q.bank; x[0x58] = q.no; } }) ?? SAW - 1)); }
  const shift = typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0;
  d[0x59] = 64 + clamp(shift, -64, 63);
  if (typeof o.coarse === 'string') r.approximated.push(`Range ${o.coarse} → two octaves`);
  if (Math.round(o.fine ?? 0)) r.dropped.push('Fine tune');
  if (a.env) { const x = a.env, s = clamp((x.sustain ?? 1) * 63, 0, 63); d[0x72] &= 63; d.set([rate(x.attack), rate(x.decay), 63, 0, rate(x.release), s, s], 0x73); r.mapped.push('Amplitude envelope'); }
  const depth = c.velocity?.depths;
  if (typeof depth?.amp === 'number') d[0x82] = (d[0x82] & 0xf0) | toNib(depth.amp);
  if (typeof depth?.cutoff === 'number') { const x = clamp(depth.cutoff * 63, -63, 63); d[0x86] = x < 0 ? 64 | -x : x; }
  if (c.filter) {
    const type = { hpf: 2, bpf: 3 }[f.type] ?? ((f.slope ?? 12) >= 24 ? 1 : 5), e = f.env || {}, dep = clamp((f.envDepth ?? 0) * 63, -63, 63), sus = clamp(dep * (e.sustain ?? 0), -63, 63);
    d[0x84] = (d[0x84] & 0x18) | type | (f.lfo1 && !dep ? 32 : 0); d[0x8b] = clamp((f.cutoff ?? 1) * 127, 0, 127); d[0x85] = clamp((f.resonance ?? 0) * 99, 0, 99);
    if (type !== 1 && (f.resonance ?? 0) > 0.05) r.dropped.push('Resonance (only the 24 dB low pass has it)');
    d.set([rate(e.attack), rate(e.decay), 63, 63, rate(e.release), 63, 64, 64 + dep, 64 + sus, 64 + sus, 64 + sus, 64, 64], 0x8c);
    if (f.lfo1) d[0x6c] = clamp(Math.abs(f.lfo1) * 127, 0, 127);
    r.mapped.push('Filter cutoff');
    if (f.envDepth) r.mapped.push('Filter envelope');
    if (f.keyTrack) r.dropped.push('Filter key tracking (set it with the filter\'s level scaling)');
    if (f.type && !['lpf', 'hpf', 'bpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`);
  }
  if (lfo) { d[0x6d] = LFO_FROM[lfo.wave] ?? 0; d[0x68] = clamp((lfo.rate ?? 0.5) * 99, 0, 99); d[0x69] = clamp((lfo.fade ?? 0) * 99, 0, 99); r.mapped.push('LFO'); if (lfo.wave && LFO_FROM[lfo.wave] === undefined) r.approximated.push(`LFO ${lfo.wave} → triangle`); }
  if (ph.lfo1) { d[0x6a] = clamp(Math.abs(ph.lfo1) * 127, 0, 127); r.mapped.push('Pitch LFO depth'); }
  if (a.lfo1) { d[0x6b] = clamp(Math.abs(a.lfo1) * 127, 0, 127); r.mapped.push('Amplitude LFO depth'); }
  if (ph.envDepth) { d.set([rate(ph.env?.attack), rate(ph.env?.decay), 63, 63, 64, 64 + clamp(ph.envDepth * 63, -63, 63), 64, 64, 64], 0x5c); r.approximated.push('Pitch envelope'); }
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (v.bendUp !== undefined || v.bendDown !== undefined) { d[0x4d] = (d[0x4d] & 0xf0) | clamp(Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)), 0, 12); r.mapped.push('Pitch bend range'); }
  if (a.level !== undefined) d[0x55] = clamp(a.level * 127, 0, 127);
  if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode} (voices are polyphonic)`);
  if (v.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (o.sync) r.dropped.push('Oscillator sync');
  if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  putEffects(c.effects, d, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r), choices };
};
export const voiceFromCommon = voiceFrom(BOTH);

// ------------------------------------------------------------------ drum sets
export function drumToCommon(d) {
  const notes = Array.from({ length: F.KEYS }, (_, i) => i).filter((i) => d[F.keyAt(i) + 2]).map((i) => {
    const k = F.keyAt(i), name = waveName(d[k] & 3, d[k + 1]);
    return { note: F.FIRST_KEY + i, wave: `rom:${name}`, name, coarse: d[k + 4] - 64, level: u(d[k + 2], 127), pan: (d[k + 5] - 32) / 31 };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: effectsOf(d), extra: exact('drum', d) };
}
// what a drum of another instrument is, by its name, then by the General MIDI note: waves of preset bank 1
const DRUM = [[/open.*(hh|hat)|(hh|hat).*op/i, 171], [/ped.*(hh|hat)|(hh|hat).*ped/i, 172], [/hat|\bhh/i, 175], [/crash|splash|china/i, 176], [/ride.*bell/i, 178], [/ride|cymb/i, 177], [/side|rim|stick/i, 168], [/clap/i, 193], [/cow/i, 196], [/cabasa/i, 188], [/shak|marac/i, 197], [/tamb/i, 198], [/timbal/i, 201], [/conga/i, 189], [/bongo/i, 187], [/agogo/i, 186], [/clave/i, 194], [/triang/i, 203], [/whistle/i, 204], [/tom/i, 169], [/snare|\bsd|\bsn/i, 159], [/kick|bass ?dr|\bbd/i, 151]];
const GM = { 36: 151, 37: 168, 38: 159, 39: 193, 40: 160, 41: 169, 42: 175, 43: 169, 44: 172, 45: 170, 46: 171, 47: 170, 48: 170, 49: 176, 50: 170, 51: 177, 52: 176, 53: 178, 54: 198, 55: 176, 56: 196, 57: 176, 59: 177, 60: 187, 61: 187, 62: 190, 63: 190, 64: 189, 65: 201, 66: 201, 67: 186, 69: 188, 70: 197, 71: 204, 72: 204, 75: 194, 76: 200, 77: 200, 80: 203, 81: 203 };
export const drumFrom = (set) => (c, base) => {
  const d = Uint8Array.from(base), r = emptyReport();
  const ALL = set.all;
  if (keep(c, 'drum', d, r, (x) => known(set, ...Array.from({ length: F.KEYS }, (_, i) => x[F.keyAt(i)])))) return { data: d, report: r };
  for (let i = 0; i < F.KEYS; i++) d.set([8, 151, 0, 64, 64, 32, 63, 40, 0, 0x60], F.keyAt(i));
  let out = 0, off = 0;
  for (const n of c.notes || []) {
    const i = n.note - F.FIRST_KEY, text = String(n.name || n.label || String(n.wave ?? '').replace(/^rom:/, ''));
    if (!(i >= 0 && i < F.KEYS)) { out++; continue; }
    const same = ALL.find((w) => norm(w.name) === norm(text)), no = DRUM.find(([re]) => re.test(text))?.[1] ?? GM[n.note], wave = same ?? (no && { bank: 0, no, name: WAVES[0][no - 1] });
    if (!wave) { off++; continue; }
    if (!same) r.approximated.push(`${F.noteName(n.note)} ${text} → ${wave.name}`);
    d.set([8 | wave.bank, wave.no, clamp((n.level ?? 0.85) * 127, 0, 127), 64, 64 + clamp(same ? n.coarse ?? 0 : 0, -48, 36), 32 + clamp((n.pan ?? 0) * 31, -31, 31)], F.keyAt(i));
  }
  r.mapped.push('Keys: wave, volume, pan');
  if (out) r.dropped.push(`${out} note(s) outside C1 - C5`);
  if (off) r.dropped.push(`${off} instrument(s) with no wave like it`);
  putEffects(c.effects, d, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
};
export const drumFromCommon = drumFrom(BOTH);

// ------------------------------------------------------------------ performances and multis
const at4 = (list, code) => list.findIndex((b) => b[2] === code);
const presetName = (kind, bank, no) => (kind === 'performance' ? PRESET_PERFORMANCES[bank - 1]?.[no] : no === F.DRUM_NO ? PRESET_DRUMS[bank - 2] : PRESET_VOICES[bank - 2]?.[no]);
const VOICES = PRESET_VOICES.flat();
/** A unit's own: the family of its performances and multis, its memories, the names of its presets, the sound of a drum part, a part's switches. */
export const TG500 = { family: FAMILY, voices: F.BANKS, performances: F.PERFORMANCE_BANKS, presetName, named: voiceNamed, drums: { bank: 10, no: F.DRUM_NO }, switches: 0 }; // the General MIDI drum set of Preset 3
export const performanceTo = (unit) => (d) => {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'layer', name: F.nameOf(d),
    parts: [0, 1, 2, 3].map((n) => {
      const p = d.subarray(F.layerAt(n), F.layerAt(n) + F.LAYER_SIZE), bank = Math.max(0, at4(unit.voices, p[0] & 15)), no = p[1] & 63, name = unit.presetName('voice', bank, no);
      return { on: !!(p[1] & 128), channel: 0, program: no, bank: unit.voices[bank][0], ...(name ? { name } : {}), level: u(p[2], 127), transpose: p[4] - 64, fine: 0, pan: (p[5] - 32) / 31, low: p[9], high: p[10], velLow: p[11], velHigh: p[12] };
    }),
    effects: effectsOf(d), extra: exact('performance', d, unit.family),
  };
};
export const performanceToCommon = performanceTo(TG500);
const partsOf = (c) => (c.parts || []).filter((p) => p && p.on !== false);
/** A preset voice by its name: { bank bits, number } or null. */
function voiceNamed(name, r) {
  const v = name ? nearestName(name, VOICES) : -1;
  if (v < 0) return null;
  if (norm(VOICES[v]) !== norm(name)) r.approximated.push(`${name} → ${VOICES[v]}`);
  return { bank: F.BANKS[2 + Math.floor(v / 63)][2], no: v % 63 };
}
export const performanceFrom = (unit) => (c, base) => {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'performance', d, r, undefined, unit.family)) return { data: d, report: r };
  const parts = partsOf(c);
  if (parts.length > 4) r.dropped.push(`${parts.length - 4} part(s) beyond four layers`);
  let other = 0;
  for (let n = 0; n < 4; n++) {
    const k = F.layerAt(n), p = parts[n];
    if (!p) { d[k + 1] = 0; continue; }
    const v = unit.named(p.name, r);
    if (!v) other++;
    d.set([v?.bank ?? 0, 128 | (v?.no ?? 0), clamp((p.level ?? 1) * 127, 0, 127), 0x30, 64 + clamp(p.transpose ?? 0, -63, 63), 32 + clamp((typeof p.pan === 'number' ? p.pan : 0) * 31, -31, 31)], k);
    d.set([clamp(p.low ?? 0, 0, 127), clamp(p.high ?? 127, 0, 127), clamp(p.velLow ?? 1, 1, 127), clamp(p.velHigh ?? 127, 1, 127)], k + 9);
  }
  if (parts.length) r.mapped.push('Layers: on, volume, note shift, pan, key and velocity range');
  if (other) r.approximated.push(`${other} layer voice(s) left to choose`);
  if (new Set(parts.map((p) => p.channel ?? 0)).size > 1) r.approximated.push('Parts on several channels → layers on one');
  putEffects(c.effects, d, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
};
export const performanceFromCommon = performanceFrom(TG500);
export const multiTo = (unit) => (d) => {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: F.nameOf(d),
    parts: Array.from({ length: 16 }, (_, n) => {
      const p = d.subarray(F.partAt(n), F.partAt(n) + 8), voice = !!(p[1] & 64), list = voice ? unit.voices : unit.performances, bank = Math.max(0, at4(list, p[0] & 15)), no = p[1] & 63, name = unit.presetName(voice ? 'voice' : 'performance', bank, no);
      return { on: !!(p[1] & 128), channel: n, program: no, bank: `${voice ? '' : 'Performance '}${list[bank][0]}`, ...(name ? { name } : {}), level: u(p[2], 127), transpose: p[4] - 64, fine: 0, ...(p[5] < 64 ? { pan: (p[5] - 32) / 31 } : {}), ...(voice && no === F.DRUM_NO ? { rhythm: true } : {}) };
    }),
    effects: effectsOf(d), extra: exact('multi', d, unit.family),
  };
};
export const multiToCommon = multiTo(TG500);
export const multiFrom = (unit) => (c, base) => {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'multi', d, r, undefined, unit.family)) return { data: d, report: r };
  const parts = partsOf(c), at = new Array(16).fill(null);
  let moved = 0, other = 0;
  for (const p of parts) {
    const own = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16, n = own && !at[p.channel] ? p.channel : at.indexOf(null);
    if (n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (own && n !== p.channel) moved++;
    at[n] = p;
  }
  at.forEach((p, n) => {
    const to = F.partAt(n);
    if (!p) { d[to] = 0; d[to + 1] = 0; return; }
    const v = p.rhythm ? unit.drums : unit.named(p.name, r);
    if (!v) other++;
    d.set([v?.bank ?? 0, 0xc0 | (v?.no ?? 0), clamp((p.level ?? 1) * 127, 0, 127), 64, 64 + clamp(p.transpose ?? 0, -63, 63), typeof p.pan === 'number' ? 32 + clamp(p.pan * 31, -31, 31) : 64, unit.switches, 50], to);
  });
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) r.mapped.push('Parts: on, volume, note shift, pan');
  if (other) r.approximated.push(`${other} part sound(s) left to choose`);
  if (parts.some((p) => Math.round(p.fine ?? 0))) r.dropped.push('Part fine tune');
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (c.tempo) r.dropped.push('Tempo and arpeggio');
  putEffects(c.effects, d, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
};
export const multiFromCommon = multiFrom(TG500);
