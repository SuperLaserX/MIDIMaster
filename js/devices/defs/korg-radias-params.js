// Korg RADIAS: the settings of its programs, drum kits, templates and global data, from the tables of OS 2.00
// (korg-radias-data.js). Shared shapes: a timbre is the same 228 bytes in a program (four of them) and, shortened, in a
// drum kit (16 instruments of 104 bytes) and a timbre template.

import { readText } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { ROWS, INSERT_FX, MASTER_FX, KINDS, MOTION_KNOBS, CC_KNOBS, MIDI_SOURCES, PEDALS, SWITCHES, LISTS } from './korg-radias-data.js';

export { INSERT_FX, MASTER_FX, KINDS };
export const SIZE = { program: 1790, kit: 1716, global: 656, timbreTemplate: 256, insertTemplate: 64, masterTemplate: 48 };
export const AT = { timbre: [48, 276, 504, 732], vocoder: 960, master: 1038, tempo: 1060, arp: 1064, seq: [1134, 1462] };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const two = (n) => String(n).padStart(2, '0');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const progLabel = (n) => `${String.fromCharCode(65 + (n >> 4))}${two((n & 15) + 1)}`;
export const kitLabel = (n) => `Dr${two(n + 1)}`;
export const instLabel = (n) => `Inst${two(n + 1)}`;

// ------------------------------------------------------------------ texts
/** The text of value v by a spec of the data file. */
export function textOf(spec, min) {
  if (spec[0] === 'L') { const l = LISTS[spec[1]]; return (v) => l[v - min] ?? String(v); }
  const [, sign, mul, add, unit, exc] = spec;
  return (v) => { const n = v * mul + add; return exc?.[v] ?? `${sign && n > 0 ? '+' : ''}${n}${unit}`; };
}
/** Lists of names are options, amounts are knobs (Hz, dB, times ... in uneven steps keep their texts). */
const isAmount = (l) => l.length > 24 && l.filter((t) => /^([+-]?|[LRM])\d/.test(t)).length > l.length / 2 && !l.some((t) => /^\d{3} \D/.test(t));
function shape(spec, min, max) {
  const f = textOf(spec, min);
  if (spec[0] === 'L' && !isAmount(LISTS[spec[1]])) return { options: range(max - min + 1, (i) => [min + i, f(min + i)]) };
  return { format: f };
}

// ------------------------------------------------------------------ parameters from the records
const HELP = {
  'common/Panel Edit': 'Which timbres the front panel knobs edit; Link edits all of them.',
  'common/16 Keys Lit': 'What the lamps of the 16 keys show.',
  'common/Drum Timbre': 'The timbre that plays the drum kit instead of its own sound.',
  'common/Trigger Threshold': 'The input level that plays the trigger notes; Off: none.',
  'timbre/Out Balance': 'Between the main outputs (Main) and the outputs of Sub Out (Sub).',
  'timbre/Analog Tune': 'How far the voices drift, as in an analog synth.',
  'timbre/Punch Level': 'A short click at the start of each note.',
  'timbre/Initial Phase': 'Where the LFO starts with Key Sync.',
  'arp/Seq Link': 'Plays Step Seq 1 and 2 one after the other.',
};
const make = ([block, id, sub, at, shift, bits, min, max, bias, label, group, spec], { key, base = 0, section, idAdd = 0, more } = {}) => {
  const p = { key: `${key}_${id.toString(16)}_${sub.toString(16)}`, id: id + idAdd, sub, offset: base + at, label, group, section, min, max, ...shape(spec, min, max) };
  if (bits < 8) Object.assign(p, { shift, bits }); else if (min < 0 && !bias) p.signed = true;
  if (bias) p.bias = bias;
  if (label === 'MIDI Ch') p.options = range(max - min + 1, (i) => [min + i, p.format(min + i)]);
  if (HELP[`${block}/${label}`]) p.help = HELP[`${block}/${label}`];
  return Object.assign(p, more?.(p));
};
const block = (name) => ROWS.filter((r) => r[0] === name);

