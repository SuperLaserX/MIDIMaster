// Roland SYSTEM-8 (OS 1.32): editor for the SYSTEM-8 engine (slot 0), its performances and system block, and
// the patch memory of the PLUG-OUT slots. See docs/devices/roland-system8.md (protocol, address map, value
// sources) and docs/devices/roland-system8-handoff.md (work state, next phases).
//
// Connections (checked on the unit 2026-11-26, tools/system8/port_caps.py):
//   USB "SYSTEM-8 CTRL"  Roland SysEx RQ1/DT1 (model 00 00 7E, device 10h), program change + bank select,
//                        PLUG-OUT install. Every read and write of this editor.
//   USB "SYSTEM-8"       notes, CC, program change + bank select, clock; DT1 is ignored, RQ1 unanswered.
//   DIN MIDI IN/OUT      per the MIDI implementation chart: notes, CC, program change, SysEx; whether the
//                        RQ1/DT1 parameter SysEx is taken there is unchecked (no DIN cable on this unit).
//
// A sound is three structs (roland-system8-mem.js): `patch` (panel values, name, arpeggio, patch cords),
// `patch2` (effect details, chord memory, velocity sensitivities, patch tempo, comment) and `patch3` (step
// sequencer); the patch object holds all three (20195 bytes). Labels: Roland's plugin script names; value
// texts: the OS 1.32 parameter catalog (every value's range and screen text, roland-system8-os.js) and, for the
// engine's own values (waves, ranges, variations, filter types, patch cords), the unit's region-0 lists; the
// performance and the system block come from the OS catalog alone. See the doc's "Value sources" table.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { charRange } from '../generic/namefield.js';
import { PATCH as ROWS, PATCH2 as ROWS2, PATCH3_COM as ROWS3, LISTS, TABLES, OS_GROUPS } from './roland-system8-fw.js';
import { osParams, osDescribe, osRowsByAddr, osStore, osText, TAGS } from './roland-system8-os.js';
import * as M from './roland-system8-mem.js';
import * as TR from './roland-system8-translate.js';
import * as INST from './roland-system8-install.js';
import * as PRESETS from './roland-system8-presets.js';
import * as SD from './roland-system8-sd.js';
import { SYSTEM8_SETUP } from './unit-setup-common.js';

export { MODEL, DEV, A, a28, dt1, rq1, parse, isS8, slotPatchAddr, slotBases, perfAddr } from './roland-system8-mem.js';
const { A, dt1, rq1, parse, S_PATCH, S_PATCH2, S_PATCH3, S_PERF, S_SYSTEM, FULL_SIZE } = M;
export const PATCH_SIZE = 640;
export const TEMP = { patch: A(0x03), upper: A(0x03, 0x20), lower: A(0x03, 0x30) };
export const LEAVES = M.PATCH_LEAVES;
const dev = (ctx) => (ctx?.deviceId ?? M.DEV) & 0x7f;
const channel = (ctx) => (ctx?.channel ?? 0) & 15;
const slotLabel = (_bank, i) => `${'ABCDEFGH'[i >> 3]}-${(i & 7) + 1}`;

// ------------------------------------------------------------------ value texts
const ONOFF = [[0, 'OFF'], [1, 'ON']];
const list = (n) => LISTS[n] || [];
const opts = (texts, min = 0) => texts.map((t, i) => [i + min, t]);
const signed = (bias) => (v) => (v - bias > 0 ? `+${v - bias}` : String(v - bias));
const off255 = (v) => (v ? String(v) : 'OFF');
const fromTable = (name, offset = 0) => (v) => TABLES[name]?.[v + offset] ?? String(v);
const NOTE = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`;
const noteOpts = (max = 127) => Array.from({ length: max + 1 }, (_, n) => [n, NOTE(n)]);
// reference manual p. 15-16 (Patch Effects: DELAY/CHORUS and REVERB parameters)
const HI_CUT = ['630Hz', '800Hz', '1kHz', '1.25kHz', '1.6kHz', '2kHz', '2.5kHz', '3.15kHz', '4kHz', '5kHz', '6.3kHz', '8kHz', '10kHz', '12.5kHz', 'FLAT'];
const LO_CUT = ['FLAT', '20Hz', '25Hz', '31.5Hz', '40Hz', '50Hz', '63Hz', '80Hz', '100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz'];
const DAMP_LO_F = ['80.0Hz', '100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz'];
const damp = (v) => (v >= 81 ? '-INF' : `${(-v / 2).toFixed(1)} dB`.replace('-0.0', '0.0'));
const level127 = (v) => (v === 0 ? '-INF' : `${(-53 + (v - 1) / 2).toFixed(1)} dB`); // -INF, -53.0 .. +10.0 dB
const PAN11 = ['L5', 'L4', 'L3', 'L2', 'L1', 'CENTER', 'R1', 'R2', 'R3', 'R4', 'R5'];
const floatOf = (v) => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v >>> 0); return b.getFloat32(0); };
const MODELS = { 1: 'SH-101', 2: 'SH-2', 3: 'SYSTEM-100', 4: 'PROMARS', 5: 'SYSTEM-8', 6: 'JUPITER-8', 7: 'JUNO-106', 8: 'JX-3P', 10: 'JUNO-60', 11: 'JUPITER-4' };

// ------------------------------------------------------------------ patch struct parameters
const GROUPS = [
  [/^LFO (CV|RING|PITCH|FILTER|AMP) IN$|^OSC1 X-MOD IN$|^OSC2 (SYNC|RING) IN$|^OSC3 EXT IN$|^(P|F|A) ENV GATE IN$|^(PITCH|FILTER|AMP) ENV IN$|^LFO CV GAIN$/, 'Routing'],
  [/^LFO/, 'LFO'], [/^OSC1/, 'OSC1'], [/^OSC2/, 'OSC2'], [/^OSC3/, 'OSC3'], [/^MIXER/, 'Mixer'], [/^PITCH/, 'Pitch'],
  [/^FILTER|^F ENV/, 'Filter'], [/^AMP|^A ENV/, 'Amp'], [/^EFFECT|^REVERB|^DELAY/, 'Effects'],
  [/^ARP|^SCATTER|^OCTAVE|^KEY HOLD|^INPUT/, 'Arpeggio / keyboard'], [/^BEND|^MOD SENS/, 'Bend / mod'],
  [/./, 'Control'],
];
const groupOf = (name) => GROUPS.find(([re]) => re.test(name))[1];
const keyOf = (name) => name.replace(/[()]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// Region 0 list numbers: 1 LFO waves, 2 OSC waves, 3 ranges, 4 OSC MOD sources, 5 OSC3 waves, 6 variation numbers,
// 7 filter variations, 8 filter types, 9 patch-cord sources.
// The editor shows the full names of these short screen texts (the unit's display is small: SAW2 is the super
// saw). Source: the reference manual's panel descriptions (LFO, OSC 1/2, OSC 3, FILTER), entry for entry with
// region 0; tests/roland-system8.test.js checks that every list keeps its length.
const FEET = ['64 feet', '32 feet', '16 feet', '8 feet', '4 feet', '2 feet'];
const LPF3 = ['LPF -24dB', 'LPF -18dB', 'LPF -12dB', 'LPF -12dB', 'LPF -12dB', 'LPF -12dB'];
export const FULL_NAMES = {
  1: ['Sine', 'Triangle', 'Saw', 'Square', 'Sample & Hold', 'Random',
    'Sine x2', 'Triangle x2', 'Saw x2', 'Square x2', 'Sample & Hold x2', 'Random x2',
    'Type 1', 'Type 2', 'Type 3', 'Type 4', 'Type 5', 'Type 6'],
  2: ['Saw', 'Square', 'Triangle', 'Super Saw', 'Super Square', 'Super Triangle',
    'Noise Saw', 'Logic Operation', 'FM', 'FM + Sync', 'Vowel', 'Cowbell',
    'FM 1:1', 'FM 1:1.5', 'FM 1:2', 'FM 1:3.5', 'FM 1:15', 'FM 6:1',
    'FM Type A', 'FM Type B', 'FM Type C', 'FM Type D', 'FM Type E', 'FM Type F'],
  3: FEET,
  4: ['Manual', 'LFO', 'Pitch Env', 'Filter Env', 'Amp Env', 'OSC 3'],
  5: ['Sine -2 Oct', 'Sine -1 Oct', 'Sine', 'Triangle', 'Triangle -1 Oct', 'Triangle -2 Oct'],
  6: ['1 Basic', '2 Distinctive', '3 FM 2-operator', '4 FM 5-operator'],
  7: ['LPF/HPF', 'Side Band (SBF)', 'SYSTEM-1', 'JUPITER-8', 'JUNO-106', 'Formant 2', 'Formant 3', 'Harmonic (HARM)'],
  8: ['LPF -24dB', 'LPF -18dB', 'LPF -12dB', 'HPF -12dB', 'HPF -18dB', 'HPF -24dB',
    'SBF 1', 'SBF 2', 'SBF 3', 'SBF 4', 'SBF 5', 'SBF 6', ...LPF3, ...LPF3, ...LPF3,
    'Formant u-a', 'Formant u-e', 'Formant u-i', 'Formant o-a', 'Formant o-e', 'Formant o-i',
    'Formant u-i-a', 'Formant u-e-a', 'Formant u-i-e', 'Formant o-i-a', 'Formant o-e-a', 'Formant o-i-e', ...FEET],
};
const named = (n) => (FULL_NAMES[n]?.length === list(n).length ? FULL_NAMES[n] : list(n));
const slice6 = (n, variation) => opts(named(n).slice(variation * 6, variation * 6 + 6));
// What the filter's knobs do in each filter variation (reference manual, 7 FILTER): [CUTOFF, RESO, HPF CUTOFF]
const FILTER_KNOBS = [
  ['Cutoff'], ['Band Interval', 'Band Width'], ['Cutoff'], ['Cutoff'], ['Cutoff'],
  ['Formant'], ['Formant'], ['Harmonics', 'Feedback', 'LPF/HPF'],
];
const FILTER_TYPE_HELP = {
  1: 'SBF 1-3: low, mid, high band range with the original sound; SBF 4-6: high, mid, low without it',
  2: 'Three slopes: the fourth to sixth steps are all LPF -12dB', 3: 'Three slopes: the fourth to sixth steps are all LPF -12dB', 4: 'Three slopes: the fourth to sixth steps are all LPF -12dB',
  7: 'The delay length: usually the same feet as OSC 1 or OSC 2',
};
const knobLabel = (label, i) => (d) => {
  const as = FILTER_KNOBS[Math.min(7, varOf(d, 'filter_variation'))]?.[i];
  return as && !label.toUpperCase().endsWith(as.toUpperCase()) ? { label: `${label} (${as})` } : {};
};
const EXTRA = {
  'LFO WAVE': { dynamic: (d) => ({ options: slice6(1, Math.min(2, varOf(d, 'lfo_variation'))) }) },
  'LFO VARIATION': { options: opts(['1 Single', '2 Dual', '3 Resonant Pulse']), help: 'Changes the LFO WAVE choices' },
  'OSC1 VARIATION': { options: opts(named(6)), help: 'Changes the OSC1 WAVE choices' }, 'OSC2 VARIATION': { options: opts(named(6)), help: 'Changes the OSC2 WAVE choices' },
  'OSC1 WAVE': { dynamic: (d) => ({ options: slice6(2, Math.min(3, varOf(d, 'osc1_variation'))) }) },
  'OSC2 WAVE': { dynamic: (d) => ({ options: slice6(2, Math.min(3, varOf(d, 'osc2_variation'))) }) },
  'OSC1 MOD': { options: opts(named(4)) }, 'OSC2 MOD': { options: opts(named(4)) },
  'OSC1 RANGE': { options: opts(named(3)) }, 'OSC2 RANGE': { options: opts(named(3)) },
  'OSC3 WAVE': { options: opts(named(5)) },
  'FILTER VARIATION': { options: opts(named(7)), help: 'Changes the FILTER TYPE choices and what CUTOFF and RESONANCE do' },
  'FILTER TYPE': {
    dynamic: (d) => {
      const v = Math.min(7, varOf(d, 'filter_variation'));
      return { options: slice6(8, v), ...(FILTER_TYPE_HELP[v] ? { help: FILTER_TYPE_HELP[v] } : {}) };
    },
  },
  'FILTER CUTOFF': { dynamic: knobLabel('FILTER CUTOFF', 0) },
  'FILTER RESONANCE': { dynamic: knobLabel('FILTER RESONANCE', 1) },
  'FILTER HPF CUTOFF': { dynamic: knobLabel('FILTER HPF CUTOFF', 2) },
  'PORTA TYPE': { options: opts(TABLES.portamentoType), help: 'The OS catalog has no text for this byte ((MOD ASIGN)); the plugin list' },
  'DELAY TIME': { dynamic: (d) => (varOf(d, 'tempo_sync') ? { format: fromTable('efxDelayTime') } : {}) },
  'LFO RATE': { dynamic: (d) => (varOf(d, 'tempo_sync') ? { format: fromTable('modulatorRate') } : {}) },
};
for (const n of ['SCATTER TYPE', 'SCATTER DEPTH']) EXTRA[n] = { help: 'Kept from the SYSTEM-1 layout (OS catalog texts); the SYSTEM-8 has no scatter control' };
EXTRA['INPUT JACK USING'] = { input: 'number', help: 'OS: INPUT JACK USING (SYSTEM1m), 0-65535; the SYSTEM-8 has no patch-cord jacks' };
for (const n of ['LFO CV IN', 'LFO RING IN', 'LFO PITCH IN', 'LFO FILTER IN', 'LFO AMP IN', 'OSC1 X-MOD IN', 'OSC2 SYNC IN', 'OSC2 RING IN', 'OSC3 EXT IN', 'P ENV GATE IN', 'PITCH ENV IN', 'F ENV GATE IN', 'FILTER ENV IN', 'A ENV GATE IN', 'AMP ENV IN']) EXTRA[n] = { options: opts(list(9)) };

// The OS catalog row of a struct value: by its address in the temporary area (patch 03, patch2 05, patch3 06;
// steps 2-64 have step 1's descriptions).
const OS_BY_ADDR = osRowsByAddr();
const OS_B0 = new Map([[S_PATCH, 0x03], [S_PATCH2, 0x05], [S_PATCH3, 0x06]]);
function osRowOf(st, offset) {
  let o = offset;
  if (st === S_PATCH3 && o >= 0x1000 && o < 65 * 0x800) o = 0x800 + (o % 0x800);
  return OS_BY_ADDR.get(A(OS_B0.get(st)) + o) || null;
}
/** The OS's screen texts of a row (its catalog record), merged into parameter `p`. patch2 / patch3 values are
 *  the OS's own (effects, chord memory, step sequencer): their range and storage come from the catalog too. The
 *  patch struct's panel values belong to the engine (PLUG-OUT): the plugin script's range and storage stay, the
 *  catalog gives the texts (mapped through its bias), and the region-0 lists (EXTRA) override them. */
function withOs(p, st, offset, bytes) {
  const r = osRowOf(st, offset);
  if (!r || r[3] !== bytes) return p;
  const [i, name, , , min, max, def, bias, flags, text] = r;
  const os = { os: i, osLabel: name.trim(), ...(st !== S_PATCH ? { osDefault: def } : {}) };
  if (max < min) return { ...p, ...os, input: 'number', help: `OS: ${name.trim()} (${text.replace(/[\x00-\x1f]+/g, ' ').trim()}), a raw 32-bit word` };
  if (st !== S_PATCH) return { ...p, ...os, min, max, signed: undefined, bias: undefined, ...osStore(flags, bias, min), ...osDescribe(text, min, max), input: undefined };
  // the OS record's texts describe the engine's value only when they cover its range (CIRCUIT MOD 0-255 sits where
  // the OS keeps (OSC1 EXTEND) --, 1): otherwise the value is a plain number
  if (max - min < p.max - p.min) return { ...p, ...os };
  const b = flags & 2 ? bias : 0;
  const lo = p.min; const hi = p.max;
  const d = osDescribe(text, min, max);
  if (d.options) {
    const by = new Map(d.options);
    const opts = [];
    for (let v = lo; v <= hi; v++) opts.push([v, by.get(v - b) ?? osText(text, v - b, min)]);
    return { ...p, ...os, options: opts };
  }
  return { ...p, ...os, format: (v) => d.format(v - b), ...(d.help ? { help: d.help } : {}), ...(d.input ? { input: d.input } : {}) };
}

/** A parameter from a plugin-script row: [name, leaf, packed offset, bytes, bits, min, max, default]. */
function rowParam([name, leaf, offset, bytes, bits, min, max], st = S_PATCH, extra = EXTRA, at = 0) {
  const hidden = /^\(/.test(name) && min === max;
  let p = {
    key: (/^\(/.test(name) ? 'x_' : '') + keyOf(name), label: name.replace(/[()]/g, ''), group: groupOf(name.replace(/[()]/g, '')),
    offset: st.compact(offset + at), ...(bits === 4 ? { nibbles: bytes } : { size: 1 }),
    min, max, ...(min < 0 ? { signed: true } : {}),
    ...(hidden ? { hidden: true } : {}),
    leaf,
  };
  p = withOs(p, st, offset + at, bits === 4 ? bytes : 1);
  if (/^\(/.test(name)) p.help = `The SYSTEM-8 keeps this value off its panel and menus (name in parentheses in the plugin's Script.xml, ${p.osLabel || name} in the OS); ${p.help || 'raw value'}.`;
  const x = extra[name] || {};
  return Object.fromEntries(Object.entries({ ...p, ...(x.options ? { format: undefined } : {}), ...x }).filter(([, v]) => v !== undefined));
}

