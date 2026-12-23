// Arturia MicroFreak OS 5.0.0: the parameters of a preset, its two patterns and the settings, with the unit's own words.

import { named } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';
import * as T from './arturia-microfreak-data.js';
import * as X from './arturia-microfreak-codec.js';

const { PARAM, stepOf, rawOf, patternAt, STEPS } = X;
const word = (d, o) => d[o] | (d[o + 1] << 8);
const put = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const typeOf = (d) => stepOf(X.valueOf(d, 0), 22);
const count = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i));
const signed = (v) => (v > 0 ? `+${v}` : String(v));
/** The unit counts octaves from -2: note 60 is C3. */
export const noteName = (v) => `${T.NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export const spread = (i) => {
  const x = i < 512 ? (i * 1000 + 1000) >> 9 : (((i - 511) * 11000) >> 9) + 1000;
  const r = x % 1000;
  return `${Math.floor(x / 1000)}.${String(i >= 512 && r < 21 ? 0 : r).padStart(3, '0')} st`;
};

// ------------------------------------------------------------------ builders
const base = (id, section, group, label, more) => ({ key: `p${id.toString(16).padStart(4, '0')}`, id, offset: PARAM.get(id).offset, size: 2, littleEndian: true, section, group, label, ...more });
/** A knob: the stored value, shown as the unit shows it. */
const knob = (id, section, group, label, more = {}) => base(id, section, group, label, { min: 0, max: 0x7fff, control: 'knob', knobScale: 'raw', dynamic: (d) => ({ format: (v) => X.textOf(id, v, (i) => X.valueOf(d, i)) }), ...more });
/** A parameter of steps: a list of its texts. */
const steps = (id, section, group, label, texts, more = {}) => {
  const n = PARAM.get(id).type;
  const list = typeof texts === 'function' ? count(n, texts) : texts;
  if (list.length !== n + 1) throw new Error(`${label}: ${list.length} texts for ${n + 1} steps`);
  const o = PARAM.get(id).offset;
  return base(id, section, group, label, { options: named(list), get: (d) => stepOf(word(d, o), n), set: (d, i) => put(d, o, rawOf(i, n)), ...more });
};
const onoff = (id, section, group, label, more) => steps(id, section, group, label, T.ONOFF, more);

// the oscillator's three knobs: their names, and lists for the types that step through some
const OSC_STEPS = { '2.1': T.SUPERWAVE, '3.1': T.TABLES, '18.1': T.TABLES, '10.1': T.CHORDS };
const oscKnob = (id, i) => knob(id, 'sound', 'Oscillator', ['Wave', 'Timbre', 'Shape'][i], {
  dynamic: (d, ctx) => {
    const t = typeOf(d); const o = PARAM.get(id).offset;
    const label = T.OSC[t][i + 1];
    let list = OSC_STEPS[`${t}.${id}`];
    if (!list) return { label, format: (v) => X.oscText(t, id, v) };
    if (list === T.TABLES) list = programChoices(ctx, { object: t === 18 ? 'waveuser' : 'none', count: 16, label: (v) => String(v + 1), names: t === 18 ? ctx?.names?.waveuser : new Map(T.FACTORY_TABLES.map((n, k) => [`0:${k}`, n])) });
    const n = list.length - 1;
    return { label, control: 'list', options: typeof list[0] === 'string' ? named(list) : list, get: (x) => stepOf(word(x, o), n), set: (x, v) => put(x, o, rawOf(v, n)) };
  },
});
const SAMPLE = (d) => typeOf(d) >= 19;

// ------------------------------------------------------------------ what Assign and the sequencer can move
const NAMES = {
  0x000: 'Osc: Type', 0x001: 'Osc: Wave', 0x003: 'Osc: Timbre', 0x005: 'Osc: Shape', 0x007: 'Bend Range', 0x009: 'Osc: Sample', 0x100: 'Filter: Type', 0x101: 'Filter: Cutoff', 0x102: 'Filter: Resonance',
  0x200: 'Cycling Env: Mode', 0x201: 'Cycling Env: Rise Time', 0x202: 'Cycling Env: Rise Shape', 0x203: 'Cycling Env: Fall Time', 0x204: 'Cycling Env: Hold/Sust', 0x205: 'Cycling Env: Fall Shape', 0x206: 'Cycling Env: Amount',
  0x300: 'Glide', 0x301: 'Octave', 0x302: 'Press Mode', 0x303: 'Hold', 0x304: 'Glide Mode', 0x305: 'Velo Amp Mod', 0x306: 'Scale', 0x307: 'Root Note',
  0x400: 'Arpeggiator', 0x401: 'Arp: Range', 0x402: 'Arp/Seq: Division', 0x403: 'Arp/Seq: Rate', 0x404: 'Arp/Seq: Swing', 0x405: 'Arp/Seq: Sync', 0x406: 'Spice', 0x407: 'Dice', 0x408: 'Arp: Direction', 0x409: 'Sequencer',
  0x500: 'LFO: Shape', 0x501: 'LFO: Division', 0x502: 'LFO: Rate', 0x503: 'LFO: Sync', 0x504: 'LFO: Retrig', 0x600: 'Envelope: Amp Mod', 0x601: 'Envelope: Attack', 0x602: 'Envelope: Dec/Rel', 0x603: 'Envelope: Sustain', 0x604: 'Envelope: Legato', 0x605: 'Envelope: Amount', 0x606: 'Envelope: Snap',
  0x700: 'Paraphony', 0x702: 'Para Voices', 0x703: 'Preset Vol', 0x704: 'Volume', 0x705: 'UniSpread', 0x706: 'UniCnt', 0x707: 'Chord', 0x905: 'Key/Arp Mode', 0x1201: 'Spice/Dice restart',
};
const cell = (id) => (id >= 0xa00 && id < 0x1100 && (id & 255) < 5 ? `Matrix: ${T.SOURCES[id & 255]} > ${T.DESTINATIONS[(id >> 8) - 10]}` : null);
export const targetName = (id) => NAMES[id] ?? cell(id) ?? (id >= 0x902 && id < 0x905 ? `Assign${id - 0x901}` : null) ?? `Parameter ${id.toString(16).toUpperCase()}`;
const CELLS = T.DESTINATIONS.flatMap((_, k) => T.SOURCES.map((__, s) => 0xa00 + 256 * k + s));
const TARGETS = [...Object.keys(NAMES).map(Number), ...CELLS];
const targets = (none, first = []) => [none, ...TARGETS.filter((id) => !first.includes(id)).map((id) => [id, targetName(id)])];
/** A list of parameters; a stored number outside it stays in the list. */
const picker = (o, none, help) => ({
  options: targets(none, [none[0]]), help,
  dynamic: (d) => { const v = word(d, o); const list = targets(none, [none[0]]); return list.some((x) => x[0] === v) ? {} : { options: [...list, [v, targetName(v)]] }; },
});
const assign = (k) => { const id = 0x902 + k; return base(id, 'matrix', 'Assign', `Assign${k + 1}`, { ...picker(PARAM.get(id).offset, [0, 'None'], 'What this column of the matrix moves'), assign: k }); };

const matrix = CELLS.map((id) => base(id, 'matrix', 'Matrix', cell(id).slice(8), {
  signed: true, min: -0x8000, max: 0x7fff, control: 'knob', knobScale: 'raw', format: (v) => X.textOf(id, v),
  dynamic: (d) => { const k = (id >> 8) - 14; if (k < 0) return {}; const t = X.valueOf(d, 0x902 + k); return { label: `${T.SOURCES[id & 255]} > ${t ? targetName(t) : `Assign${k + 1}`}` }; },
}));

// ------------------------------------------------------------------ patterns
const patternParams = (p) => {
  const b = patternAt(p); const section = `seq${p}`; const L = 'AB'[p];
  const wake = (d) => { d[b + 0x410] = 0xa5; }; // "this pattern has data": without it the unit loads an empty one
  const track = (d, t) => word(d, b + 0x400 + 2 * t);
  const out = Array.from({ length: 4 }, (_, t) => {
    const o = b + 0x400 + 2 * t; const { dynamic, options } = picker(o, [0xffff, 'None'], '');
    return { key: `q${p}t${t}`, offset: o, size: 2, littleEndian: true, section, group: `Pattern ${L}`, label: `Track ${t + 1}`, options, dynamic, help: 'The parameter this automation track moves', get: (d) => word(d, o), set: (d, v) => { put(d, o, v); wake(d); } };
  });
  for (let s = 0; s < STEPS; s++) {
    const at = b + 16 * s;
    const one = (key, o, label, more) => out.push({ key: `q${p}s${s}${key}`, offset: o, section, group: `Steps ${L}`, label: `Step ${s + 1} ${label}`, ...more });
    one('g', at + 12, 'State', { options: named(['Off', 'On', 'Tie']), get: (d) => Math.min(2, d[at + 12]), set: (d, v) => { d[at + 12] = v; wake(d); } });
    for (let n = 0; n < 4; n++) one(`n${n}`, at + n, `Note ${n + 1}`, { min: -1, max: 127, format: (v) => (v < 0 ? '-' : noteName(v)), get: (d) => (d[at + n] & 0x80 ? -1 : d[at + n]), set: (d, v) => { d[at + n] = v < 0 ? 0xff : v; wake(d); } });
    for (let n = 0; n < 4; n++) one(`v${n}`, at + 4 + n, `Velocity ${n + 1}`, { min: 0, max: 127, get: (d) => d[at + 4 + n] & 127, set: (d, v) => { d[at + 4 + n] = v; wake(d); } });
    for (let t = 0; t < 4; t++) {
      one(`a${t}`, at + 8 + t, `Track ${t + 1}`, {
        min: -1, max: 255, get: (d) => ((d[at + 13] >> t) & 1 ? d[at + 8 + t] : -1), set: (d, v) => { if (v < 0) { d[at + 13] &= ~(1 << t); d[at + 8 + t] = 0; } else { d[at + 13] |= 1 << t; d[at + 8 + t] = v; } wake(d); },
        dynamic: (d) => { const id = track(d, t); return { format: (v) => (v < 0 ? '-' : trackText(d, id, v)) }; },
      });
    }
  }
  for (const [o, label] of [[0x408, 'Mark'], [0x409, 'Length mark'], [0x40a, 'Pattern number'], [0x40b, 'Selected when stored'], [0x410, 'In use']]) out.push({ key: `q${p}x${o.toString(16)}`, offset: b + o, section, group: `Pattern ${L}`, label, min: 0, max: 255, hidden: true, readOnly: true, generator: false });
  return out;
};
/** What a recorded value (0-255) sets: the parameter's own text. */
function trackText(d, id, v) {
  if (id >= 0xa00 && id < 0x1100) return X.textOf(id, v << 8);
  const q = PARAM.get(id); const raw = v << 7;
  if (!q) return String(v);
  const p = PRESET.find((x) => x.id === id);
  if (p?.get && p.options) return p.options[p.get(withValue(d, id, raw))]?.[1] ?? String(v);
  return X.textOf(id, raw, (i) => X.valueOf(d, i));
}
const withValue = (d, id, raw) => { const x = Uint8Array.from(d); X.putValue(x, id, raw); return x; };

// ------------------------------------------------------------------ the preset page
const PANEL = [[0x303, 'Hold'], [0x407, 'Dice'], [0x700, 'Paraphony'], [0x704, 'Volume'], [0x70b, 'Sample mark'], [0x800, 'Preset Id'], [0x801, 'Preset Bt'], [0x802, 'Save'], [0x803, 'Utility'], [0x900, 'MatEnc'], [0x901, 'MatBtn']];
const HIDDEN = new Set([0x70b, 0x800, 0x801, 0x802, 0x803, 0x900, 0x901]);
const offsetNote = (k) => {
  const id = 0x708 + k; const o = PARAM.get(id).offset;
  return base(id, 'sound', 'Voices', `Chord note ${k + 2}`, { options: Array.from({ length: 97 }, (_, i) => [i - 48, `${signed(i - 48)} st`]), get: (d) => (word(d, o) - 0x4000) >> 7, set: (d, v) => put(d, o, 0x4000 + (v << 7)), dynamic: (d) => ({ hidden: stepOf(X.valueOf(d, 0x707), 3) !== 2 }) });
};
/** Each sample's mark, by number: read from the unit with the names. */
export const sampleMarks = new Map();
export const PRESET = [
  { key: 'category', offset: X.AT.category, section: 'sound', group: 'Oscillator', label: 'Preset category', options: named(T.CATEGORIES), help: 'Stored with the preset' },
  steps(0x000, 'sound', 'Oscillator', 'Type', T.OSC.map((o) => o[0]), { relayout: true }),
  oscKnob(1, 0), oscKnob(3, 1), oscKnob(5, 2),
  base(0x009, 'sound', 'Oscillator', 'Sample', {
    options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1).padStart(3, '0')]), get: (d) => word(d, PARAM.get(9).offset) >> 8, set: (d, v) => { put(d, PARAM.get(9).offset, (v << 8) | (v << 1)); if (sampleMarks.has(v)) put(d, PARAM.get(0x70b).offset, sampleMarks.get(v)); },
    after: (_d, v) => (sampleMarks.has(v) ? null : 'Use Read sample names, then choose it again: without its mark a stored preset does not find the sample.'),
    dynamic: (d, ctx) => ({ hidden: !SAMPLE(d), options: programChoices(ctx, { object: 'sample', count: 128, label: (v) => String(v + 1).padStart(3, '0') }) }),
    help: 'A preset finds its sample by a mark that comes with the names: use Read sample names first',
  }),
  steps(0x100, 'sound', 'Filter', 'Type', ['LP', 'BP', 'HP']), knob(0x101, 'sound', 'Filter', 'Cutoff'), knob(0x102, 'sound', 'Filter', 'Resonance'),
  knob(0x601, 'sound', 'Envelope', 'Attack'), knob(0x602, 'sound', 'Envelope', 'Dec/Rel'), knob(0x603, 'sound', 'Envelope', 'Sustain'),
  onoff(0x600, 'sound', 'Envelope', 'Amp Mod'), onoff(0x604, 'sound', 'Envelope', 'Legato'), onoff(0x606, 'sound', 'Envelope', 'Snap'),
  steps(0x200, 'sound', 'Cycling Env', 'Mode', ['Env', 'Run', 'Loop']), knob(0x201, 'sound', 'Cycling Env', 'Rise Time'), knob(0x202, 'sound', 'Cycling Env', 'Rise Shape'), knob(0x203, 'sound', 'Cycling Env', 'Fall Time'), knob(0x205, 'sound', 'Cycling Env', 'Fall Shape'), knob(0x204, 'sound', 'Cycling Env', 'Hold/Sust'), knob(0x206, 'sound', 'Cycling Env', 'Amount'),
  steps(0x500, 'sound', 'LFO', 'Shape', ['Sin', 'Tri', 'Saw', 'Sqr', 'SnH', 'SnHF']), onoff(0x503, 'sound', 'LFO', 'Sync'),
  knob(0x502, 'sound', 'LFO', 'Rate', { dynamic: (d) => ({ hidden: stepOf(X.valueOf(d, 0x503), 1) === 1, format: (v) => X.textOf(0x502, v) }) }),
  steps(0x501, 'sound', 'LFO', 'Division', T.LFO_DIV, { dynamic: (d) => ({ hidden: stepOf(X.valueOf(d, 0x503), 1) === 0 }) }),
  steps(0x504, 'sound', 'LFO', 'Retrig', ['OFF', 'ON', 'Legato']),
  steps(0x700, 'sound', 'Voices', 'Paraphony', T.ONOFF),
  steps(0x702, 'sound', 'Voices', 'Para Voices', (i) => String(i + 1)),
  steps(0x707, 'sound', 'Voices', 'Chord', ['OFF', 'Learning', 'Chord', 'Unison'], { help: 'Chord: each key plays the notes below, heard once the preset is stored. Unison: each key plays Unison Count voices' }),
  ...[0, 1, 2].map(offsetNote),
  steps(0x706, 'sound', 'Voices', 'Unison Count', (i) => String(i + 2)),
  base(0x705, 'sound', 'Voices', 'Unison Spread', { min: 0, max: 1023, control: 'knob', format: spread, get: (d) => word(d, PARAM.get(0x705).offset) >> 5, set: (d, v) => put(d, PARAM.get(0x705).offset, v << 5) }),
  steps(0x703, 'sound', 'Voices', 'Preset Volume', (i) => String(i - 12)),
  base(0x704, 'sound', 'Voices', 'Volume', { min: 0, max: 127, get: (d) => word(d, PARAM.get(0x704).offset) >> 8, set: (d, v) => put(d, PARAM.get(0x704).offset, (v << 8) | (v << 1)), generator: false, help: 'The Volume knob when the preset was stored' }),
  knob(0x300, 'sound', 'Keyboard', 'Glide'), steps(0x304, 'sound', 'Keyboard', 'Glide Mode', ['Time', 'Sync', 'Rate']), steps(0x301, 'sound', 'Keyboard', 'Octave', (i) => signed(i - 3)),
  steps(0x007, 'sound', 'Keyboard', 'Bend Range', (i) => `${i} st`), steps(0x302, 'sound', 'Keyboard', 'Press Mode', ['Aftertouch', 'Velocity']), steps(0x305, 'sound', 'Keyboard', 'Velo Amp Mod', (i) => String(i)),
  steps(0x905, 'sound', 'Keyboard', 'Key/Arp Mode', ['Linear', 'Random']), steps(0x306, 'sound', 'Keyboard', 'Scale', ['Global', ...T.SCALES]), steps(0x307, 'sound', 'Keyboard', 'Root Note', T.NOTES), onoff(0x303, 'sound', 'Keyboard', 'Hold'),
  steps(0x1300, 'sound', 'Vocoder', 'Vocoder Hiss Mode', ['Off', 'Switched', 'Pass']), steps(0x1301, 'sound', 'Vocoder', 'Vocoder Hiss Vol.', (i) => String(i - 20)),
  onoff(0x400, 'arp', 'Arpeggiator', 'Arpeggiator'), steps(0x408, 'arp', 'Arpeggiator', 'Direction', ['Up', 'Order', 'Random', 'Pattern']), steps(0x401, 'arp', 'Arpeggiator', 'Range', (i) => String(i + 1)),
  onoff(0x409, 'arp', 'Sequencer', 'Sequencer'), steps(0x1200, 'arp', 'Sequencer', 'Seq Length', (i) => String(i + 4), { relayout: true }), steps(0x1202, 'arp', 'Sequencer', 'Default Gate Length', (i) => String(i + 10)),
  ...[0, 1, 2, 3].map((k) => onoff(0x1203 + k, 'arp', 'Sequencer', `Seq ${k + 1} Smooth`)),
  onoff(0x405, 'arp', 'Clock', 'Sync'), knob(0x403, 'arp', 'Clock', 'Rate', { dynamic: (d) => ({ hidden: stepOf(X.valueOf(d, 0x405), 1) === 1, format: (v) => X.textOf(0x403, v) }) }),
  steps(0x402, 'arp', 'Clock', 'Division', T.ARP_DIV, { dynamic: (d) => ({ hidden: stepOf(X.valueOf(d, 0x405), 1) === 0 }) }), steps(0x404, 'arp', 'Clock', 'Swing', (i) => `${i + 50}%`),
  knob(0x406, 'arp', 'Spice and Dice', 'Spice'), knob(0x407, 'arp', 'Spice and Dice', 'Dice', { generator: false }),
  onoff(0x1201, 'arp', 'Spice and Dice', 'Restart with a new key', { help: 'ON: Spice and Dice start again from their first step when a new key is played. Not in the unit\'s menus' }),
  ...matrix, assign(0), assign(1), assign(2),
  ...PANEL.filter(([id]) => HIDDEN.has(id)).map(([id, label]) => base(id, 'sound', 'Panel state', label, { min: 0, max: 0xffff, hidden: true, readOnly: true, generator: false })),
  ...patternParams(0), ...patternParams(1),
  ...Array.from({ length: X.NAME }, (_, i) => ({ key: `name${i}`, offset: X.AT.name + i, section: 'sound', group: 'Name', label: `Character ${i + 1}`, min: 0, max: 127, hidden: true, generator: false })),
];

export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'matrix', label: 'Matrix' }, { key: 'arp', label: 'Arp / Seq' }, { key: 'seq0', label: 'Pattern A' }, { key: 'seq1', label: 'Pattern B' }];
export const LAYOUT = [
  { group: 'Oscillator' }, { group: 'Filter' }, { group: 'Envelope' }, { group: 'Cycling Env' }, { group: 'LFO' }, { group: 'Voices' }, { group: 'Keyboard' }, { group: 'Vocoder' },
  { group: 'Matrix', wide: true, rows: T.SOURCES.map((s, i) => ({ label: s, keys: T.DESTINATIONS.map((_, k) => `p${(0xa00 + 256 * k + i).toString(16).padStart(4, '0')}`) })) }, { group: 'Assign' },
  { group: 'Arpeggiator' }, { group: 'Sequencer' }, { group: 'Clock' }, { group: 'Spice and Dice' },
  { group: 'Pattern A' }, { group: 'Steps A', wide: true }, { group: 'Pattern B' }, { group: 'Steps B', wide: true },
];
export const seqLength = (d) => 4 + stepOf(X.valueOf(d, 0x1200), 60);
/** The step grid of pattern p. */
export const stepGrid = (p) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const by = new Map(params.map((q) => [q.key, q]));
    const lane = (key, more) => ({ kind: 'bar', steps: Array.from({ length: STEPS }, (_, s) => by.get(`q${p}s${s}${key}`)), ...more });
    const note = { min: -1, max: 127, zero: -1, input: 'note', octave: -2, parse: parseNoteCell, show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name or number; empty: none' };
    return {
      length: STEPS, end: seqLength(data),
      groups: [
        { key: 'notes', label: 'Notes' }, { key: 'vel', label: 'Velocity', folded: true },
        ...[0, 1, 2, 3].map((t) => { const id = word(data, patternAt(p) + 0x400 + 2 * t); return { key: `t${t}`, label: `Track ${t + 1}`, title: id === 0xffff ? 'None' : targetName(id), folded: id === 0xffff }; }),
      ],
      lanes: [
        lane('g', { group: 'notes', label: 'State', min: 0, max: 2, zero: 0, height: 28, names: ['-', '■', 'T'], hint: 'Off, On, Tie' }),
        ...[0, 1, 2, 3].map((n) => lane(`n${n}`, { group: 'notes', label: `Note ${n + 1}`, ...note })),
        ...[0, 1, 2, 3].map((n) => lane(`v${n}`, { group: 'vel', label: `Velocity ${n + 1}`, min: 0, max: 127, zero: 0 })),
        ...[0, 1, 2, 3].map((t) => lane(`a${t}`, { group: `t${t}`, label: 'Value', min: -1, max: 255, zero: -1, hint: '-1: not recorded on this step' })),
      ],
    };
  },
});
function parseNoteCell(text) {
  const t = String(text).trim();
  if (!t || t === '-' || t === '.') return -1;
  if (/^\d+$/.test(t)) return Math.min(127, Number(t));
  const m = /^([a-g])([#b]?)(-?\d)$/i.exec(t);
  if (!m) return null;
  const n = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 2);
  return n >= 0 && n < 128 ? n : null;
}

// not sent: the panel's states, the sample's mark, the Volume knob, Dice, and the chord's notes (a live change cannot hold every one)
const STORED = new Set([...HIDDEN, 0x704, 0x407, 0x708, 0x709, 0x70a]);
/** The ids sent one by one to the sound playing. */
export const LIVE = PRESET.filter((p) => p.id !== undefined && !STORED.has(p.id)).map((p) => p.id);
/** What a live change of parameter `id` carries for the data d; null when it cannot travel (an amount below zero). */
export function liveOf(d, id) {
  const v = X.valueOf(d, id);
  if (id >= 0xa00 && id < 0x1100 && v & 0x8000) return null;
  if (id === 9) return v & 0x7f00;
  const n = PARAM.get(id).type;
  if (n > 0 && n < 128) { // a step: any value of the same step
    const i = stepOf(v, n);
    for (let k = 0; k < 256; k++) for (const x of [v - k, v + k]) if (x >= 0 && x < 0x8000 && !(x & 0x80) && stepOf(x, n) === i) return x;
  }
  return X.liveValue(v);
}

// ------------------------------------------------------------------ settings (Utility > Global)
export const SETTINGS = 0x4e;
const CURVE = ['Lin', 'Log', 'Exp'];
const notes = (v) => noteName(v);
const S = [
  [0x20, 'MIDI', 'Input Chan', [[0x7f, 'All'], ...count(15, (i) => [i, String(i + 1)]), [0x7e, 'None']], 0], [0x21, 'MIDI', 'Output Chan', count(15, (i) => [i, String(i + 1)]), 0],
  [0x25, 'MIDI', 'Output Dest', [[0, 'None'], [1, 'USB'], [4, 'MIDI'], [5, 'BOTH']], 5], [0x26, 'MIDI', 'Local', T.ONOFF, 1], [0x2b, 'MIDI', 'Arp/Seq Midi Out', T.ONOFF, 1], [0x3b, 'MIDI', 'Thru', T.ONOFF, 1],
  [0x24, 'MIDI', 'Knob Send CCs', T.ONOFF, 1, 'ON: this editor follows the knobs'], [0x3c, 'MIDI', 'Merge', [[1, 'USB+KBD'], [2, 'MIDI+KBD'], [3, 'BOTH+KBD']], 3],
  [0x2e, 'Sync', 'Source', ['Int', 'USB', 'MIDI', 'Clock', 'Auto'], 4], [0x31, 'Sync', 'Clock', ['One step', '2PPQ', '24PPQ', '48PPQ'], 3], [0x3d, 'Sync', 'Global Tempo', T.ONOFF, 0],
  [0x38, 'CV/Gate', 'Pitch Format', ['1V/Oct', 'Hz/V', '1.2V/Oct'], 0], [0x39, 'CV/Gate', 'Gate Format', ['S-trig', 'V-Trig 5V', 'V-Trig 12V'], 1], [0x3a, 'CV/Gate', 'Pressure Range', count(9, (i) => [i, `${i + 1}V`]), 4],
  [0x36, 'CV/Gate', '0V Reference', count(127, (i) => [i, notes(i)]), 36], [0x37, 'CV/Gate', '1V Reference', count(127, (i) => [i, notes(i)]), 24],
  [0x2d, 'Controls', 'Knob Catch', ['Jump', 'Hook', 'Scaled'], 2], [0x3e, 'Controls', 'Click to Load', T.ONOFF, 0], [0x4c, 'Controls', 'Osc Knob Speed', ['Slow', 'Fast'], 0], [0x41, 'Controls', 'KBD Sensitivity', { max: 90, format: (v) => `${v + 10}%` }, 50],
  [0x27, 'Controls', 'Aftertouch Curve', CURVE, 1], [0x28, 'Controls', 'Velocity Curve', CURVE, 1], [0x44, 'Controls', 'Relative Bend', T.ONOFF, 0],
  [0x45, 'Scale and tuning', 'Scale', T.SCALES, 0], [0x46, 'Scale and tuning', 'Root Note', T.NOTES, 0], [0x42, 'Scale and tuning', 'Cent Offset', { max: 100, format: (v) => `${v - 50} (${(440 * 2 ** ((v - 50) / 1200)).toFixed(2)}Hz)` }, 64],
  [0x47, 'Mic', 'Mic Gain', { max: 72, format: (v) => (v === 72 ? 'Auto Gain' : `${v - 12}dB`) }, 72], [0x49, 'Mic', 'Noise Gate', { max: 31, format: (v) => (v ? `-${(v + 14) * 2}dB` : 'Off') }, 21], [0x4a, 'Mic', 'Mic Detection', T.ONOFF, 1],
  [0x3f, 'Misc', 'Mem protect', ['OFF', 'Factory only', 'All'], 1, 'Stops the Save button; this editor can store all the same'], [0x4d, 'Misc', 'Oct LED Blink', T.ONOFF, 1],
];
export const SETTING_PARAMS = S.map(([i, group, label, kind, , help]) => ({
  key: `s${i.toString(16)}`, offset: i, group, label, ...(help ? { help } : {}),
  ...(Array.isArray(kind) ? { options: typeof kind[0] === 'string' ? named(kind) : kind } : { min: 0, max: kind.max, format: kind.format }),
}));
export const SETTING_IDS = S.map((s) => s[0]);
export const initSettings = () => { const d = new Uint8Array(SETTINGS); for (const s of S) d[s[0]] = s[4]; return d; };