// ---- OSC1: what Control 1 and 2 do follows the wave and OSC Mod
const amount = (label, min = 0, max = 127, f = null) => ({ label, min, max, init: 0, format: f ?? (min < 0 ? (v) => (v > 0 ? `+${v}` : String(v)) : String), store: (v) => (min < 0 ? v + 64 : v), read: (b) => (min < 0 ? clamp(b - 64, min, max) : b) });
const around = (label, lo, hi) => amount(label, -63, 63, (v) => (v ? `${v < 0 ? lo : hi}${two(Math.abs(v))}` : 'CNT'));
const HARMONICS = { label: 'Harmonics', min: 1, max: 32, init: 1, format: String, store: (v) => (v - 1) * 4, read: (b) => (b >> 2) + 1 };
const MODS = [
  [amount('Waveform'), amount('LFO1 Mod')], [amount('Mod Depth'), amount('LFO1 Mod')], [amount('Detune'), amount('Phase')], [amount('Mod Depth'), HARMONICS],
];
const WAVES = { 4: [amount('Formant'), amount('Offset', -63, 63)], 5: [amount('Resonance'), around('LPF / HPF', 'LPF', 'HPF')], 6: [null, null], 7: [amount('Pitch', -63, 63), null], 8: [amount('Gain', -63, 63), around('Balance', 'L', 'R')] };
/** The two controls of OSC1 for the byte with its wave and OSC Mod. */
export const controls = (b) => WAVES[b & 15] || MODS[(b & 15) < 4 ? (b >> 4) & 3 : 0];
function oscParam(p, base) {
  const w = base + 38;
  if (p.sub === 0x17 || p.sub === 0x18) {
    const mask = p.sub === 0x17 ? 15 : 0x30, sh = p.sub === 0x17 ? 0 : 4;
    return {
      waveOf: base,
      help: 'Control 1 and 2 start again when they get another function.',
      ...(sh ? { dynamic: (d) => ((d[w] & 15) > 3 ? { hidden: true } : {}) } : {}),
      set: (d, v) => {
        const was = controls(d[w]);
        d[w] = (d[w] & ~mask) | ((v << sh) & mask);
        if ((d[w] & 15) > 3) d[w] &= ~0x30;
        const now = controls(d[w]);
        [0, 1].forEach((i) => { if (now[i] && now[i] !== was[i]) d[w + 1 + i] = now[i].store(now[i].init); });
      },
    };
  }
  if (p.sub === 0x1b || p.sub === 0x1c) return { dynamic: (d) => ((d[w] & 15) === (p.sub === 0x1b ? 6 : 7) ? {} : { hidden: true }) };
  if (p.sub === 0x1d) return { dynamic: (d) => ((d[w] & 15) === 8 ? {} : { hidden: true }) };
  const i = p.sub - 0x19, off = w + 1 + i;
  return {
    min: -63, max: 127, format: undefined,
    dynamic: (d) => { const c = controls(d[w])[i]; return c ? { label: c.label, min: c.min, max: c.max, format: c.format } : { hidden: true }; },
    get: (d) => controls(d[w])[i]?.read(d[off]) ?? 0,
    set: (d, v) => { const c = controls(d[w])[i]; if (c) d[off] = c.store(clamp(v, c.min, c.max)); },
  };
}
/** The two ends of a key range: neither passes the other, as in the unit. */
const above = (p, lo, hi) => ({ set: (d, v) => { d[p.offset] = p.offset === lo ? Math.min(v, d[hi]) : Math.max(v, d[lo]); } });
/** The settings of a timbre that show only when another one asks for them. */
function shownWhen(p, b) {
  const when = (o, test) => ({ dynamic: (d) => (test(d[b + o]) ? {} : { hidden: true }) });
  if (p.id === 0x15) {
    if (p.sub === 0x11 || p.sub === 0x12) return when(32, (v) => !(v & 0x80));
    if (p.sub >= 0x17 && p.sub <= 0x1d) return oscParam(p, b);
    if (p.sub === 0x37 || (p.sub >= 0x40 && p.sub <= 0x46)) return when(49, (v) => (v & 3) > 0);
    if (p.sub === 0x51) return when(62, (v) => (v & 3) === 2);
    if (p.sub === 0x52 || p.sub === 0x54) return when(62, (v) => (v & 3) > 0);
    if (p.sub === 0x92 || p.sub === 0xa2) return when(p.sub === 0x92 ? 95 : 100, (v) => !(v & 0x80));
    if (p.sub === 0x96 || p.sub === 0xa6) return when(p.sub === 0x96 ? 95 : 100, (v) => !!(v & 0x80));
  }
  if (p.id === 0x12) return above(p, b + 6, b + 7);
  return p.id === 0x13 && p.sub ? when(8, (v) => !!(v & 0x80)) : null;
}
const SOUND = [0x15, 0x16];
/** A timbre's settings; ids: only these 41 IDs (a template or a drum instrument holds fewer). */
export const timbreParams = (key, base, section, { idAdd = 0, ids = null, sound = section } = {}) => block('timbre').filter((r) => !ids || ids.includes(r[1]))
  .map((r) => make(r, { key, base, section: /^(EQ|Mod Sequence)$/.test(r[10]) ? section : sound, idAdd, more: (p) => { p.id -= idAdd; const x = shownWhen(p, base); p.id += idAdd; return x; } }));