// patch2: effect details, chord memory, sensitivities, tempo, comment, rating. Ranges and texts: the OS catalog
// (withOs); labels: the OS's menu names (the same as the reference manual p. 15-16).
const DC = 'Delay / chorus';
/** The high-resolution words (patch2 LFO RATE H, FILTER CUTOFF H): IEEE floats 0.0-1.0 that factory patches keep at
 *  panel value / 255 (40 -> 0.15686). Shown on the panel value's scale in hundredths (0-25500 = 0.00-255.00), so a
 *  knob turn and a typed value move them evenly; the raw word would only move in the last 5 % of a knob's turn. */
const FINE_STEPS = 25500;
const wordAt = (d, o) => { let v = 0; for (let i = 0; i < 8; i++) v = v * 16 + (d[o + i] & 15); return v; };
const floatBits = (f) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, f); return b.getUint32(0); };
/** get / set of a high-resolution word at byte offset o (8 nibbles). */
const fineOf = (w) => Math.round(Math.max(0, Math.min(1, floatOf(w) || 0)) * FINE_STEPS);
const fine = (o, osDefault) => ({
  min: 0, max: FINE_STEPS,
  get: (d) => fineOf(wordAt(d, o)),
  // a word that already reads as v is kept as it is (its float may be finer than a hundredth)
  set: (d, v) => {
    if (fineOf(wordAt(d, o)) === v) return;
    let w = floatBits(Math.max(0, Math.min(FINE_STEPS, v)) / FINE_STEPS);
    for (let i = 7; i >= 0; i--) { d[o + i] = w & 15; w >>>= 4; }
  },
  format: (v) => (v / 100).toFixed(2),
  ...(osDefault !== undefined ? { osDefault: fineOf(osDefault) } : {}),
});
const P2 = {
  'LFO RATE H': { group: 'High resolution', label: 'LFO RATE (fine)', fine: true, help: 'The fine LFO rate kept beside the panel LFO RATE (0-255), on the same scale with two decimals. Stored as a 32-bit float 0.0-1.0 (OS: LFO RATE).' },
  'FILTER CUTOFF H': { group: 'High resolution', label: 'FILTER CUTOFF (fine)', fine: true, help: 'The fine cutoff kept beside the panel FILTER CUTOFF (0-255), on the same scale with two decimals. Stored as a 32-bit float 0.0-1.0 (OS: FILTER CUTOFF).' },
  'FILTER VELOCITY SENS': { group: 'Velocity / tempo', label: 'FILTER Velo Sens' }, 'AMP VELOCITY SENS': { group: 'Velocity / tempo', label: 'AMP Velo Sens' },
  'Patch Tempo': { group: 'Velocity / tempo', label: 'PatchTempo', help: 'TEMPO: PatchTempo 40.0-300.0 (used when SYSTEM: SYNC/TEMPO: Patch Tempo is ON)' },
  'CHORD MEMORY SW': { group: 'Chord memory' }, 'CHORD MEMORY Form': { group: 'Chord memory' },
  rating: { group: 'Notes and rating', label: 'Rating', options: opts(['None', '1 star', '2 stars', '3 stars']), help: 'RATING in the patch list of the Roland Cloud SYSTEM-8 plugin. The SYSTEM-8 does not keep it (an OS reserved word: written into the temporary patch or user memory, it reads back 0); kept in the library only, not sent.', send: () => null },
};
const P2_GROUP = { PAT2_DLY: DC, PAT2_CHO: DC, PAT2_FL: DC, PAT2_MFX: 'MFX (no menu)', PAT2_REV: 'Reverb', PAT2_CHORD: 'Chord memory' };
function p2Param(r, st = S_PATCH2, at = 0, prefix = '') {
  const name = r[0];
  const p = rowParam(r, st, {}, at);
  const x = P2[name] || {};
  const group = x.group || P2_GROUP[r[1]] || 'Effects';
  const label = x.label || p.osLabel || p.label;
  const help = /SEPARATIOIN|LFO SOURCE|LFO EXT|^MFX/.test(name) ? `${p.help ? `${p.help}. ` : ''}No SYSTEM-8 menu shows it (reference manual p. 15-16); OS catalog name ${p.osLabel || name}` : p.help;
  const { fine: isFine, ...xs } = x;
  return Object.fromEntries(Object.entries({ ...p, group, ...(xs.options ? { format: undefined } : {}), ...xs, ...(isFine ? fine(p.offset, p.osDefault) : {}), label, help: x.help || help, key: prefix + p.key }).filter(([, v]) => v !== undefined));
}
const PATCH2_ROWS = ROWS2.filter((r) => r[1] !== 'NAME');

// patch3: step sequencer common + 64 steps (leaf 1 + step). Ranges and texts: the OS catalog (withOs; the steps
// share step 1's records), labels: the OS's names. Each step holds up to 8 notes (a chord: one "voice" each, with
// its note, velocity and gate), bit masks of the voices that play (NOTE FLAG), that are tied into the next step
// (SLIDE FLAG: the TIE button of STEP REC) and MUTE FLAG, and up to 4 recorded knob moves (Assign 1-4: the OS
// parameter number, the value, a transient byte and ASSIGN FLAG). The step values stay hidden parameters (one byte
// or word each); the "Steps" card draws them as a step grid (stepGrid below) through the virtual voice parameters.
const STEPS = 64;
const VOICES = 8;
const TIE = 128; // the voice lane's value for a tie (NOTE FLAG and SLIDE FLAG bits set)
const stepLeaf = (s) => 0x800 + s * 0x800; // packed offset of step s (0-63)
const KNOB_GROUP = { lfo: 'LFO', osc1: 'OSC1', osc2: 'OSC2', mix: 'MIXER', pit: 'PITCH', flt: 'FILTER', amp: 'AMP', efx: 'EFFECT', ctrl: 'CONTROL', extend: 'EXTEND' };
/** OS parameter number -> "FILTER:Cutoff" (the knob recording screen's form), for the patch struct's values. */
const KNOB_NAMES = new Map(Object.entries(OS_GROUPS).filter(([k]) => KNOB_GROUP[k]).flatMap(([k, g]) => g.rows.map((r) => [r[0], `${KNOB_GROUP[k]}:${r[1].trim()}`])));
const nibWord = (d, o) => { let v = 0; for (let i = 0; i < 8; i++) v = v * 16 + (d[o + i] & 15); return v >>> 0; };
const putNibWord = (d, o, v) => { let w = v >>> 0; for (let i = 7; i >= 0; i--) { d[o + i] = w & 15; w >>>= 4; } };

