// The settings of a KingKORG family program and its global data, from the parameter records of the OS (korg-king-data.js).
// kingParams(T) builds them for a model T: { oscTypes, dwgs, pcm, mic (the first DWGS wave, the first PCM wave, the mic
// input), withoutGlobals (sets of ROWS it has not), lists (its own texts, by the names in LISTS), labels (its own names of
// settings, as in LABELS) }; see korg-kingkorg.js and korg-kingkorg-neo.js.

import { readText } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { ROWS, LISTS, CONTROLS, EFFECTS } from './korg-king-data.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const s8 = (b) => (b > 127 ? b - 256 : b);
export const AT = { voiceMode: 13, bChannel: 14, split: 15, timbre: [16, 124], patch: [100, 208], fx: 232, vocoder: 244, arp: 296, key: 312 };
export const OSC = [12, 20, 28]; // in a timbre: type, semitone, tune, control 1, control 2
/** The number of a set of ROWS in a change message; a timbre and its patches have one for each timbre. */
const IDS = { common: [0], key: [1], timbre: [2, 4], patch: [3, 5], fx: [6], vocoder: [7], arp: [8] };
export const progLabel = (n) => String(n + 1).padStart(3, '0');

// ------------------------------------------------------------------ texts
const textOf = (spec, min, lists = LISTS) => (spec === '' ? String : spec === '+' ? signed : (v) => lists[spec][v - min] ?? String(v));
/** Amounts in uneven steps (Hz, cents, times) are knobs with their texts, names are lists. */
const isAmount = (l) => l.length > 24 && l.filter((t) => /^([+-]?|[LRH])\d/.test(t)).length > l.length / 2;
function shape(spec, min, max, lists) {
  const f = textOf(spec, min, lists);
  return spec && spec !== '+' && !isAmount(lists[spec]) ? { options: range(max - min + 1, (i) => [min + i, f(min + i)]) } : { format: f };
}