// ---- effects: the settings of the chosen type only
/** The reverb time is stored as a place (0-127) in the range of the reverb type: 0.1-10.0 s, the rooms 0.1-3.0 s. */
const REV_TIME = 149;
const revMax = (d, at, master) => (d[at + 1] >= (master ? 4 : 2) ? 29 : 99);
export function fxParams(key, base, section, { master = false, id, sw, first, group }) {
  const types = master ? MASTER_FX : INSERT_FX, n = master ? 1 : 2, count = (id & 15) === 9 && sw ? 29 : 31, at = base + (master ? 2 : 4);
  const typeOf = (d) => types[d[base] & 127] || types[0];
  const knobAt = (i) => base + (master ? 1 : 2 + i);
  const pid = master ? id + 1 : id;
  /** An edit knob on a setting that a switch takes off the display goes to the one shown in its place. */
  const follow = (list, name, i, v, d) => {
    const pair = name === 'Tempo Sync' && list[i + 1]?.[0] === 'LFO Freq' ? [i + 1, i + 2] : name === 'OSC Mode' ? [i + 1, i + 2] : name === 'Sp Ctrl' ? [i + 1, i + 4] : null;
    if (pair) for (let k = 0; k < n; k++) if ((d[knobAt(k)] & 31) === pair[v ? 0 : 1]) d[knobAt(k)] = pair[v ? 1 : 0];
  };
  /** The unit keeps one Time Ratio for each state of the delay's Tempo Sync, which it does not tell: a switch starts it at 100%. */
  const ratioAfter = (d, i) => { const l = typeOf(d)[2]; return l[i]?.[0] === 'Tempo Sync' && l[i + 1]?.[0] === 'Time Ratio'; };
  const out = [
    { key: `${key}_on`, id, sub: sw, offset: base, shift: 7, bits: 1, min: 0, max: 1, label: 'Effect', group, section, options: [[0, 'Bypass'], [1, 'On']] },
    {
      key: `${key}_type`, id, sub: sw + 1, offset: base, shift: 0, bits: 7, min: 0, max: count - 1, label: 'Type', group, section, options: types.slice(0, count).map((t, i) => [i, t[0]]),
      help: 'A new type starts with its own settings, as on the unit.',
      alsoSend: (d) => (master && d[base] & 127 ? [[id, sw + 2, d[knobAt(0)]]] : []), // the unit leaves a bit of the old knob there
      set: (d, v) => { if ((d[base] & 127) === v) return; const t = types[v]; d[base] = (d[base] & 128) | v; for (let i = 0; i < n; i++) d[knobAt(i)] = t[1][i]; t[2].forEach((q, i) => { d[at + i] = q[2]; }); },
    },
    ...range(n, (i) => ({
      key: `${key}_k${i + 1}`, id, sub: sw + 2 + i, offset: knobAt(i), shift: 0, bits: 5, min: 0, max: 19, label: master ? 'Edit Knob' : `Edit ${i + 1} Knob`, group, section,
      help: 'The setting this front panel knob changes.',
      dynamic: (d) => { const t = typeOf(d); const now = d[knobAt(i)] & 31; return t[2].length ? { options: t[2].map((q, k) => [k, q[0], q[3]]).filter(([k, , c]) => c !== 0 || k === now).map(([k, name]) => [k, name]) } : { hidden: true }; },
    })),
  ];
  for (let i = 0; i < 20; i++) {
    const o = at + i, kindOf = (d) => typeOf(d)[2][i];
    out.push({
      key: `${key}_p${i + 1}`, id: pid, sub: first + i, offset: o, min: -100, max: 127, label: `Setting ${i + 1}`, group, section,
      dynamic: (d) => {
        const q = kindOf(d);
        if (!q || q[3] === 0 || (q[3] || []).some(([k, ok]) => { const s = typeOf(d)[2][k]; return !ok.includes(KINDS[s[1]] ? clamp(d[at + k] - KINDS[s[1]][2], KINDS[s[1]][0], KINDS[s[1]][1]) : 0); })) return { hidden: true };
        if (q[1] === REV_TIME) return { label: q[0], min: 0, max: revMax(d, at, master), format: (v) => `${((v + 1) / 10).toFixed(1)} s` };
        const [min, max, , spec] = KINDS[q[1]];
        return { label: q[0], min, max, ...shape(spec, min, max) };
      },
      get: (d) => { const q = kindOf(d); if (!q) return 0; if (q[1] === REV_TIME) return Math.round((clamp(d[o], 0, 127) * revMax(d, at, master)) / 127); const [min, max, bias] = KINDS[q[1]]; return clamp(d[o] - bias, min, max); },
      set: (d, v) => { const q = kindOf(d); if (q?.[1] === REV_TIME) { const n = revMax(d, at, master); d[o] = v >= n ? 127 : Math.max(0, Math.ceil(((v - 0.5) * 127) / n)); } else if (q) { const [min, max, bias] = KINDS[q[1]], was = d[o]; d[o] = clamp(v, min, max) + bias; if (d[o] !== was) { follow(typeOf(d)[2], q[0], i, v, d); if (ratioAfter(d, i)) d[o + 1] = 64; } } },
      alsoSend: (d) => (ratioAfter(d, i) ? [[pid, first + i + 1, d[o + 1]]] : []),
    });
  }
  return out;
}