/** The virtual parameter of voice v in step s: 0 = rest (NOTE FLAG bit off), TIE = tied into the next step (NOTE
 *  FLAG and SLIDE FLAG bits), 1-127 = the note's velocity. It spans the step's velocities and flag words (bytes 8-39
 *  of the step leaf), so a change sends those 32 bytes in one DT1. Switching a voice on in a step where it was off
 *  takes the note of the same voice in the nearest earlier step that plays it. */
/** The voices in use in data d: the highest NOTE FLAG bit set in any step (0-8). */
function voicesUsed(d) {
  let used = 0;
  for (let s = 0; s < STEPS; s++) used |= nibWord(d, S_PATCH3.compact(stepLeaf(s)) + 24);
  return 32 - Math.clz32(used & 0xff);
}
// the grid shows the voices in use and one more: a change that alters that number redraws the page (relayout below)
const grid = { voices: -1, redraw: false };
function voiceParam(s, v) {
  const c0 = S_PATCH3.compact(stepLeaf(s));
  const bit = 1 << v;
  const on = (d, st) => (nibWord(d, S_PATCH3.compact(stepLeaf(st)) + 24) & bit) !== 0;
  const voice = {
    key: `seq_s${s + 1}_v${v + 1}`, label: `Step ${s + 1} voice ${v + 1}`, group: 'Steps', section: 'seq',
    offset: c0 + 8, size: 32, min: 0, max: TIE,
    get: (d) => {
      if (!(nibWord(d, c0 + 24) & bit)) return 0;
      if (nibWord(d, c0 + 32) & bit) return TIE;
      return Math.max(1, d[c0 + 8 + v] & 0x7f);
    },
    set: (d, x) => {
      let nf = nibWord(d, c0 + 24);
      let sf = nibWord(d, c0 + 32);
      if (!x) { nf &= ~bit; sf &= ~bit; } else {
        if (!(nf & bit)) for (let t = s - 1; t >= 0; t--) if (on(d, t)) { d[c0 + v] = d[S_PATCH3.compact(stepLeaf(t)) + v]; break; }
        nf |= bit;
        if (x >= TIE) { sf |= bit; if (!d[c0 + 8 + v]) d[c0 + 8 + v] = 100; } else { sf &= ~bit; d[c0 + 8 + v] = Math.max(1, Math.min(127, x)); }
      }
      putNibWord(d, c0 + 24, nf);
      putNibWord(d, c0 + 32, sf);
      if (voicesUsed(d) !== grid.voices) grid.redraw = true;
    },
    format: (x) => (!x ? 'rest' : x >= TIE ? 'tie into the next step' : `velocity ${x}`),
    help: 'Rest, a note with its velocity, or a note tied into the next step (TIE).',
  };
  // read by the editor after a change: true once when the voices in use changed (a lane to add or remove)
  Object.defineProperty(voice, 'relayout', { get: () => { const r = grid.redraw; grid.redraw = false; return r; }, enumerable: false });
  return voice;
}

const STEP_HELP = {
  'NOTE FLAG': 'NOTE FLAG: one bit per voice (bit 0 = voice 1), set when the voice plays a note in this step',
  'SLIDE FLAG': 'SLIDE FLAG: one bit per voice, set when the note is tied into the next step (TIE)',
  'MUTE FLAG': 'MUTE FLAG: the step\'s mute setting (0 in every factory patch; its bits are not traced)',
  'ASSIGN FLAG': 'ASSIGN FLAG: one bit per knob slot (bit 0 = Assign 1) that holds a recorded knob move',
  'PARAMETER ID': 'the OS parameter number of the recorded knob',
  'PARAMETER VALUE': 'the recorded value',
};
function p3Params() {
  const out = [];
  for (const r of ROWS3.filter((x) => x[1] === 'PAT3_SEQ_COM')) {
    const p = rowParam(r, S_PATCH3, {});
    // DUMMY1 / DUMMY2: no menu shows them and the OS code never loads their parameter numbers (2427, 2428): placeholders
    const dummy = /DUMMY/.test(r[0]);
    out.push({
      ...p, label: p.osLabel || p.label, group: 'Step sequencer', section: 'seq',
      ...(dummy ? { hidden: true, help: 'OS: DUMMY1 / DUMMY2 (0-1), placeholders: no menu shows them and the OS never reads them; 0 in every patch' } : {}),
      ...(/LENGTH|FIRST STEP|LAST STEP/.test(r[0]) ? { relayout: true } : {}),
    });
  }
  const stepRows = ROWS3.filter((x) => x[1] === 'SEQ_STEP0');
  for (let s = 0; s < STEPS; s++) {
    const flagAt = S_PATCH3.compact(stepLeaf(s) + 116);
    for (const r of stepRows) {
      const p = rowParam([r[0], `SEQ_STEP${s}`, r[2] + s * 0x800, ...r.slice(3)], S_PATCH3, {});
      const text = (OS_BY_ADDR.get(A(6) + 0x800 + (r[2] % 0x800)) || [])[9];
      const assign = /Assign (\d)/.exec(r[0]);
      const q = {
        ...p, key: `s${s + 1}_${p.key.replace(/^step_seq_/, '')}`, label: `Step ${s + 1} ${r[0].replace(/^STEP SEQ /, '')}`, group: `Step ${s + 1}`, section: 'seq', hidden: true,
        ...(STEP_HELP[text] ? { help: `OS: ${STEP_HELP[text]}` } : {}),
      };
      if (assign) {
        // recorded knob moves: shown (as a table) only for the steps that hold one
        const k = Number(assign[1]) - 1;
        const target = S_PATCH3.compact(stepLeaf(s) + 48 + 8 * k);
        delete q.hidden;
        q.group = 'Recorded knobs';
        q.label = `Step ${s + 1} knob ${k + 1} ${/Target/.test(r[0]) ? 'parameter' : /Value/.test(r[0]) ? 'value' : 'transient'}`;
        q.dynamic = (d) => ({ hidden: !d || (!((nibWord(d, flagAt) >>> k) & 1) && !nibWord(d, target)) });
        if (/Target/.test(r[0])) q.format = (v) => KNOB_NAMES.get(v) || String(v);
      }
      if (/Assign Flag/.test(r[0])) {
        delete q.hidden;
        q.group = 'Recorded knobs';
        q.dynamic = (d) => ({ hidden: !d || !nibWord(d, flagAt) });
      }
      out.push(q);
    }
  }
  for (let s = 0; s < STEPS; s++) for (let v = 0; v < VOICES; v++) out.push(voiceParam(s, v));
  return out;
}

const NAME_AT = 0x80;
const COMMENT_AT = S_PATCH2.compact(18432);
export const PARAMS = [
  ...ROWS.filter((r) => r[1] !== 'NAME0').map((r) => ({ ...rowParam(r), section: 'panel' })),
  ...Array.from({ length: 16 }, (_, i) => ({ key: `name${i}`, group: 'Name', label: `Name ${i + 1}`, offset: NAME_AT + 2 * i, nibbles: 2, min: 32, max: 125, kind: 'char', hidden: true, section: 'panel' })),
  // the OS keeps room for 64 name characters (PATCH NAME 000-003 .. 060-063, 4 characters per 32-bit word); the
  // unit shows and the plugin writes 16. OS 1.32 loads the ids of PATCH NAME 000-015 only (0x70D-0x710: the name
  // text code at 0x6002CC42 / 0x600302D4 reads those 4 words as 16 characters, the SD export's NAME chunk at
  // 0x6000C17E takes 4 words); no code loads 016-063 (0x711-0x71C), only the loop over the whole pat_name group at
  // 0x60134C56 copies them. 0 in every patch of the unit, the factory bank and the unit's own SD backup. Kept as
  // read so dumps round-trip; not drawn (hidden) and never written (docs/devices/roland-system8.md, row 75)
  ...Array.from({ length: 12 }, (_, k) => ({ key: `name_x${k}`, group: 'Name (unused)', label: `PATCH NAME ${String(16 + 4 * k).padStart(3, '0')}-${String(19 + 4 * k).padStart(3, '0')}`, offset: NAME_AT + 32 + 8 * k, nibbles: 8, min: 0, max: 0xffffffff, input: 'number', readOnly: true, hidden: true, section: 'effects', help: 'OS: name characters 17-64, which the SYSTEM-8 never shows or reads (names have 16); 0 in every patch. Kept as read, not drawn, never written' })),
  ...PATCH2_ROWS.map((r) => ({ ...p2Param(r), section: /^CHORD/.test(r[0]) ? 'chord' : 'effects' })),
  // "comment": the NOTES column (40 characters) of the patch list in the Roland Cloud SYSTEM-8 plugin; the unit shows it nowhere
  ...Array.from({ length: 40 }, (_, i) => ({ key: `comment${i}`, group: 'Notes and rating', label: `Notes ${i + 1}`, offset: COMMENT_AT + 2 * i, nibbles: 2, min: 0, max: 126, kind: 'char', hidden: true, send: () => null, section: 'effects' })),
  ...p3Params(),
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
TR.setParams(PARAMS);
function varOf(d, key) { const p = byKey.get(key); return p ? readParam(d, p) : 0; }

const charsAt = (d, at, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(((d[at + 2 * i] & 15) << 4) | (d[at + 2 * i + 1] & 15)); return s.replace(/[^\x20-\x7e]/g, ' ').trimEnd(); };
// Patch and performance names: the characters the unit's own name entry offers (OS 1.32 list at 0x600976F4: A-Z a-z
// 0-9 ! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ ` { | } and space = 32-125). 126 (~) is not among them: a
// name holding it hung the unit twice on 2026-11-30 (a DT1 into the temporary patch name, the unit answered nothing
// more until a power cycle), so the editor never writes it (NAME_CHARS, the name0-15 / pname0-15 ranges).
export const NAME_CHARS = [32, 125];
const putChars = (d, at, n, text) => { const s = String(text).padEnd(n).slice(0, n); for (let i = 0; i < n; i++) { const c = s.charCodeAt(i) >= NAME_CHARS[0] && s.charCodeAt(i) <= NAME_CHARS[1] ? s.charCodeAt(i) : 32; d[at + 2 * i] = c >> 4; d[at + 2 * i + 1] = c & 15; } };
export const nameOf = (d) => charsAt(d, NAME_AT, 16);
export const setName = (d, name) => putChars(d, NAME_AT, 16, name);
/**
 * A name as one text box (generic/namefield.js): 16 characters 32-125 (NAME_CHARS, the OS's name entry list), two
 * nibbles each from `at`. The changed span goes as one parameter change through sendP (DT1s widened to whole OS
 * parameters: the 4-character words, as a DT1 into the middle of a word hung the unit); none without sendP (the name
 * travels with the whole patch).
 */
export function s8NameField(at, keys, sendP) {
  return {
    length: 16, keys, chars: charRange(NAME_CHARS[0], NAME_CHARS[1]),
    get: (d) => charsAt(d, at, 16), set: (d, t) => { putChars(d, at, 16, t); return d; },
    help: sendP ? 'Letters, digits, space and ASCII punctuation except ~' : 'Letters, digits, space and ASCII punctuation except ~; stored with the patch',
    send: sendP && ((d, ctx, before) => {
      const ch = Array.from({ length: 16 }, (_, i) => i).filter((i) => !before || d[at + 2 * i] !== before[at + 2 * i] || d[at + 2 * i + 1] !== before[at + 2 * i + 1]);
      if (!ch.length) return [];
      const m = sendP({ offset: at + 2 * ch[0], nibbles: 2 * (ch[ch.length - 1] - ch[0] + 1) }, null, d, ctx);
      return !m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m];
    }),
  };
}
const NAME_KEYS = Array.from({ length: 16 }, (_, i) => `name${i}`);
export const commentOf = (d) => charsAt(d, COMMENT_AT, 40);