// ------------------------------------------------------------------ names, groups, help
const GROUPS = {
  timbre: [[4, 'Voice'], [12, 'Pitch'], [17, 'Oscillator 1'], [22, 'Oscillator 2'], [27, 'Oscillator 3'], [30, 'Mixer'], [38, 'Filter'], [42, 'Amp'], [47, 'Filter EG'], [52, 'Amp EG'], [57, 'LFO1 (Filter)'], [62, 'LFO2 (Pitch)']],
  fx: [[3, 'Pre FX'], [7, 'Mod FX'], [11, 'Reverb / Delay']],
  vocoder: [[1, 'Vocoder'], [3, 'Carrier'], [8, 'Modulator'], [14, 'Vocoder Filter'], [30, 'Formant Hold'], [34, 'Vocoder Amp']],
  arp: [[11, 'Arpeggiator'], [19, 'Arpeggio Steps']],
  gcommon: [[6, 'Tuning'], [16, 'Panel']], gmidi: [[4, 'MIDI'], [7, 'MIDI Sources'], [12, 'MIDI Filter']],
  gfoot: [[1, 'Damper'], [6, 'Pedal and Switch']],
};
const ONE = { common: 'Program', key: 'Program', gtune: 'User Key Tune', geq: 'EQ and Tube', gtube: 'EQ and Tube', gcv: 'CV and Gate', gcc: 'Control Changes', gfav: 'Favorites' };
const groupOf = (set, i) => (GROUPS[set] ? GROUPS[set].find(([to]) => i < to)[1] : ONE[set]);
const LABELS = {
  'common/Timb.B MIDI Ch': 'MIDI Channel', 'timbre/Unison SW': 'Unison', 'timbre/P.Bend Range': 'Bend Range', 'timbre/Porta. On/Off': 'Portamento', 'timbre/Porta. Time': 'Portamento Time',
  'timbre/Filter Type': 'Type', 'timbre/Attack Time': 'Attack', 'timbre/Decay Time': 'Decay', 'timbre/Sustain Level': 'Sustain', 'timbre/Release Time': 'Release', 'timbre/Level Velo.Int.': 'Velocity Int',
  'timbre/KeyTrack': 'Key Track', 'timbre/Velo Sens': 'Velocity Sens', 'timbre/KeySync': 'Key Sync', 'timbre/TempoSync': 'Tempo Sync', 'timbre/SyncNote': 'Sync Note',
  'fx/SW': 'Timbres', 'vocoder/SW': 'Vocoder', 'arp/SW': 'Arpeggiator', 'gfoot/Assignable Type': 'Connected', 'gfoot/Pedal Function': 'Pedal Function',
  'gcommon/Brightness(Main)': 'Light Main', 'gcommon/Brightness(Osc)': 'Light Osc', 'gcommon/Brightness(Flt)': 'Light Filter', 'gcc/EG Low Gain': 'EQ Low Gain',
};
const HELP = {
  'common/Voice Mode': 'Single: timbre A alone. Layer: both timbres. Split: A below the split key, B from it on.',
  'common/Timb.B MIDI Ch': 'Where timbre B is played over MIDI; Global: with timbre A.',
  'common/Split Key': 'The lowest key of timbre B.',
  'key/Keyboard Response': 'Norm: keys with velocity. Shlw, Deep: quick keys that always play velocity 64.',
  'timbre/Analog Tuning': 'How uneven the pitch of the notes is, as in an analog synth.',
  'timbre/Punch Level': 'Lifts the start of each note.',
  'timbre/Unison Spread': 'How wide the unison voices stand in the stereo picture.',
  'timbre/LFO2 & JS+Y': 'The depth of LFO2 with the joystick pushed up.',
  'timbre/LFO1 & JS-Y': 'The depth of LFO1 with the joystick pulled down.',
  'fx/SW': 'Which timbres go through the effect.',
  'vocoder/E.F. Sens': 'How fast the vocoder follows the voice. Hold: it keeps the levels under Formant Hold.',
  'vocoder/HPF Gate': 'Enable: the high tones of the voice pass only while timbre A plays.',
  'arp/Resolution': 'The length of a step.',
  'gcommon/Position': 'Where Transpose and Velocity Curve work: after the keyboard, or before the sound generator (notes over MIDI too).',
  'gcommon/Brightness(Main)': 'Brightness(Main) on the unit: the main display.', 'gcommon/Brightness(Osc)': 'Brightness(Osc) on the unit: the oscillator displays.', 'gcommon/Brightness(Flt)': 'Brightness(Flt) on the unit: the filter display.',
  'gcommon/Page Jump': 'On: the display goes to the page of the knob that is turned.',
  'gmidi/MIDI1 Ctrl Src': 'What the patch source MIDI1 is.', 'gmidi/MIDI2 Ctrl Src': 'What the patch source MIDI2 is.', 'gmidi/MIDI3 Ctrl Src': 'What the patch source MIDI3 is.',
  'gcv/CVGate Mode': 'monotribe and MS-20 set the other three for these instruments.',
};
const KEEPS = 'Set it on the unit: it keeps its own setting when the global settings are sent.';
/** What the unit keeps of its own when it is sent global settings (seen in its OS): byte -> its setting. */
export const KEPT = [13, 16, 18, 27];
const PROTECT = 14;

/** A type of an oscillator or effect starts with these values, as on the unit. */
const START = { 'Noise Decay': 127, 'LPF Cutoff': 127, 'Mod Harmonics': 1 };
const FX_START = { pre: [[64], [64], [64], [0], [0], [64]], mod: [[64, 3], [64, 64], [127, 80], [31, 103], [0, 60], [64, 0]], rev: [[64, 64], [64, 64], [64, 64], [25, 64], [25, 92], [25, 36]] };
const FX_BLOCKS = [['pre', 0, [2]], ['mod', 3, [5, 6]], ['rev', 7, [9, 10]]];