// ---- the three motion sequences of a timbre: 16 values for a chosen setting
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const narrow = (k) => k === 1 || k === 5; // Pitch and OSC2 Semitone: +/-24
export const motionParams = (key, base, section, idAdd) => range(3, (s) => {
  const b = base + 174 + 18 * s, id = 0x1d + s + idAdd, group = `T${1 + (idAdd >> 4)} Motion ${s + 1}`, top = (d) => (narrow(d[b]) ? 24 : 63);
  return [
    { key: `${key}_m${s}_knob`, id, sub: 0x10, offset: b, min: 0, max: 41, label: 'Knob', group, section, options: MOTION_KNOBS.map((n, i) => [i, n]), help: 'The setting the 16 steps move.' },
    { key: `${key}_m${s}_type`, id, sub: 0x11, offset: b + 1, shift: 7, bits: 1, min: 0, max: 1, label: 'Motion', group, section, options: [[0, 'Smooth'], [1, 'Step']], dynamic: (d) => (d[b] ? {} : { hidden: true }) },
    ...range(16, (i) => ({
      key: `${key}_m${s}_${i + 1}`, id, sub: i, offset: b + 2 + i, min: -63, max: 63, bias: 64, label: `Step ${i + 1}`, group, section, format: signed,
      dynamic: (d) => (d[b] ? { min: -top(d), max: top(d) } : { hidden: true }),
      get: (d) => clamp(d[b + 2 + i] - 64, -top(d), top(d)),
    })),
  ];
}).flat();