// ------------------------------------------------------------------ cards drawn from several values
/** The "Notes and rating" card: the plugin's NOTES text (patch2 "comment", 40 characters) as one text field. */
function notesField({ data, set, prev }) {
  const text = commentOf(data);
  if (prev) {
    const inp = prev.querySelector('input');
    if (inp && document.activeElement !== inp) inp.value = text;
    return prev;
  }
  const inp = document.createElement('input');
  Object.assign(inp, { type: 'text', maxLength: 40, value: text, placeholder: '(none)', spellcheck: false });
  inp.style.width = '100%';
  inp.addEventListener('change', () => {
    const t = inp.value.padEnd(40).slice(0, 40);
    for (let i = 0; i < 40; i++) { const c = t.charCodeAt(i); set(`comment${i}`, c >= 32 && c < 127 ? c : 32); }
  });
  const box = document.createElement('label');
  box.className = 'col';
  const cap = document.createElement('span');
  cap.className = 'small muted';
  cap.textContent = 'Notes (40 characters)';
  box.append(cap, inp);
  return box;
}

const P3 = (key) => byKey.get(key);
/** The steps the grid shows: up to the end of LENGTH or LAST STEP, in whole pages of 16 (the unit's step buttons). */
const gridLength = (d) => Math.min(STEPS, Math.max(16, Math.ceil((Math.max(varOf(d, 'step_seq_length'), varOf(d, 'step_seq_last_step')) + 1) / 16) * 16));
const NOTE_TEXTS = (P3('s1_note_voice_1')?.options || []).map(([, t]) => t);
/** The "Steps" card: the 64 steps as a step grid / tracker (core/ui/stepgrid.js). Each voice is a lane (rest, a
 *  note with its velocity, or a tie) with its note and gate lanes under it; the voices in use and one more are shown. */
function stepGrid({ data }) {
  const length = gridLength(data);
  grid.voices = voicesUsed(data);
  grid.redraw = false;
  const voices = Math.min(VOICES, grid.voices + 1);
  const steps = (f) => Array.from({ length }, (_, s) => P3(f(s + 1)));
  const lanes = [];
  for (let v = 1; v <= voices; v++) {
    lanes.push({ label: `Voice ${v}`, kind: 'note', steps: steps((s) => `seq_s${s}_v${v}`), min: 1, max: 127, rest: 0, tie: TIE, on: 100 });
    lanes.push({ label: `Voice ${v} note`, kind: 'bar', steps: steps((s) => `s${s}_note_voice_${v}`), min: 0, max: 127, zero: 0, names: NOTE_TEXTS });
    lanes.push({ label: `Voice ${v} gate`, kind: 'bar', steps: steps((s) => `s${s}_gate_voice_${v}`), min: 1, max: 100, zero: 1 });
  }
  lanes.push({ label: 'Mute flag', kind: 'bar', steps: steps((s) => `s${s}_mute_flag`), min: 0, max: 255, zero: 0 });
  return { length, end: varOf(data, 'step_seq_length') + 1, lanes };
}

/** groupInfo of the cards every SYSTEM-8 sound has (the SYSTEM-8 engine and the PLUG-OUT engines). */
export const SOUND_GROUP_INFO = {
  'Notes and rating': { note: 'NOTES and RATING of the patch list in the Roland Cloud SYSTEM-8 plugin. The SYSTEM-8 does not keep them: they stay with the patch in the library and its files and are not sent to the unit.', draw: notesField },
  'Step sequencer': { note: 'LENGTH, FIRST STEP and LAST STEP set the steps played; the grid below shows them in pages of 16.' },
  Steps: {
    wide: true,
    note: 'Each step plays up to 8 notes (a chord), one voice lane each. Click a voice cell to switch its note on or off, Shift+click to tie it into the next step (TIE), drag up or down for the velocity. The note and gate (1-100 %) lanes of each voice are under it; one more voice lane appears once the last one is used. The tracker takes note names (C 4, C#4) and numbers.',
    pattern: stepGrid,
  },
  'Recorded knobs': { table: true, note: 'Knob moves recorded into steps (up to 4 a step): the OS parameter number, the value and the transient byte, for the steps that hold one. Record them on the unit (STEP REC or REAL TIME REC).' },
};
/** The cards after the panel, in page order (both editors). */
export const SOUND_GROUPS = ['Delay / chorus', 'Reverb', 'MFX (no menu)', 'Velocity / tempo', 'High resolution', 'Notes and rating', 'Chord memory', 'Step sequencer', 'Steps', 'Recorded knobs'];

/** The default sound: the plugin script's defaults in the patch struct, the OS catalog's in patch2 / patch3. */
export function initPatch() {
  const d = new Uint8Array(FULL_SIZE);
  const put = (c, bytes, bits, def) => { let v = def >>> 0; for (let i = bytes - 1; i >= 0; i--) { d[c + i] = bits === 4 ? v & 15 : v & 0x7f; v = bits === 4 ? v >>> 4 : v >>> 7; } };
  for (const [, , o, bytes, bits, , , def] of ROWS) if (typeof def === 'number') put(S_PATCH.compact(o), bytes, bits, def);
  for (const [, , o, bytes, bits, , , def] of ROWS2) if (typeof def === 'number') put(S_PATCH2.compact(o), bytes, bits, def);
  for (const [, leaf, o, bytes, bits, , , def] of ROWS3) {
    if (typeof def !== 'number') continue;
    if (leaf === 'SEQ_STEP0') for (let s = 0; s < 64; s++) put(S_PATCH3.compact(o + s * 0x800), bytes, bits, def);
    else put(S_PATCH3.compact(o), bytes, bits, def);
  }
  // patch2 / patch3 are the OS's: its defaults (the plugin's differ: Patch Tempo 800 = 80.0, step Gate 49 = 49 %;
  // the OS clamps to its own ranges, checked on the unit with tools/system8/clamp_check.py)
  for (const p of PARAMS) if (p.osDefault !== undefined && p.offset >= S_PATCH.size) writeParam(d, p, p.osDefault);
  setName(d, 'INIT PATCH');
  return d;
}

// ------------------------------------------------------------------ the temporary area being edited
const unit = { target: 0 }; // 0 patch mode, 1 upper part, 2 lower part (performance mode)
const TARGETS = [[0, 'Patch mode'], [1, 'Performance: upper part'], [2, 'Performance: lower part']];
// Every DT1 starts at an OS parameter's own address and covers whole OS parameters. A DT1 that starts inside one (the
// second character of a 4-character name word PATCH NAME 000-003, 03 00 01 02) hung the unit three times on 2026-11-30:
// it answered nothing more until it was switched off and on; the same write at the word's start (03 00 01 00) was taken.
// So a value that is part of a wider OS parameter (one name or notes character of a 32-bit word) goes out as the whole
// word(s) around it. OS_SPANS: per address block (3 patch, 4 performance, 5 patch2, 6 patch3) the [packed offset,
// bytes] of every OS parameter and of every reserved 8-nibble word (the catalog groups; patch3's step 1 layout
// repeated for the 64 steps).
const OS_SPANS = (() => {
  const by = {};
  for (const [key, g] of Object.entries(OS_GROUPS)) {
    const b0 = g.addr >>> 21;
    const rel = g.addr - M.A(b0);
    const reps = key === 'pat3_seq_step0' ? 64 : 1;
    for (let s = 0; s < reps; s++) {
      const at = rel + s * 0x800;
      (by[b0] ??= []).push(...g.rows.map((r) => [at + r[2], r[3]]));
      for (const [o, n] of g.reserved || []) for (let k = 0; k + 8 <= n; k += 8) by[b0].push([at + o + k, 8]);
    }
  }
  for (const k of Object.keys(by)) by[k].sort((x, y) => x[0] - y[0]);
  return by;
})();
/** [start, end) packed, widened to the OS parameters that bytes [start, end) of address block b0 touch. */
export function osAlign(b0, start, end) {
  let a = start; let b = end;
  for (const [o, n] of OS_SPANS[b0] || []) { if (o >= b) break; if (o + n > start) { a = Math.min(a, o); b = Math.max(b, o + n); } }
  return [a, b];
}
/** DT1 of the bytes of a struct (compact offsets [c, c + n)) at `base`, widened to whole OS parameters. */
function alignedDT1(st, b0, base, c, n, data, id) {
  const [a, b] = osAlign(b0, st.packed(c), st.packed(c) + n);
  const bytes = [];
  for (let q = a; q < b; q++) { const k = st.compact(q); bytes.push(k >= 0 ? data[k] : 0); }
  return dt1(base + a, bytes, id);
}
/** DT1 of one parameter into the temporary struct it belongs to (whole OS parameters, see OS_SPANS). */
function sendParam(p, _v, data, ctx) {
  const st = M.structOf(p.offset);
  const k = [S_PATCH, S_PATCH2, S_PATCH3].indexOf(st);
  return alignedDT1(st, [3, 5, 6][k], M.tempBases(unit.target)[k], p.offset, p.nibbles || p.size || 1, data, dev(ctx));
}

/** Read a full patch, or only its name (fetchName: the 32-byte name leaf). */
const readFullAt = (api, bases) => M.readFull(api.g.client, bases, dev(api.ctx), initPatch());
async function readName(api, base) {
  const d = new Uint8Array(PATCH_SIZE);
  await M.readStruct(api.g.client, { ...S_PATCH, leaves: [[0x80, 32]], starts: [0x80], size: 32, span: 32, at: 0x80, compact: (p) => (p < 32 ? 0x80 + p : -1) }, base + 0x80, d, dev(api.ctx));
  return nameOf(d);
}