/** The two controls of oscillator type `type` of a model: [name, min, max, texts] or null. */
export const controlsOf = (M, type) => CONTROLS[type < M.dwgs ? type : type < M.pcm ? 33 : type < M.mic ? 0 : 34];
/** The value a control starts with when its function is new. */
export const startOf = (c) => (START[c[0]] ?? 0) & 255;
/** The places of the six oscillator types in a program. */
export const TYPES_AT = AT.timbre.flatMap((b) => OSC.map((o) => b + o));

export function writeValue(d, p, v) {
  if (p.set) { p.set(d, v); return d; }
  if (p.size === 2) { d[p.offset + (p.littleEndian ? 0 : 1)] = v & 255; d[p.offset + (p.littleEndian ? 1 : 0)] = (v >> 8) & 255; return d; }
  if (p.bits) { d[p.offset] = (d[p.offset] & ~(1 << p.shift)) | (v << p.shift); return d; }
  d[p.offset] = v & 255; return d;
}

export function kingParams(T) {
  const controls = (type) => controlsOf(T, type), lists = { ...LISTS, ...T.lists };
  /** False for a program with waves this model has not: it is another model's. */
  const fits = (d) => TYPES_AT.every((at) => d[at] < T.oscTypes.length);
  const when = (test) => ({ dynamic: (d) => (test(d) ? {} : { hidden: true }) });

  /** An oscillator's Type and its controls: what they do follows the type. */
  function oscParam(set, i, base) {
    const o = OSC[Math.floor((i - 12) / 5)], k = (i - 12) % 5, at = base + o;
    if (k === 0) {
      return {
        options: T.oscTypes.map((t, v) => [v, t]), max: T.oscTypes.length - 1,
        help: 'The controls start again when they get another function.',
        set: (d, v) => { const was = controls(d[at]), now = controls(v); d[at] = v; now.forEach((c, j) => { if (c && String(c) !== String(was[j])) d[at + 3 + j] = startOf(c); }); },
        alsoSend: (d) => controls(d[at]).flatMap((c, j) => (c ? [[i + 3 + j, c[1] < 0 ? s8(d[at + 3 + j]) : d[at + 3 + j]]] : [])),
      };
    }
    if (k < 3) return when((d) => d[at] > 0);
    const j = k - 3;
    return {
      min: -63, max: 127, format: undefined, options: undefined,
      dynamic: (d) => { const c = controls(d[at])[j]; return c ? { label: c[0], min: c[1], max: c[2], ...(c[3] ? { format: textOf(c[3], c[1]) } : {}) } : { hidden: true }; },
      get: (d) => { const c = controls(d[at])[j], b = d[at + 3 + j]; return c ? clamp(c[1] < 0 ? s8(b) : b, c[1], c[2]) : 0; },
      set: (d, v) => { const c = controls(d[at])[j]; if (c) d[at + 3 + j] = clamp(v, c[1], c[2]) & 255; },
    };
  }
  function fxParam(i) {
    const [kind, first, knobs] = FX_BLOCKS.find(([, , list]) => i <= list[list.length - 1]), b = AT.fx;
    if (i === first) {
      return {
        help: 'A type starts with its own settings.',
        set: (d, v) => { if (d[b + i] === v) return; d[b + i] = v; knobs.forEach((k, j) => { d[b + k] = FX_START[kind][v][j]; }); },
        alsoSend: (d) => knobs.map((k) => [k, d[b + k]]),
      };
    }
    const j = knobs.indexOf(i);
    return j < 0 ? null : { dynamic: (d) => { const [label, , , spec] = EFFECTS[kind][d[b + first]]?.[j] ?? EFFECTS[kind][0][j]; return { label, format: textOf(spec, 0) }; } };
  }
  function special(set, i, base) {
    if (set === 'timbre') {
      if (i >= 12 && i < 27) return oscParam(set, i, base);
      if (i === 2 || i === 3) return when((d) => d[base + 1] > 0);
      if (i === 53 || i === 58) return when((d) => !d[base + (i === 53 ? 71 : 79)]);
      if (i === 56 || i === 61) return when((d) => !!d[base + (i === 56 ? 71 : 79)]);
    }
    if (set === 'fx') return fxParam(i);
    if (set === 'common' && i === AT.bChannel) return when((d) => d[AT.voiceMode] > 0);
    if (set === 'common' && i === AT.split) return when((d) => d[AT.voiceMode] === 2);
    // the unit takes a single change of these wrongly: the whole program goes instead (docs)
    if (set === 'vocoder' && i >= 14 && i < 30) return { label: `Band ${i - 13}`, control: 'number', whole: true, help: 'The level of this band that the vocoder holds.', ...when((d) => d[AT.vocoder + 13] === 127) };
    if (set === 'arp' && i === 1) return { littleEndian: true, control: 'number' };
    if (set === 'arp' && i > 10) return { label: `Step ${i - 10}` };
    if (set === 'gcommon') return i === 15 ? when((d) => d[6] > 0) : i === 12 ? { readOnly: true, help: 'Set it on the unit. On: it refuses everything that is stored.' } : null;
    if (set === 'gtune') return when((d) => d[4] === 9);
    if (set === 'gfoot' && i > 1) return when((d) => (i === 2 ? !d[93] : !!d[93]));
    if (set === 'gcv' && i) return when((d) => d[120] === 2);
    if (set === 'gcc') return { control: 'list', options: [[-1, 'Off'], ...range(96, (v) => [v, `CC ${v}`]), ...range(18, (v) => [102 + v, `CC ${102 + v}`])] };
    if (set === 'gfav') return { littleEndian: true, control: 'list', ...programList({ object: 'program', count: T.programs, label: progLabel, slot: (v) => [Math.floor(v / 100), v % 100] }) };
    return null;
  }
  const make = ([set, i, at, size, bit, min, max, name, spec], { key, base = 0, section, id }) => {
    const label = T.labels?.[`${set}/${name}`] ?? LABELS[`${set}/${name}`] ?? name.replace(/^Osc(?=\d Level)/, 'Osc ');
    const p = { key: `${key}_${i}`, offset: base + at, label, group: set === 'geq' && T.withoutGlobals?.includes('gtube') ? 'EQ' : groupOf(set, i), section, min, max, ...shape(spec, min, max, lists) };
    if (id !== undefined) { p.id = id; p.sub = i; }
    if (HELP[`${set}/${name}`]) p.help = HELP[`${set}/${name}`];
    if (size === 2) p.size = 2; else if (bit >= 0) Object.assign(p, { shift: bit, bits: 1 }); else if (min < 0) p.signed = true;
    Object.assign(p, special(set, i, base));
    if (KEPT.includes(p.offset) && set[0] === 'g') Object.assign(p, { readOnly: true, help: KEEPS });
    return p;
  };
  const rows = (set) => ROWS.filter((r) => r[0] === set);
  const patches = (t) => rows('patch').map((r) => { const p = make(r, { key: `t${t + 1}p`, base: AT.patch[t], section: `t${t + 1}`, id: IDS.patch[t] }); p.label = `Patch ${Math.floor(r[1] / 3) + 1} ${p.label}`; p.group = 'Virtual Patches'; return p; });
  const common = rows('common').filter((r) => r[1] > 11).map((r) => make(r, r[1] === AT.bChannel ? { key: 'c', section: 't2', id: 0 } : { key: 'c', section: 'common', id: 0 }));
  common.find((p) => p.sub === AT.bChannel).group = 'Voice';

  const PROGRAM = [
    ...common.filter((p) => p.section === 'common'), ...rows('key').map((r) => make(r, { key: 'k', section: 'common', id: 1 })),
    ...[0, 1].flatMap((t) => [...rows('timbre').map((r) => make(r, { key: `t${t + 1}`, base: AT.timbre[t], section: `t${t + 1}`, id: IDS.timbre[t] })), ...patches(t)]),
    ...common.filter((p) => p.section === 't2'),
    ...rows('fx').map((r) => make(r, { key: 'fx', base: AT.fx, section: 'fx', id: 6 })), ...rows('vocoder').map((r) => make(r, { key: 'v', base: AT.vocoder, section: 'vocoder', id: 7 })),
    ...rows('arp').map((r) => make(r, { key: 'a', base: AT.arp, section: 'arp', id: 8 })),
  ];
  const SECTIONS = [{ key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre A' }, { key: 't2', label: 'Timbre B' }, { key: 'fx', label: 'Effects' }, { key: 'vocoder', label: 'Vocoder' }, { key: 'arp', label: 'Arpeggiator' }];
  const pages = { gcc: 'cc', gfav: 'fav' };
  const GLOBAL = ['gcommon', 'gmidi', 'gfoot', 'gtune', 'geq', 'gtube', 'gcv', 'gcc', 'gfav'].filter((s) => !T.withoutGlobals?.includes(s)).flatMap((s) => rows(s).map((r) => make(r, { key: s, section: pages[s] || 'global' }))).filter((p) => !T.withoutGlobals?.includes(p.key));
  const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'Control Changes' }, { key: 'fav', label: 'Favorites' }];

  // ---------------------------------------------------------------- names (12 characters)
  const nameField = { ...byteName({ at: 0, length: 12 }), chars: charRange(32, 125), help: 'Printable ASCII, up to }' };
  const nameAt = (d) => readText(d, 0, 12, (b) => (b < 32 || b > 125 ? 32 : b)).trimEnd();
  const setName = (d, name) => { const s = String(name ?? '').padEnd(12, ' '); for (let i = 0; i < 12; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 125 ? c : 32; } return d; };

  // ---------------------------------------------------------------- our own starting sound
  const put = (d, at, ...v) => { d.set(v.map((x) => x & 255), at); return d; };
  function initProgram(name = 'Init Program') {
    const d = new Uint8Array(T.size.program); setName(d, name); put(d, AT.split, 60);
    for (const t of [0, 1]) {
      const b = AT.timbre[t];
      put(d, b, 2, 0, 10, 64, 0, 0, 0, 10, 2, 0, 30, 5, 1); d[b + 36] = 127; put(d, b + 39, 0, 127); put(d, b + 47, 100, 64);
      put(d, b + 52, 0, 64, 127, 10); put(d, b + 60, 0, 64, 127, 10); put(d, b + 68, 2, 70, 0, 0, 8); put(d, b + 76, 2, 70, 0, 0, 8);
      [3, 2, 2, 3, 3, 3].forEach((src, i) => put(d, AT.patch[t] + 4 * i, src, 0, 0));
    }
    put(d, AT.fx, 5, 0, 64, 1, 0, 64, 64, 0, 3, 25, 64); put(d, AT.vocoder, 0, 127, 0, 0, 0, 0, 64, 1, 2, 0, 20, 2, 0, 30); put(d, AT.vocoder + 48, 127, 0, 0, 127);
    put(d, AT.arp, 120, 0, 0, 0, 0, 2, 0, 2, 50, 0, 8, 1, 255);
    return d;
  }
  function initGlobal() {
    const d = new Uint8Array(T.size.global);
    put(d, 3, 3); put(d, 8, 6, 6, 6, 1, 1, 0, 0, 1); put(d, 16, 0, 1, 0, 0, 18, 4, 1, 1, 1, 1, 1, 1); d.fill(255, 28, 89); put(d, 92, 1); put(d, 112, 14, 0, 14);
    for (let i = 0; i < 48; i++) d[128 + 2 * i] = i;
    for (const s of T.withoutGlobals || []) for (const [set, , at, size] of ROWS) if (set === s) d.fill(0, at, at + size);
    return d;
  }
  const ids = new Map(PROGRAM.map((p) => [`${p.id}/${p.sub}`, p]));
  return {
    AT, PROGRAM, SECTIONS, GLOBAL, GLOBAL_SECTIONS, IDS: ids, controls, fits, nameField, nameAt, setName, initProgram, initGlobal, writeValue, progLabel, protectAt: PROTECT,
    BY_KEY: new Map(PROGRAM.map((p) => [p.key, p])),
  };
}