// ------------------------------------------------------------------ program
const NOTE = (v) => (v > 127 ? 'Off' : `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`);
export const noteText = NOTE;
const gateText = (v) => (v > 99 ? 'TIE' : `${v}%`);
const velText = (v) => (v > 127 ? 'KEY' : String(v));
const GATE = { min: 1, max: 100, format: gateText }, VEL = { min: 1, max: 128, format: velText };
const TEMPO = {
  key: 'tempo', id: 0x70, sub: 0, offset: AT.tempo, size: 2, littleEndian: true, min: 200, max: 3000, label: 'Tempo', group: 'Tempo', section: 'arp',
  format: (v) => (v / 10).toFixed(1), parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? Math.round(n * 10) : null; },
};
const arpSteps = range(32, (i) => [
  { key: `arp_on${i + 1}`, id: 0x71, sub: 0x10 + i, offset: AT.arp + 6 + i, shift: 7, bits: 1, min: 0, max: 1, label: `Step ${i + 1}`, group: 'Arpeggio Steps', section: 'arp', options: [[0, 'Off'], [1, 'On']] },
  { key: `arp_g${i + 1}`, id: 0x71, sub: 0x30 + i, offset: AT.arp + 6 + i, shift: 0, bits: 7, ...GATE, label: `Step ${i + 1} Gate`, group: 'Arpeggio Steps', section: 'arp' },
  { key: `arp_v${i + 1}`, id: 0x71, sub: 0x50 + i, offset: AT.arp + 38 + i, ...VEL, label: `Step ${i + 1} Velocity`, group: 'Arpeggio Steps', section: 'arp' },
]).flat();
const silent = (d, b, i) => d.subarray(b + 72 + 8 * i, b + 80 + 8 * i).every((n) => n > 127);
const seqSteps = (q) => {
  const b = AT.seq[q], id = 0x78 + 4 * q, section = `seq${q + 1}`, k = `s${q + 1}`;
  return range(32, (i) => [
    { key: `${k}_on${i + 1}`, id, sub: 0x60 + i, offset: b + 8 + i, shift: 7, bits: 1, min: 0, max: 1, label: `Step ${i + 1}`, group: `Seq ${q + 1} Steps`, section, options: [[0, 'Off'], [1, 'On']],
      set: (d, v) => { d[b + 8 + i] = (d[b + 8 + i] & 127) | (v << 7); if (v && silent(d, b, i)) d[b + 72 + 8 * i] = 60; } }, // a step without notes gets C4
    { key: `${k}_g${i + 1}`, id, sub: 0x20 + i, offset: b + 8 + i, shift: 0, bits: 7, ...GATE, label: `Step ${i + 1} Gate`, group: `Seq ${q + 1} Steps`, section },
    { key: `${k}_v${i + 1}`, id, sub: 0x40 + i, offset: b + 40 + i, ...VEL, label: `Step ${i + 1} Velocity`, group: `Seq ${q + 1} Steps`, section },
    ...range(8, (n) => ({
      key: `${k}_n${i + 1}_${n + 1}`, id: id + 1, sub: 8 * i + n, offset: b + 72 + 8 * i + n, min: 0, max: 128, label: `Step ${i + 1} Note ${n + 1}`, group: `Seq ${q + 1} Notes`, section, format: NOTE, parse: parseNote,
      set: (d, v) => { // the first note of a step switches it on, the last one to go switches it off
        const was = silent(d, b, i); d[b + 72 + 8 * i + n] = v;
        if (silent(d, b, i)) d[b + 8 + i] &= 127; else if (was) d[b + 8 + i] |= 128;
      },
    })),
  ]).flat();
};
/** "C4", "f#3", "60", "off" -> 0-128. */
export function parseNote(t) {
  const s = String(t).trim(); if (/^off$/i.test(s)) return 128;
  const m = /^([a-g])(#|b)?(-?\d)$/i.exec(s);
  if (!m) return /^\d+$/.test(s) && Number(s) <= 128 ? Number(s) : null;
  const n = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return n >= 0 && n < 128 ? n : null;
}

/** The names of the 16 categories, from the unit's global settings once they are read. */
export const categories = { names: null };
const categoryText = (v) => categories.names?.[v]?.trim() || `Category ${two(v + 1)}`;
const KITS = programList({ object: 'kit', count: 32, label: kitLabel });
const vocoderShown = (p, b) => {
  const formant = (d) => !!(d[b] & 0x40);
  if ((p.id === 0x53 && p.sub === 0x18) || (p.id === 0x50 && p.sub === 3)) return { dynamic: (d) => (formant(d) ? {} : { hidden: true }) };
  if (p.id === 0x50 && [1, 4, 6, 7].includes(p.sub)) return { dynamic: (d) => (formant(d) ? { hidden: true } : {}) };
  return null;
};
const scan = (lo) => (p) => (p.sub === 8 || p.sub === 9 ? (p.offset === lo || p.offset === lo + 1) && above(p, lo, lo + 1) : null);
export const PROGRAM = [
  ...block('common').map((r) => make(r, { key: 'c', section: 'common', more: (p) => (p.sub === 0x20 ? { get: (d) => Math.max(0, 31 - Math.clz32(d[23] & 63)), set: (d, v) => { d[23] = (d[23] & 0xc0) | (1 << v); } } : p.sub === 0x28 ? KITS : p.sub === 0x10 ? { dynamic: () => ({ options: range(16, (v) => [v, categoryText(v)]) }) } : null) })),
  ...AT.timbre.flatMap((b, t) => { const k = `t${t + 1}`, idAdd = 0x10 * t, fx = `t${t + 1}x`; return [
    ...timbreParams(k, b, fx, { idAdd, sound: k }),
    ...fxParams(`${k}_fx1`, b + 120, fx, { id: 0x19 + idAdd, sw: 0, first: 0x10, group: 'Insert Effect 1' }), ...fxParams(`${k}_fx2`, b + 144, fx, { id: 0x19 + idAdd, sw: 0x30, first: 0x40, group: 'Insert Effect 2' }),
    ...motionParams(k, b, fx, idAdd),
  ]; }),
  ...block('vocoder').sort((a, b) => /^Band .* Pan$/.test(a[9]) - /^Band .* Pan$/.test(b[9])).map((r) => make(r, { key: 'v', base: AT.vocoder, section: 'vocoder', more: (p) => (p.id === 0x53 && p.sub === 0x14 ? { get: (d) => Math.max(0, 31 - Math.clz32(d[AT.vocoder + 45] & 15)), set: (d, v) => { d[AT.vocoder + 45] = (d[AT.vocoder + 45] & 0xf0) | (1 << v); } } : vocoderShown(p, AT.vocoder)) })),
  ...range(16, (i) => ({
    key: `v_hold${i + 1}`, whole: true, offset: AT.vocoder + 46 + 2 * i, size: 2, littleEndian: true, min: 0, max: 32727, label: `Band ${i + 1}`, group: 'Formant Hold', section: 'vocoder', control: 'number',
    help: 'The level the vocoder holds for this band with E.F. Sens at its highest setting.',
  })),
  ...fxParams('mfx', AT.master, 'master', { master: true, id: 0x60, sw: 0, first: 0, group: 'Master Effect' }),
  TEMPO, ...block('arp').map((r) => make(r, { key: 'a', base: AT.tempo, section: 'arp', more: scan(AT.arp + 4) })), ...arpSteps,
  ...[0, 1].flatMap((q) => [...block('seq').map((r) => make(r, { key: `s${q + 1}`, base: AT.seq[q], section: `seq${q + 1}`, idAdd: 4 * q, more: scan(AT.seq[q] + 6) })), ...seqSteps(q)]),
];
export const PROGRAM_SECTIONS = [
  { key: 'common', label: 'Common' }, ...range(4, (t) => [{ key: `t${t + 1}`, label: `Timbre ${t + 1}` }, { key: `t${t + 1}x`, label: `T${t + 1} FX / Mod` }]).flat(),
  { key: 'vocoder', label: 'Vocoder' }, { key: 'master', label: 'Master FX' }, { key: 'arp', label: 'Arpeggiator' }, { key: 'seq1', label: 'Step Seq 1' }, { key: 'seq2', label: 'Step Seq 2' },
];

// ------------------------------------------------------------------ drum kit
export const instAt = (i) => 52 + 104 * i;
export const KIT = [
  ...range(16, (i) => [
    { key: `k_note${i + 1}`, id: 0, sub: 0x40 + i, offset: 36 + i, min: 0, max: 127, label: `${instLabel(i)} Play Note`, group: 'Instruments', section: 'kit', options: range(128, (v) => [v, NOTE(v)]) },
    { key: `k_ex${i + 1}`, id: 0, sub: 0x20 + i, offset: 18 + i, min: 0, max: 2, label: `${instLabel(i)} Ex Assign`, group: 'Instruments', section: 'kit', options: [[0, 'Off'], [1, 'Group 1'], [2, 'Group 2']], help: 'Instruments of the same group cut each other off.' },
    { key: `k_off${i + 1}`, id: 0, sub: 0x30 + i, offset: 34 + (i >> 3), shift: i & 7, bits: 1, min: 0, max: 1, label: `${instLabel(i)} Note Off`, group: 'Instruments', section: 'kit', options: [[0, 'Disable'], [1, 'Enable']], whole: true, help: 'Enable: the sound ends when the key is released.' },
  ]).flat(),
  ...range(16, (i) => timbreParams(`i${i + 1}`, instAt(i) - 16, `i${i + 1}`, { idAdd: 0, ids: SOUND }).filter((p) => !(p.id === 0x15 && p.sub >= 0x10 && p.sub <= 0x12)).map((p) => ({ ...p, id: 0x10 + 2 * i + (p.id - 0x15) }))).flat(),
];
export const KIT_SECTIONS = [{ key: 'kit', label: 'Drum Map' }, ...range(16, (i) => ({ key: `i${i + 1}`, label: `${instLabel(i)}` }))];
export const KIT_ROWS = range(16, (i) => ({ label: instLabel(i), keys: [`k_note${i + 1}`, `k_ex${i + 1}`, `k_off${i + 1}`] }));

// ------------------------------------------------------------------ templates
export const TIMBRE_TEMPLATE = timbreParams('p', 0, undefined, { ids: [0x13, 0x14, ...SOUND] }).map((p) => ({ ...p, id: undefined }));
export const INSERT_TEMPLATE = fxParams('fx', 12, undefined, { id: 0x19, sw: 0, first: 0x10, group: 'Insert Effect' }).map((p) => ({ ...p, id: undefined }));
export const MASTER_TEMPLATE = fxParams('fx', 12, undefined, { master: true, id: 0x60, sw: 0, first: 0, group: 'Master Effect' }).map((p) => ({ ...p, id: undefined }));

// ------------------------------------------------------------------ global
const G = (key, offset, label, group, o) => ({ key: `g_${key}`, offset, label, group, section: o.section || 'global', ...o });
const flag = (offset, bit, texts) => ({ shift: bit, bits: 1, min: 0, max: 1, options: texts.map((t, i) => [i, t]) });
const field = (bits, shift, texts) => ({ shift, bits, min: 0, max: texts.length - 1, options: texts.map((t, i) => [i, t]) });
const CC = [[-1, 'Off'], ...range(96, (i) => [i, `CC ${i}`]), ...range(18, (i) => [102 + i, `CC ${102 + i}`])];
const KEEPS = 'Set it on the unit: it keeps its own setting when the global settings are sent.';
export const GLOBAL = [
  G('tune', 0, 'Master Tune', 'Global', { signed: true, min: -100, max: 100, format: (v) => `${(440 + v / 10).toFixed(1)} Hz`, parse: (t) => { const n = Number.parseFloat(t); return n >= 430 && n <= 450 ? Math.round((n - 440) * 10) : null; } }),
  G('transpose', 1, 'Transpose', 'Global', { signed: true, min: -12, max: 12, format: signed }),
  G('position', 2, 'Position', 'Global', { ...flag(2, 2, ['Post KBD', 'Pre TG']), help: 'Where Transpose works: after the keyboard, or before the sound generator (notes over MIDI too).' }),
  G('curve', 4, 'Velocity Curve', 'Global', field(4, 0, ['1', '2', '3', '4', '5', '6', '7', '8', 'Const'])),
  G('velocity', 3, 'Velocity Value', 'Global', { min: 1, max: 127, dynamic: (d) => ((d[4] & 15) === 8 ? {} : { hidden: true }), help: 'The velocity of every note with the curve Const.' }),
  G('thru', 2, 'Audio In Thru', 'Global', field(2, 0, ['Off', 'Ext 1+2', 'Ext 1', 'Ext 2'])),
  G('contrast', 5, 'LCD Contrast', 'Global', { shift: 0, bits: 4, min: 0, max: 15 }),
  G('knob', 2, 'Knob Mode', 'Panel', { ...flag(2, 3, ['Jump', 'Catch']), help: 'Catch: a knob changes nothing until it passes the stored value.' }),
  G('jump', 2, 'Panel Page Jump', 'Panel', { ...flag(2, 6, ['Off', 'On']), help: 'On: the display goes to the page of the setting that changes, also from this editor.' }),
  G('memory', 2, 'Page Memory', 'Panel', flag(2, 5, ['Off', 'On'])),
  G('protect', 2, 'Memory Protect', 'Panel', { ...flag(2, 7, ['Off', 'On']), readOnly: true, help: KEEPS }),
  G('ch', 6, 'MIDI Channel', 'MIDI', { ...field(4, 0, range(16, (i) => String(i + 1))), readOnly: true, help: KEEPS }),
  G('local', 7, 'Local Control', 'MIDI', flag(7, 7, ['Off', 'On'])),
  G('routing', 7, 'Routing', 'MIDI', { ...field(2, 4, ['USB+MIDI', 'USB', 'MIDI']), readOnly: true, help: KEEPS }),
  G('clock', 7, 'Clock', 'MIDI', field(2, 2, ['Auto', 'Internal', 'Ext-USB', 'Ext-MIDI'])),
  ...['Program Change', 'Bank Change', null, 'Control Change', 'Pitch Bend', 'System Exclusive'].map((n, i) => n && G(`f${i}`, 14, n, 'MIDI Filter', { ...flag(14, i, ['Disable', 'Enable']), ...(i === 5 ? { readOnly: true, help: KEEPS } : {}) })).filter(Boolean),
  ...range(5, (i) => G(`midi${i + 1}`, 9 + i, `MIDI ${i + 1}`, 'MIDI Sources', { min: 0, max: 120, options: MIDI_SOURCES.map((t, v) => [v, t]), help: 'What this source of the virtual patches receives.' })),
  G('pedal', 15, 'Assignable Pedal', 'Pedal and Switch', field(4, 0, PEDALS)),
  G('sw', 16, 'Assignable Switch', 'Pedal and Switch', field(4, 0, SWITCHES)),
  G('swmode', 16, 'Switch Mode', 'Pedal and Switch', flag(16, 6, ['Unlatch', 'Latch'])),
  G('swpol', 16, 'Switch Polarity', 'Pedal and Switch', flag(16, 7, ['- (Korg)', '+'])),
  ...['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n, i) => G(`scale${i}`, 18 + i, n, 'User Scale', { signed: true, min: -100, max: 100, format: (v) => `${signed(v)} cent`, help: 'Played by programs with the scale User.' })),
  ...CC_KNOBS.map((n, i) => G(`cc${i}`, 318 + i, n, 'Control Changes', { section: 'cc', signed: true, min: -1, max: 119, options: CC, control: 'list' })),
];
export const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'Control Changes' }, { key: 'names', label: 'Category Names' }];