// ------------------------------------------------------------------ performance (12 leaves, 2709 bytes)
// Every byte from the OS catalog (groups pfm_com, pfm_upper, pfm_lower, pfm_cvgate, pfm_input, pfm_in_dly / cho / fl /
// mfx / rev, pfm_name): names, ranges, storage and screen texts; the menu placement from the reference manual p. 17-21
// (PERFORM EDIT, PART EDIT). The CV/GATE OUT Src texts are the menu's own list (0x6009A9A4, value map 0x6009A925).
const PL = (leaf, o) => S_PERF.starts[leaf] + o;
const atPerf = (packed) => S_PERF.compact(packed);
const MODEL_OPTS = Array.from({ length: 256 }, (_, v) => [v, MODELS[v] || String(v)]);
const SLOT_OPTS = opts(['SYSTEM-8', 'PLUG-OUT 1', 'PLUG-OUT 2', 'PLUG-OUT 3']);
const CV_SRC = new Map([[0, 'ALL'], [1, 'USB OMNI'], ...Array.from({ length: 16 }, (_, i) => [2 + i, `USB CH${i + 1}`]), [18, 'MIDI IN OMNI'], ...Array.from({ length: 16 }, (_, i) => [19 + i, `MIDI IN CH${i + 1}`]), [35, 'KBD(U&L)'], [36, 'KBD(U)'], [37, 'KBD(L)'], [38, 'STEP SEQ(U)'], [39, 'STEP SEQ(L)']]);
const perfGroup = (gkey, o) => osParams(gkey, { structBase: M.TEMP_PERF, at: atPerf, ...o });
const COMMON_GROUP = { 1312: 'Arpeggio / chord', 1313: 'Arpeggio / chord', 1314: 'Arpeggio / chord', 1315: 'Arpeggio / chord', 1316: 'Arpeggio / chord', 1317: 'Arpeggio / chord' };
const part = (gkey, prefix, label, section) => perfGroup(gkey, {
  prefix, group: label, section,
  over: {
    'PART SW': { help: 'PART ON/OFF button of the part' },
    'PART Slot': { options: SLOT_OPTS, help: 'The model button: SYSTEM-8 or PLUG-OUT 1-3 (OS catalog text "PLUUG-OUT n", the menu shows PLUG-OUT n)' },
    'PART Model': { options: MODEL_OPTS, help: 'Model id of the engine the part\'s patch was made for (5 SYSTEM-8, 6 JUPITER-8, 7 JUNO-106 ..., the PLUG-OUT\'s SYNINFO id); OS catalog: NATIVE / PLUG-OUT' },
  },
});
export const PERF_PARAMS = [
  ...perfGroup('pfm_com', { group: 'Common', section: 'common' }).map((p) => {
    if (p.os === 1318) return { ...p, key: 'cv_perf_prm_src', label: 'Prm Src', group: 'CV/GATE OUT', section: 'cv', help: 'CV/GATE OUT: follow the SYSTEM setting or this performance' };
    if (p.os === 1319) return { ...p, key: 'voc_carrier', group: 'INPUT (Voc)', section: 'input' };
    if (p.os === 1320) return { ...p, key: 'in_perf_prm_src', label: 'Prm Src', group: 'INPUT', section: 'input', help: 'INPUT: follow the SYSTEM setting or this performance' };
    return { ...p, group: COMMON_GROUP[p.os] || 'Common' };
  }),
  ...part('pfm_upper', 'up_', 'Upper part', 'upper'),
  ...part('pfm_lower', 'lw_', 'Lower part', 'lower'),
  ...perfGroup('pfm_cvgate', { prefix: 'cv_', group: 'CV/GATE OUT', section: 'cv' }).map((p) => (p.os === 1433 ? { ...p, options: [...CV_SRC], help: 'The menu\'s Src list; its PATCH (L) / PATCH (U) entries set Prm Src = SOUND MODULE and the second Src (UPPER / LOWER)' } : p.os === 1432 ? { ...p, help: 'CONTROLLER: the Src below; SOUND MODULE: the menu\'s PATCH (L) / PATCH (U) (the part in the second Src)' } : p)),
  ...perfGroup('pfm_input', { prefix: 'in_', group: 'INPUT', section: 'input' }).map((p) => {
    if (p.os >= 1470 && p.os <= 1472) return { ...p, key: `in_dly_${p.key.slice(3)}`, group: 'INPUT(Dly)' };
    if (p.os >= 1473 && p.os <= 1475) return { ...p, key: `in_rev_${p.key.slice(3).replace(/_2$/, '')}`, group: 'INPUT(Rev)' };
    if (p.os >= 1477) return { ...p, group: 'INPUT (Voc)' };
    if (p.os === 1469) return { ...p, input: 'number', help: 'OS: INPUT EFFECT TYPE 0-255, 0 = VOCODER (the only type the catalog names)' };
    return p;
  }),
  ...perfGroup('pfm_in_dly', { prefix: 'in_', group: 'INPUT(Dly)', section: 'input' }),
  ...perfGroup('pfm_in_cho', { prefix: 'in_', group: 'INPUT(Dly)', section: 'input' }),
  ...perfGroup('pfm_in_fl', { prefix: 'in_', group: 'INPUT(Dly)', section: 'input' }),
  ...perfGroup('pfm_in_mfx', { prefix: 'in_', group: 'INPUT MFX (no menu)', section: 'input' }),
  ...perfGroup('pfm_in_rev', { prefix: 'in_', group: 'INPUT(Rev)', section: 'input' }),
  ...Array.from({ length: 16 }, (_, i) => ({ key: `pname${i}`, label: `Name ${i + 1}`, offset: PL(10, 2 * i), nibbles: 2, min: 32, max: 125, kind: 'char', hidden: true, group: 'Name', section: 'common' })),
  // PERFORM NAME 016-063: as the patch's (PARAMS above): OS 1.32 loads the ids of 000-015 only (0x691-0x694, also in
  // the SD export at 0x6000C50A), never 016-063 (0x695-0x6A0); 0 in every performance of the unit. Kept as read, not
  // drawn (hidden), never written
  ...Array.from({ length: 12 }, (_, k) => ({ key: `pname_x${k}`, group: 'Name (unused)', label: `PERFORM NAME ${String(16 + 4 * k).padStart(3, '0')}-${String(19 + 4 * k).padStart(3, '0')}`, offset: PL(10, 32 + 8 * k), nibbles: 8, min: 0, max: 0xffffffff, input: 'number', readOnly: true, hidden: true, section: 'common', help: 'OS: name characters 17-64, which the SYSTEM-8 never shows or reads (names have 16); 0 in every performance. Kept as read, not drawn, never written' })),
];
export const perfNameOf = (d) => charsAt(d, PL(10, 0), 16);
export const setPerfName = (d, s) => putChars(d, PL(10, 0), 16, s);
/** INIT PERFORM: every value at its OS default (catalog records), name INIT PERFORM. */
export function initPerf() {
  const d = new Uint8Array(S_PERF.size);
  for (const p of PERF_PARAMS) if (p.osDefault !== undefined) writeParam(d, p, p.osDefault);
  setPerfName(d, 'INIT PERFORM');
  return d;
}
const perfBase = (n) => (n < 0 ? M.TEMP_PERF : M.perfAddr(n));
const readPerf = (api, n) => M.readStruct(api.g.client, S_PERF, perfBase(n), new Uint8Array(S_PERF.size), dev(api.ctx));
const perfMessages = (n, d, ctx) => M.structMessages(S_PERF, perfBase(n), d, dev(ctx));