// ------------------------------------------------------------------ names (12 characters; the categories 16)
export const CHARS = charRange(32, 126);
const NAME_HELP = 'Printable ASCII';
export const nameField = (at, more = {}) => ({ ...byteName({ at, length: 12 }), chars: CHARS, help: NAME_HELP, ...more });
export const categoryFields = range(16, (i) => ({ ...byteName({ at: 400 + 16 * i, length: 16 }), chars: CHARS, help: NAME_HELP, label: `Category ${i + 1}`, section: 'names', card: 'Category Names' }));
export const nameAt = (d, at, n = 12) => readText(d, at, n, (b) => (b < 32 || b > 126 ? 32 : b)).trimEnd();
export function setNameAt(d, at, name, n = 12) {
  const s = String(name ?? '').padEnd(n, ' ');
  for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[at + i] = c >= 32 && c <= 126 ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ writing a value, and our own starting sounds
export function writeValue(d, p, v) {
  if (p.set) { p.set(d, v); return d; }
  const s = v + (p.bias || 0);
  if (p.size === 2) { d[p.offset] = s & 255; d[p.offset + 1] = (s >> 8) & 255; return d; }
  if (p.bits) { const m = ((1 << p.bits) - 1) << p.shift; d[p.offset] = (d[p.offset] & ~m) | ((s << p.shift) & m); return d; }
  d[p.offset] = s & 255; return d;
}
const keyed = (params) => new Map(params.map((p) => [p.key, p]));
export const BY_KEY = { program: keyed(PROGRAM), kit: keyed(KIT) };
const put = (d, at, ...v) => { d.set(v.map((x) => x & 255), at); return d; };
/** A plain sound (one saw, open filter); b: where the timbre starts (a drum instrument has its last 104 bytes). */
function initSound(d, b, name) {
  setNameAt(d, b + 16, name);
  put(d, b + 32, 0x80, 0, 5, 64, 64, 67, 0, 0, 0, 0, 0, 0, 64, 64, 127, 0, 0); // voice, pitch, oscillators, mixer
  put(d, b + 49, 0, 0, 127, 0, 64, 64, 64, 127, 0, 64, 64, 64, 100, 0, 0, 0, 64, 64, 0); // filters, amp
  for (const e of [0, 1, 2]) put(d, b + 68 + 8 * e, 0, 64, e ? 127 : 0, e ? 10 : 0, 1, 64, 64, 64);
  put(d, b + 92, 2, 64, 40, 0, 8, 2, 64, 70, 0, 8); // LFOs
  [[3, 0], [4, 0], [3, 7], [4, 7], [4, 11], [5, 11]].forEach(([src, dst], i) => put(d, b + 102 + 3 * i, src, dst, 64));
  return d;
}
const HEAD = [0, 0, 1, 0, 16, 0xff, 0, 127, 0, 10, 64, 66, 0, 3]; // out, MIDI, zone, unison, bend range, portamento
export function initProgram(name = 'Init Program') {
  const d = new Uint8Array(SIZE.program);
  setNameAt(d, 0, name);
  put(d, 18, 0x80, 0, 0, 0, 2, 1, 0, 100, 64, 64); put(d, 33, 64, 64, 128); d.fill(128, 40, 48);
  AT.timbre.forEach((b, t) => {
    put(d, b, ...HEAD); if (!t) d[b] = 0x80;
    initSound(d, b, `Init Timb ${t + 1}`);
    put(d, b + 168, 10, 64, 14, 64, 0x0f, 0x93); // EQ, motion sequence: 16 steps, loop, key sync by timbre, 1/16
    for (const m of [174, 192, 210]) { put(d, b + m, 0, 0); d.fill(64, b + m + 2, b + m + 18); }
  });
  const v = AT.vocoder;
  put(d, v, 0, 64, 0, 40, 0, 127, 0, 127); for (let i = 0; i < 16; i++) put(d, v + 8 + 2 * i, 64, 127); put(d, v + 40, 0, 64, 40, 64, 64, 1);
  put(d, AT.tempo, 1200 & 255, 1200 >> 8, 0x40, 31);
  put(d, AT.arp, 0x20, 15, 0, 0, 0, 127); d.fill(0x80 | 80, AT.arp + 6, AT.arp + 38); d.fill(128, AT.arp + 38, AT.arp + 70);
  for (const b of AT.seq) { put(d, b, 0x21, 15, 0, 0, 60, 0, 0, 127); d.fill(80, b + 8, b + 40); d.fill(128, b + 40, b + 328); }
  return d;
}
export function initKit(name = 'Init Kit') {
  const d = new Uint8Array(SIZE.kit);
  setNameAt(d, 0, name); d.fill(0xff, 34, 36); for (let i = 0; i < 16; i++) d[36 + i] = 36 + i;
  const one = new Uint8Array(120);
  for (let i = 0; i < 16; i++) { initSound(one, 0, `Init Inst ${i + 1}`); d.set(one.subarray(16), instAt(i)); }
  return d;
}
export function initTimbreTemplate(name = 'Init Timbre') { const d = new Uint8Array(SIZE.timbreTemplate); put(d, 0, ...HEAD); return initSound(d, 0, name); }
export const initInsertTemplate = (name = 'Init Insert') => setNameAt(new Uint8Array(SIZE.insertTemplate), 0, name);
export const initMasterTemplate = (name = 'Init Master') => setNameAt(new Uint8Array(SIZE.masterTemplate), 0, name);
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  put(d, 0, 0, 0, 0x08, 100, 3, 8, 0, 0x80); put(d, 9, 3, 13, 73, 76, 78, 0x3b, 1, 0); d.fill(0xff, 318, 388);
  for (let i = 0; i < 16; i++) setNameAt(d, 400 + 16 * i, `Category ${two(i + 1)}`, 16);
  return d;
}
/** Sets OSC1's wave and OSC Mod with the controls they start with (b: where the timbre starts). */
export function setWave(d, b, wave, mod = 0) {
  d[b + 38] = (d[b + 38] & 0x40) | wave | (wave < 4 ? mod << 4 : 0);
  controls(d[b + 38]).forEach((c, i) => { d[b + 39 + i] = c ? c.store(c.init) : 0; });
}