// ------------------------------------------------------------------ system block (01 50: 240 + 96 bytes)
// The OS catalog names it: group stp_com ("Setup Common"), the unit's current state (model, current patch and
// performance numbers, edited / manual flags, panel select, system mode); the rest are reserved 32-bit words. The
// SYSTEM menu's settings (Device ID, MIDI channels, Rx/Tx Edit Data, Local Sw ...: groups sys_com, sys_cvgate,
// sys_input ...) have no SysEx address in the catalog: the unit keeps them out of the SysEx map.
const atSys = (packed) => S_SYSTEM.compact(packed);
export const SYSTEM_PARAMS = [
  ...osParams('stp_com', { structBase: M.SYSTEM_BASE, at: atSys, group: 'Setup Common', over: { 'MODEL (Read Only)': { options: [[2, 'SYSTEM-8']], help: 'Read only: the device type (SYSTEM-1 / SYSTEM-1m / SYSTEM-8 = 0 / 1 / 2)' } } }),
  ...OS_GROUPS.stp_com.reserved.flatMap(([o, n]) => Array.from({ length: n / 8 }, (_, k) => {
    const packed = OS_GROUPS.stp_com.addr - M.SYSTEM_BASE + o + 8 * k;
    return { key: `res${packed}`, label: `_reserve_ ${M.hexAddr(M.SYSTEM_BASE + packed)}`, offset: atSys(packed), nibbles: 8, min: 0, max: 0xffffffff, input: 'number', group: 'Reserved', help: 'Reserved by the OS (_reserve_); 0 on this unit' };
  })),
];
// ------------------------------------------------------------------ simulator (demo mode, tests)
/** engineInit: a PLUG-OUT engine's default patch, for the sounds that play and the patches of the PLUG-OUT slots. */
function simulate(engineInit = null) {
  const mem = new Map(); // packed address -> byte
  const put = (bases, d, structs = M.FULL) => structs.forEach((st, k) => st.leaves.forEach(([p, n], j) => { for (let i = 0; i < n; i++) mem.set(bases[k] + p + i, d[st.starts[j] + i]); }));
  const leafStarts = new Map();
  const addLeaves = (bases, structs) => structs.forEach((st, k) => st.leaves.forEach(([p, n]) => leafStarts.set(bases[k] + p, n)));
  const demo = engineInit ? engineInit() : initPatch();
  for (let t = 0; t < 3; t++) { put(M.tempBases(t), demo); addLeaves(M.tempBases(t), M.FULL); }
  for (let s = 0; s < 4; s++) for (let p = 0; p < 64; p++) {
    const d = engineInit && s ? engineInit() : initPatch(); setName(d, `${['SYSTEM-8', 'PLG1', 'PLG2', 'PLG3'][s]} ${slotLabel(0, p)}`);
    put(M.slotBases(s, p), d); addLeaves(M.slotBases(s, p), M.FULL);
  }
  for (let n = -1; n < 64; n++) { const d = initPerf(); if (n >= 0) setPerfName(d, `Perf ${slotLabel(0, n)}`); put([perfBase(n)], d, [S_PERF]); addLeaves([perfBase(n)], [S_PERF]); }
  put([M.SYSTEM_BASE], new Uint8Array(S_SYSTEM.size), [S_SYSTEM]); addLeaves([M.SYSTEM_BASE], [S_SYSTEM]);
  // PLUG-OUT slots as on the unit (2026-11-26) and the install protocol of the OS handler (0x60006084)
  const slots = [[5, 0x120, 'SYSTEM-8'], [6, 0x106, 'JUPITER-8'], [1, 0x107, 'SH-101'], [7, 0x107, 'JUNO-106']].map(([model, version, name]) => ({ model, version, name }));
  const nib = (v, n) => Array.from({ length: n }, (_, k) => (v >> (4 * (n - 1 - k))) & 15);
  const slotInfo = (i) => [...nib(0x0132, 4), ...nib(0x136e, 4), ...nib(slots[i].model, 4), ...nib(slots[i].version, 4),
    ...[...slots[i].name.padEnd(16, '\0')].flatMap((c) => nib(c.charCodeAt(0), 2))];
  const xfer = { mode: 0, slot: 0, count: 0, pos: 0, sum: 0, image: null };
  const reset = () => Object.assign(xfer, { mode: 0, count: 0, pos: 0, sum: 0, image: null });
  // test hooks: hangAfter (no flow-control reply once that many records are in), refuseAt (refuse that record)
  const state = { mem, slots, xfer, hangAfter: null, refuseAt: null, banks: [], installs: 0 };
  // user memory as the OS keeps it (doc "Saving over MIDI"): what DT1 writes stays until power-off; the patches written
  // since the last save are flagged; the bank markers make the OS save one slot's bank when exactly the announced
  // number of flagged patches, all in that slot, came in. saved: the value before the first unsaved write.
  Object.assign(state, { saved: new Map(), dirty: new Set(), receiving: null, saves: [], refused: [] });
  state.powerCycle = () => { for (const [a, v] of state.saved) mem.set(a, v); state.saved.clear(); state.dirty.clear(); state.receiving = null; };
  function bankMarker(which, v) {
    if (which === 1) { state.receiving = { n: v }; return; }
    if (which !== 2 || !state.receiving) return;
    const slotsHit = new Set([...state.dirty].map((k) => Number(k.split(':')[0])));
    const n = state.receiving.n;
    state.receiving = null;
    if (slotsHit.size !== 1 || state.dirty.size !== n) { state.refused.push({ slots: [...slotsHit].sort((x, y) => x - y), count: state.dirty.size, expected: n }); return; }
    const slot = [...slotsHit][0];
    for (const a of [...state.saved.keys()]) { const l = M.locate(a); if (l?.kind === 'slot' && l.slot === slot) state.saved.delete(a); }
    for (const k of [...state.dirty]) if (k.startsWith(`${slot}:`)) state.dirty.delete(k);
    state.saves.push(slot);
  }
  function plugout(p) {
    const a = M.a28(p.addr);
    const reply = (data) => [dt1(p.addr + (1 << 21), data)];
    if (a[1] === 0 && a[2] === 2) return reply([[2, 8, 8, 4][a[3]] ?? 0]);
    if (a[1] === 0 && a[2] === 1) return reply(slotInfo(p.data[0] & 3));
    if (a[1] === 0x10 && a[2] === 0 && a[3] === 0) { // START [slot | flags]
      const slot = p.data[0] & 15;
      if (slot > 3) return reply([8]);
      if (xfer.mode) { reset(); return reply([0x64]); }
      Object.assign(xfer, { mode: p.data[0] & 0x40 ? 2 : 1, slot, count: 0, pos: 0, sum: 0, image: new Uint8Array(0x200000) });
      return reply([0]);
    }
    if (a[1] === 0x30 && (a[2] === 0 || a[2] === 1)) { // a flash block: 2^nn bytes, 7-in-8 or a fill
      if (!xfer.mode) return [];
      if (state.refuseAt !== null && xfer.count === state.refuseAt) { reset(); return [dt1(M.A(0x71, 0x30, 0, 0), [1])]; }
      const n = 1 << a[3];
      if (xfer.pos + n > 0x200000) { reset(); return [dt1(M.A(0x71, 0x30, 0, 0), [1])]; }
      const block = a[2] === 0 ? INST.unpack7(p.data, n) : new Uint8Array(n).fill(p.data[0] ? 0xff : 0);
      xfer.image.set(block, xfer.pos);
      for (const b of block) xfer.sum = (xfer.sum + b) & 0xffff;
      xfer.pos += n; xfer.count++;
      return [];
    }
    if (a[1] === 0x30 && a[2] === 3) return state.hangAfter !== null && xfer.count >= state.hangAfter ? [] : reply(nib(xfer.count, 4)); // flow control
    if (a[1] === 0x30 && a[2] === 2) { reset(); return reply([0]); } // abort
    if (a[1] === 0x10 && a[2] === 0 && a[3] === 1) { // END [sum16 as 4 nibbles]
      const want = p.data.reduce((v, x) => (v << 4) | (x & 15), 0);
      let code = 0;
      if (xfer.mode && xfer.sum !== want) code = 3;
      else if (xfer.mode && xfer.pos !== 0x200000) code = 2;
      else if (xfer.mode) {
        const r = INST.regionsOf(xfer.image);
        if (!r[0].sumOk || !r[0].syn) code = 4;
        else if (xfer.mode === 1) { slots[xfer.slot] = { model: r[0].syn.model, version: r[0].syn.version, name: r[0].syn.name }; state.installs++; }
      }
      reset();
      return reply([code]);
    }
    if (a[1] === 0x20 && a[2] === 1) { state.banks.push([a[3], p.data[0]]); bankMarker(a[3], p.data[0]); return []; } // patch bank start / end
    return [];
  }
  // bank select 85 / slot + program change on the patch channel (patch mode): the current patch in the setup block
  // (08-09, 13), the toggle byte 07 (checked on the unit 2026-11-27) and the sound copied into the temporary patch
  const sys = (o, v) => mem.set(M.SYSTEM_BASE + o, v);
  let bankLsb = 0;
  function channelMessage(d) {
    const st = d[0] & 0xf0;
    if (st === 0xb0 && d[1] === 32) bankLsb = d[2] & 3;
    if (st !== 0xc0 || d[1] > 63) return [];
    const slot = bankLsb; const i = d[1];
    const n = slot * 64 + i;
    sys(8, n >> 4); sys(9, n & 15); sys(0x13, slot); sys(7, (mem.get(M.SYSTEM_BASE + 7) ?? 0) ^ 1);
    const from = M.slotBases(slot, i); const to = M.tempBases(0);
    M.FULL.forEach((st2, k) => st2.leaves.forEach(([q, len]) => { for (let j = 0; j < len; j++) mem.set(to[k] + q + j, mem.get(from[k] + q + j) ?? 0); }));
    state.programChanges = (state.programChanges || 0) + 1;
    return [];
  }
  return {
    state,
    handle(d) {
      if (d?.[0] >= 0x80 && d[0] < 0xf0) return channelMessage(d);
      const p = parse(d);
      if (!p) return null;
      if (p.cmd === 0x11) {
        const size = (p.data[0] << 21) | (p.data[1] << 14) | (p.data[2] << 7) | p.data[3];
        const out = [];
        for (const [a, n] of leafStarts) {
          if (a < p.addr || a >= p.addr + size) continue;
          const len = Math.min(n, p.addr + size - a);
          for (let o = 0; o < len; o += 240) out.push([a + o, dt1(a + o, Array.from({ length: Math.min(240, len - o) }, (_, k) => mem.get(a + o + k) ?? 0))]);
        }
        return out.sort((x, y) => x[0] - y[0]).map(([, m]) => m);
      }
      if (p.cmd === 0x12) {
        if ((p.addr >>> 21) === 0x70) return plugout(p);
        const loc = M.locate(p.addr);
        const user = loc && (loc.kind === 'slot' || loc.kind === 'perf');
        p.data.forEach((b, i) => { const a = p.addr + i; if (!mem.has(a)) return; if (user && !state.saved.has(a)) state.saved.set(a, mem.get(a)); mem.set(a, b); });
        if (loc?.kind === 'slot') state.dirty.add(`${loc.slot}:${loc.patch}`);
        return [];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ connections, Branch Library, complete dump
/** What the open ports carry (see the header). */
function link({ input, output } = {}) {
  const name = String(output || input || '');
  if (/SYSTEM-8 CTRL/i.test(name)) return { key: 'ctrl', label: 'USB (SYSTEM-8 CTRL)', short: 'USB CTRL', can: ['sysex', 'pc', 'notes', 'cc'], gap: 5, note: 'Roland SysEx (every read and write), program change and bank select. Checked on the unit.' };
  if (/SYSTEM-8/i.test(name)) return { key: 'usb', label: 'USB (SYSTEM-8)', short: 'USB', can: ['notes', 'cc', 'pc'], note: 'Notes, CC, program change and bank select; the unit ignores DT1 and answers no RQ1 on this port (checked).' };
  return { key: 'din', label: `MIDI (${name || 'DIN'})`, short: 'DIN', can: ['notes', 'cc', 'pc'], note: 'The DIN sockets: notes, CC, program change and bank select. The MIDI chart lists SysEx, but the parameter RQ1/DT1 over DIN is unchecked, so this editor reads and writes only over USB (SYSTEM-8 CTRL).' };
}

const DATA = (raw) => { const p = parse(raw); return p?.ok && p.cmd === 0x12 ? p : null; };
const recognise = (raw) => { const p = DATA(raw); if (!p) return false; const loc = M.locate(p.addr); return !!loc; };

/** Items of a dump: full patches (per slot and patch), performances, the system block. */
function libraryItems(msgs) {
  const groups = new Map();
  for (const m of msgs) {
    const p = DATA(m);
    const loc = p && M.locate(p.addr);
    if (!loc) continue;
    let key;
    if (loc.kind === 'slot') key = `s${loc.slot}:${loc.patch}`;
    else if (loc.kind === 'temp') key = `t${loc.temp}`;
    else if (loc.kind === 'perf') key = `p${loc.perf}`;
    else if (loc.kind === 'tempPerf') key = 'pt';
    else key = 'sys';
    if (!groups.has(key)) groups.set(key, { loc, msgs: [] });
    groups.get(key).msgs.push(m);
  }
  const items = [];
  for (const [key, { loc, msgs: ms }] of groups) {
    if (loc.kind === 'slot' || loc.kind === 'temp') {
      const r = M.fullFrom(ms, initPatch());
      const label = loc.kind === 'temp' ? `Temporary patch (${TARGETS[loc.temp][1]})` : `${['SYSTEM-8', 'PLUG-OUT 1', 'PLUG-OUT 2', 'PLUG-OUT 3'][loc.slot]} ${slotLabel(0, loc.patch)}`;
      items.push({ key, label, name: r ? nameOf(r.data) : '', object: loc.kind === 'slot' && loc.slot > 0 ? 'plugoutpatch' : 'patch', data: r?.data, msgs: ms });
    } else if (loc.kind === 'perf' || loc.kind === 'tempPerf') {
      const d = new Uint8Array(S_PERF.size);
      for (const m of ms) M.place(d, S_PERF, loc.base, DATA(m));
      items.push({ key, label: loc.kind === 'perf' ? `Performance ${slotLabel(0, loc.perf)}` : 'Temporary performance', name: perfNameOf(d), object: 'performance', data: d, msgs: ms });
    } else items.push({ key, label: 'System', name: '', object: 'system', msgs: ms });
  }
  return items;
}
const fromMsgs = (msgs) => M.fullFrom(msgs, initPatch())?.data ?? null;

// One step per bank, so the Branch Library keeps each bank of 64 as one entry (dumpEntries: one entry per step that
// brings sounds). Measured on the unit 2026-11-27 (browser, SYSTEM-8 CTRL): a full patch (96 DT1) comes back in about
// 0.15 s, the whole dump in about 2 minutes.
const bankLabel = (s) => (s ? `PLUG-OUT ${s} patches (64)` : 'SYSTEM-8 patches (64)');
const fullDump = [
  { label: 'System', bytes: (ctx) => rq1(M.SYSTEM_BASE, S_SYSTEM.span, dev(ctx)), expect: 2, timeout: 3000, seconds: 0.3, accept: (raw) => DATA(raw)?.addr >>> 14 === M.SYSTEM_BASE >>> 14 },
  {
    label: 'Performances (64)', bytes: (ctx) => Array.from({ length: 64 }, (_, n) => rq1(M.perfAddr(n), S_PERF.span, dev(ctx))),
    expect: 64 * 12, timeout: 4000, quiet: 4000, seconds: 12,
    accept: (raw) => { const l = DATA(raw) && M.locate(DATA(raw).addr); return l?.kind === 'perf'; },
  },
  ...[0, 1, 2, 3].map((s) => ({
    label: bankLabel(s),
    bytes: (ctx) => Array.from({ length: 64 }, (_, i) => M.FULL.map((st, k) => rq1(M.slotBases(s, i)[k], st.span, dev(ctx)))).flat(),
    expect: 64 * (13 + 17 + 66), timeout: 4000, quiet: 4000, seconds: 30,
    group: bankLabel(s), optional: s > 0,
    accept: (raw) => { const l = DATA(raw) && M.locate(DATA(raw).addr); return l?.kind === 'slot' && l.slot === s; },
  })),
];

const recall = (slot) => (_bank, i, ctx) => [[0xb0 | channel(ctx), 0, 85], [0xb0 | channel(ctx), 32, slot], [0xc0 | channel(ctx), i]];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The current patch of patch mode in the setup block (01 50 00 08-09: slot x 64 + patch; 13: the slot of PATCH;
 *  07: PATCH or PERFORM), or null. */
async function currentPatch(api) {
  const r = await api.g.client.request(Uint8Array.from(rq1(M.SYSTEM_BASE, 0x18, dev(api.ctx))), {
    collect: (_m, raw) => { const p = DATA(raw.raw ?? raw); return !!p && p.addr === M.SYSTEM_BASE; },
    complete: (got) => got.length > 0, timeout: 1500,
  });
  const m = r?.messages?.[0];
  const p = m && DATA(m.raw ?? m);
  if (!p || p.data.length < 0x14) return null;
  return { number: (p.data[8] << 4) | p.data[9], slot: p.data[0x13], perform: p.data[7] };
}
/** Play in a slot list: bank select 85 / slot and the program change, as recall sends them. Over SYSTEM-8 CTRL the
 *  editor then waits until the setup block shows that patch as the current one (patch mode) and writes the sound the
 *  unit has just loaded into its temporary patch back to it (the three structs, unchanged). Reported by the user
 *  (2026-11-30): after a program change that switches PLUG-OUT, the engine sometimes stays silent until a temporary
 *  patch is sent; writing the same values back makes the engine take every value again once it is loaded.
 *  Measured on the unit (2026-12-24, its USB audio): every program change it takes in patch mode flips the setup
 *  block's PATCH or PERFORM byte (07), and while that byte is 1 it plays no note (its own engine and the PLUG-OUTs,
 *  every channel, both USB ports; writing the sound back changes nothing). The same program change once more puts the
 *  byte back to 0, so Play sends it again when the unit shows 1. */
async function playSlot(api, slot, i) {
  const select = () => api.send(recall(slot)(slot, i, api.ctx));
  select();
  if (!api.g?.client?.request || (api.g.can && !api.g.can('sysex'))) return; // USB (SYSTEM-8) or DIN: the program change only
  const want = slot * 64 + i;
  const label = `${slot ? `PLUG-OUT ${slot}` : 'SYSTEM-8'} ${slotLabel(0, i)}`;
  const shown = async (ok) => {
    let cur = null;
    for (let t = 0; t < PLAY_POLL.tries && !(cur && ok(cur)); t++) { await wait(t ? PLAY_POLL.ms : PLAY_POLL.ms / 2); cur = await currentPatch(api).catch(() => null); }
    return cur;
  };
  let cur = await shown((c) => c.number === want);
  if (cur?.number !== want) {
    api.toast(`The SYSTEM-8 did not show ${label} as its patch: in patch mode it takes the program change on SYSTEM: MIDI Patch Ch (the editor's channel) with Rx Prog Chg and Rx Bank Sel on.`, 'warn', 9000);
    return;
  }
  if (cur.perform === 1) {
    await wait(PLAY_SETTLE_MS);
    select();
    cur = await shown((c) => c.number === want && c.perform === 0);
    if (cur?.perform !== 0) {
      api.toast(`The SYSTEM-8 plays no note after this program change. Select ${label} on the unit.`, 'warn', 9000);
      return;
    }
  }
  await wait(PLAY_SETTLE_MS);
  const bases = M.tempBases(0);
  const d = await M.readFull(api.g.client, bases, dev(api.ctx), initPatch());
  api.send(M.fullMessages(bases, d, dev(api.ctx)), 'play:refresh');
}
/** How long Play waits after the switch before it writes the sound back (engine load; a guess to check on the unit). */
let PLAY_SETTLE_MS = 400;
const PLAY_POLL = { tries: 20, ms: 200 }; // up to 4 s for the switch
const PANEL_LAYOUT = ['LFO', 'OSC1', 'OSC2', 'OSC3', 'Mixer', 'Pitch', 'Filter', 'Amp', 'Effects', 'Control', 'Bend / mod', 'Arpeggio / keyboard', 'Routing', ...SOUND_GROUPS].map((group) => ({ group }));

/**
 * The Generator page's settings (queue row 62) for a SYSTEM-8 or PLUG-OUT patch: parts as the page's cards in layout
 * order (the step sequencer's settings and steps one part); left alone: the values the engine keeps off its panel and
 * menus (an engine's "Off the panel" card, the SYSTEM-8's MOD ID / MOD PRM), the notes and rating (the unit keeps
 * neither) and what the page shows only (recorded knob moves, step notes); the high-resolution LFO rate and cutoff made
 * within the step of their panel value (the unit's own patches keep them at panel value / 255). Sent as the page sends:
 * the whole sound to the temporary patch once, then each change as its DT1 (or the whole sound when quicker).
 */
export function s8Generator(params, layout) {
  const byOffset = (o) => params.find((p) => p.offset === o && p.section === 'panel' && !p.hidden);
  const FINE = { lfo_rate_h: byOffset(4), filter_cutoff_h: byOffset(58) };
  const LEFT = new Set(['Off the panel', 'Notes and rating', 'Name', 'Name (unused)', 'Recorded knobs']);
  const groups = layout.map((l) => l.group).filter((g) => !LEFT.has(g) && g !== 'Steps');
  return {
    parts: groups.map((g) => ({ key: g.toLowerCase().replace(/\W+/g, '-'), label: g, groups: g === 'Step sequencer' ? [g, 'Steps'] : [g] })),
    exclude: (p) => LEFT.has(p.group) || /^x_mod_(id|prm)_\d$/.test(p.key),
    range: (p, d) => {
      const panel = FINE[p.key];
      if (!panel) return null;
      const v = readParam(d, panel) * 100;
      return { min: v, max: Math.min(p.max ?? 25500, v + 99) };
    },
    shorter: 'time',
  };
}
const SECTIONS = [{ key: 'panel', label: 'Panel' }, { key: 'effects', label: 'Effects / more' }, { key: 'chord', label: 'Chord memory' }, { key: 'seq', label: 'Step sequencer' }];
// Checked on the unit 2026-11-27 with two power cycles (tools/system8/persist_test.py): DT1 writes into user memory,
// plain or a whole bank between the patch-bank brackets with flag 1 or flag 0 (Roland's plugin), before or after the
// brackets, in the SYSTEM-8 slot and in PLUG-OUT slots, were all gone: the unit keeps them until it is switched off.
const KEEP_NOTE = 'The SYSTEM-8 keeps what Store writes only until it is switched off: to keep a patch or performance, select it on the unit and press WRITE. To keep all of them in one step, use "Save to SD card..." with "Everything, for RESTORE".';
const STORE_NOTE = `Store writes the sound (patch, effects/chord memory and step sequencer structs) into user memory over SYSTEM-8 CTRL, the way Roland's plugin writes patches. ${KEEP_NOTE} Play sends bank select 85/0-3 and a program change (taken on both USB ports); over SYSTEM-8 CTRL it then waits for the unit to switch and sends the loaded sound back to its temporary patch, so a newly loaded PLUG-OUT engine takes every value.`;

// "Save to SD card..." (roland-system8-sd.js): the PLUG-OUTs the editor knows, for a patch whose slot is unknown
const engineList = async () => Object.values((await import('./roland-system8-plugouts.js')).ENGINES).map(({ model, version, name }) => ({ model, version, name }));
const saveToCard = async (api, page) => SD.saveAction(api, { page, engines: await engineList(), initSound: initPatch });
const SD_TITLE = 'Write a file the SYSTEM-8 can load from its SD card (UTILITY: IMPORT loads one patch at a time into the edit buffer; WRITE on the unit keeps it. A file with everything is kept in one step by UTILITY: RESTORE)';

export default {
  engines: INST.SYSTEM8_ENGINES,
  unitSetup: [...SYSTEM8_SETUP,
    { name: 'Upper Ch and Lower Ch', value: 'the channels to play the two parts on', where: 'SYSTEM settings, MIDI', need: 'playing a performance from here.' },
  ],
  credits: { text: 'Installing a PLUG-OUT was made possible by the notes and tools of the roland-plugout-reveng project by Emilio Norrmann. Thanks for them.', link: 'roland-plugout-reveng', href: 'https://github.com/enorrmann/roland-plugout-reveng' },
  coverage: 'SYSTEM-8 engine sounds in full: the panel values, name, arpeggio and patch cords (patch struct), the effect details, chord memory, velocity sensitivities, patch tempo, comment and rating (patch2) and the 64-step sequencer (patch3); every value with the range and screen text of the OS 1.32 parameter catalog (the lists of the engine from its region 0), every byte a parameter or a slot the OS reserves; temporary patch (patch mode, upper and lower part) read and live edits; user memory A-1..H-8 read, store and recall; the 64 performances, every byte from the OS catalog (common, parts, CV/GATE OUT, INPUT and its effects, name); the setup block (01 50, the current state of the unit); the patch memory of the PLUG-OUT slots (raw here, each engine has its own editor: SYSTEM-8 PLUG-OUT JUPITER-8 ...); PLUG-OUT containers (Code8_<slot>.Dat) in the Branch Library, installed into slot 1-3 by the OS protocol (flow control, reply codes, abort) with the patch bank restored afterwards, and slot backups (container + 64 patches), and installed from the Head Library; the SD-card patch and performance exports (.s8p, .s8f) written by Save to SD card in the OS format (checked byte for byte against the Roland factory bank; the unit imports one patch at a time into the edit buffer); complete dump, Branch Library items, translator. The SYSTEM menu settings have no SysEx address (OS catalog).',
  sysex: { manufacturer: [0x41], model: M.MODEL, deviceIdDefault: M.DEV },
  // only "SYSTEM-8 CTRL" answers SysEx; "SYSTEM-8" is the plain MIDI port (notes, CC, program change)
  ports: { input: /SYSTEM-8 CTRL/i, output: /SYSTEM-8 CTRL/i },
  link,
  linkNeeds: { sysex: 'the USB connection SYSTEM-8 CTRL (choose it as input and output)' },
  minGap: 5,
  recognise,
  isOwn: M.isS8,
  isRequest: (raw) => parse(raw)?.cmd === 0x11,
  libraryItems,
  fullDump,
  fullDumpPace: 'The unit answers each struct at once over USB; a sound is 96 messages (patch, effects, step sequencer); a bank of 64 is one step.',
  // PLUG-OUT containers (Code8_<slot>.Dat) in the Branch Library: install into a slot, back the slot up
  // (roland-system8-install.js)
  files: [{
    kind: 'plugout', label: 'PLUG-OUT container', accept: '.dat,.Dat', ext: '.Dat',
    identify: (bytes, filename) => INST.identify(bytes, filename),
    actions: [
      { label: 'Install...', needs: 'sysex', headLibrary: true, title: 'Install this PLUG-OUT into the slot it is built for over SYSTEM-8 CTRL (a background transfer of about 25 s), then restore a patch bank if you select one', run: (api, entry, opts) => INST.installAction(api, entry, opts) },
      { label: 'Back up this slot', needs: 'sysex', title: 'Save the container of the PLUG-OUT in the slot this file is built for and the 64 patches of that slot in the Branch Library', run: (api, entry) => INST.backupAction(api, INST.readContainer(entry.bytes).slot) },
    ],
  }],
  simulate,
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', size: FULL_SIZE, autoLoad: true, needs: 'sysex',
      init: initPatch,
      fetch: (api) => readFullAt(api, M.tempBases(unit.target)),
      target: { label: 'Temporary area', title: 'Which temporary patch the page reads and edits', options: () => TARGETS, value: () => unit.target, set: (v) => { unit.target = Number(v); } },
      params: PARAMS,
      sections: SECTIONS,
      sectionLabel: 'Section',
      sendParam,
      name: nameOf,
      setName,
      nameField: s8NameField(NAME_AT, NAME_KEYS, sendParam),
      layout: PANEL_LAYOUT,
      groupInfo: SOUND_GROUP_INFO,
      cols: 4,
      note: 'Every change is sent at once to the temporary patch over SYSTEM-8 CTRL. Press WRITE on the unit to keep it.',
      actions: [
        { label: 'Save to SD card...', title: SD_TITLE, run: (api) => saveToCard(api, 'patch') },
      ],
      sendAll: { label: 'Send to temporary patch', needs: 'sysex', title: 'Write the whole sound (all three structs) into the temporary area', build: (data, ctx) => M.fullMessages(M.tempBases(unit.target), data, dev(ctx)) },
      generator: s8Generator(PARAMS, PANEL_LAYOUT),
      toSyx: (data, ctx) => M.fullMessages(M.tempBases(0), data, dev(ctx)),
      fromSyx: fromMsgs,
      toCommon: (d) => TR.toCommon(d),
      fromCommon: (c, base) => TR.fromCommon(c, base),
      slots: {
        label: 'SYSTEM-8 patches', banks: [[0, 'SYSTEM-8']], count: 64, slotLabel,
        namesOnOpen: true, needs: 'sysex', recallNeeds: 'pc', storeNeeds: 'sysex',
        name: nameOf,
        writable: () => true,
        fetch: (api, _bank, i) => readFullAt(api, M.slotBases(0, i)),
        fetchName: (api, _bank, i) => readName(api, M.slotPatchAddr(0, i)),
        recall: recall(0),
        play: (api, _bank, i) => playSlot(api, 0, i),
        store: (_bank, i, ctx, data) => M.fullMessages(M.slotBases(0, i), data, dev(ctx)),
        note: () => STORE_NOTE,
      },
    },
    {
      key: 'plugoutpatch', page: 'PLUG-OUT patches', icon: '♫', label: 'PLUG-OUT patch', size: FULL_SIZE, needs: 'sysex',
      init: initPatch,
      params: [],
      name: nameOf,
      setName,
      nameField: s8NameField(NAME_AT, undefined, null),
      note: 'The patch memory of PLUG-OUT slots 1-3: each patch read and stored whole (its three structs) as raw data. Each PLUG-OUT has its own pages: select it under SYSTEM-8 in the sidebar. Names use the same 16 characters at 0x80. PLUG-OUT containers (Code8_<slot>.Dat) are kept and installed on the Branch Library page.',
      actions: [
        { label: 'Install a PLUG-OUT from the Head Library...', needs: 'sysex', title: 'Select a PLUG-OUT file kept in the Head Library and install it into the slot it is made for (the same install as on the Branch Library page)', run: (api) => INST.installFromHeadLibraryAction(api) },
        { label: 'Save to SD card...', title: SD_TITLE, run: (api) => saveToCard(api, 'plugout') },
        { label: 'Import default patches...', needs: 'sysex', title: 'Replace the 64 patches of a slot by a patch bank file of its plug-in, or by a backup in the Branch Library', run: (api) => PRESETS.patchesAction(api, { source: 'file' }) },
        { label: 'Fill with basic sounds...', needs: 'sysex', title: 'Replace the 64 patches of a slot by 64 copies of the basic sound of its PLUG-OUT', run: (api) => PRESETS.patchesAction(api, { source: 'basic' }) },
        { label: 'Back up a PLUG-OUT slot...', needs: 'sysex', title: 'Save the container of a slot (from the Branch Library or the Roland Cloud file) and its 64 patches in the Branch Library', run: (api) => INST.backupAction(api) },
        { label: 'Show the PLUG-OUT slots', needs: 'sysex', title: 'Read the slot records (70 00 01 00): which PLUG-OUT and version each slot holds', run: async (api) => { const u = await INST.readSlots(api); api.toast(`OS ${INST.versionText(u.os)}: ${u.slots.map((s) => `${s.slot ? `PLUG-OUT ${s.slot}` : 'slot 0'} ${INST.slotText(s)}`).join(', ')}`, 'info', 10000); return u; } },
      ],
      toSyx: (data, ctx) => M.fullMessages(M.slotBases(1, 0), data, dev(ctx)),
      fromSyx: fromMsgs,
      toCommon: (d) => TR.rawToCommon(d),
      fromCommon: (c, base) => TR.rawFromCommon(c, base),
      slots: {
        label: 'PLUG-OUT slots', banks: [[1, 'PLUG-OUT 1'], [2, 'PLUG-OUT 2'], [3, 'PLUG-OUT 3']], count: 64, slotLabel,
        namesOnOpen: true, needs: 'sysex', recallNeeds: 'pc', storeNeeds: 'sysex',
        name: nameOf,
        writable: () => true,
        fetch: (api, bank, i) => readFullAt(api, M.slotBases(bank, i)),
        fetchName: (api, bank, i) => readName(api, M.slotPatchAddr(bank, i)),
        recall: (bank, i, ctx) => recall(bank)(bank, i, ctx),
        play: (api, bank, i) => playSlot(api, bank, i),
        store: (bank, i, ctx, data) => M.fullMessages(M.slotBases(bank, i), data, dev(ctx)),
        note: () => 'A PLUG-OUT patch belongs to the engine installed in its slot: store it only into a slot that holds the same PLUG-OUT. ' + STORE_NOTE,
      },
    },
    {
      key: 'performance', page: 'Performance', icon: '◫', label: 'Performance', size: S_PERF.size, needs: 'sysex',
      init: initPerf,
      fetch: (api) => readPerf(api, -1),
      params: PERF_PARAMS,
      sections: [{ key: 'common', label: 'Common' }, { key: 'upper', label: 'Upper part' }, { key: 'lower', label: 'Lower part' }, { key: 'cv', label: 'CV/GATE OUT' }, { key: 'input', label: 'INPUT' }],
      // the two parts of a performance; their MIDI channels (SYSTEM: MIDI Upper Ch / Lower Ch) are SYSTEM menu
      // settings, which have no SysEx address (OS catalog): set on the unit
      multi: {
        page: 'Parts (MIDI channels)', label: 'Parts', count: 2, section: (i) => ['upper', 'lower'][i], partLabel: (i) => ['Upper', 'Lower'][i],
        columns: [
          { label: 'Patch', params: ['PART Slot', 'PART Memory'], role: 'patch' },
          { label: 'Model', params: ['PART Model'] },
          { label: 'On', params: ['PART SW'], role: 'on' },
          { label: 'Mute', params: ['Mute'] },
          { label: 'Level / pan', params: ['Level', 'Pan'] },
          { label: 'Octave / transpose / fine', params: ['Octave', 'Transpose', 'Fine Tune'] },
          { label: 'Key range', params: ['Range Lower', 'Range Upper'] },
          { label: 'Receive', params: ['Rx Bend', 'Rx Mod', 'Rx Hold', 'Rx Express'] },
        ],
        on: (i, d) => readParam(d, PERF_PARAMS.find((p) => p.key === `${['up', 'lw'][i]}_part_sw`)) === 1,
        note: 'A performance plays an upper and a lower part (DUAL or SPLIT: Perf Mode, Range Lower / Upper). The parts receive on the SYSTEM: MIDI Upper Ch and Lower Ch, which the SYSTEM-8 keeps out of its SysEx map (no editor can read or set them): set them on the unit. Changes go to the temporary performance.',
      },
      groupInfo: { Common: { table: false }, INPUT: { table: true, note: 'The INPUT leaf: byte meanings still to be confirmed (see the doc).' } },
      sendParam: (p, _v, data, ctx) => alignedDT1(S_PERF, 4, M.TEMP_PERF, p.offset, p.nibbles || p.size || 1, data, dev(ctx)),
      name: perfNameOf,
      setName: setPerfName,
      nameField: s8NameField(PL(10, 0), Array.from({ length: 16 }, (_, i) => `pname${i}`), (p, _v, data, ctx) => alignedDT1(S_PERF, 4, M.TEMP_PERF, p.offset, p.nibbles, data, dev(ctx))),
      note: 'Changes go to the temporary performance (04 00 00 00). The two patches it plays are referenced by model button and number.',
      actions: [{ label: 'Save to SD card...', title: SD_TITLE, run: (api) => saveToCard(api, 'performance') }],
      sendAll: { label: 'Send to temporary performance', needs: 'sysex', build: (data, ctx) => perfMessages(-1, data, ctx) },
      toSyx: (data, ctx) => perfMessages(-1, data, ctx),
      fromSyx: (msgs) => { const d = initPerf(); let any = false; for (const m of msgs) { const p = DATA(m); const l = p && M.locate(p.addr); if (l && l.struct === S_PERF && M.place(d, S_PERF, l.base, p)) any = true; } return any ? d : null; },
      toCommon: (d) => TR.perfToCommon(d, PERF_PARAMS),
      fromCommon: (c, base) => TR.perfFromCommon(c, base, PERF_PARAMS),
      slots: {
        label: 'Performances', banks: [[0, 'Performances']], count: 64, slotLabel,
        namesOnOpen: true, needs: 'sysex', recallNeeds: 'pc', storeNeeds: 'sysex',
        name: perfNameOf,
        writable: () => true,
        fetch: (api, _bank, i) => readPerf(api, i),
        recall: (_bank, i, ctx) => [[0xc0 | channel(ctx), i]],
        store: (_bank, i, ctx, data) => perfMessages(i, data, ctx),
        note: () => `Play sends a program change on the Perf Ch (SYSTEM: MIDI), set here as the device channel. Store writes the performance into memory over SYSTEM-8 CTRL. ${KEEP_NOTE}`,
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System (Setup Common)', size: S_SYSTEM.size, needs: 'sysex', notLive: true,
      init: () => { const d = new Uint8Array(S_SYSTEM.size); for (const p of SYSTEM_PARAMS) if (p.osDefault !== undefined) writeParam(d, p, p.osDefault); writeParam(d, SYSTEM_PARAMS[0], 2); return d; },
      fetch: (api) => M.readStruct(api.g.client, S_SYSTEM, M.SYSTEM_BASE, new Uint8Array(S_SYSTEM.size), dev(api.ctx)),
      params: SYSTEM_PARAMS,
      groupInfo: { 'Setup Common': { note: 'The current state of the unit as the OS keeps it (Setup Common, 01 50 00 00). The SYSTEM menu settings are not reachable by SysEx.' }, Reserved: { table: true } },
      warning: 'This block is the current state of the unit (current patch, flags), not the SYSTEM menu: nothing is sent unless you press Send. The SYSTEM menu (Device ID, MIDI, Rx Edit Data ...) has no SysEx address.',
      sendAll: { label: 'Send setup block', needs: 'sysex', build: (data, ctx) => M.structMessages(S_SYSTEM, M.SYSTEM_BASE, data, dev(ctx)) },
      toSyx: (data, ctx) => M.structMessages(S_SYSTEM, M.SYSTEM_BASE, data, dev(ctx)),
      fromSyx: (msgs) => { const d = new Uint8Array(S_SYSTEM.size); let any = false; for (const m of msgs) { const p = DATA(m); if (p && M.place(d, S_SYSTEM, M.SYSTEM_BASE, p)) any = true; } return any ? d : null; },
    },
  ],
};

export const _test = { simulate, LEAVES, PARAMS, PERF_PARAMS, initPatch, initPerf, libraryItems, link, unit, playSlot, setPlaySettle: (ms, poll) => { PLAY_SETTLE_MS = ms; Object.assign(PLAY_POLL, poll || {}); } };
/** What the PLUG-OUT engine editors (roland-system8-engines.js) share with this definition. */
export const SHARED = { unit, TARGETS, sendParam, readFullAt, readName, simulate, link, DATA, recall, playSlot, currentPatch, SECTIONS, STORE_NOTE, slotLabel, dev, initPatch, PARAMS, SOUND_GROUP_INFO, SOUND_GROUPS, s8Generator };
