// Sequential Trigon-6 (2023, on the Prophet-6 / OB-6 platform): a six-voice analog poly (three VCOs per voice with
// triangle, sawtooth (reverse sawtooth on Osc 3) and pulse waves that can sound together, Osc 3 down to LFO rates, noise,
// feedback / drive, a 2- or 4-pole ladder low-pass filter, filter and amp envelopes, an LFO, Poly Mod from Osc 3 and the
// filter envelope, aftertouch, two digital effects (A: 10 types, B: 14 with the reverbs), analog distortion, unison with
// chord memory, an arpeggiator and a 64-step sequencer of up to six notes a step); 1000 programs (banks 0-4 user, 5-9
// factory), 16 alternative tunings, MPE. Everything here comes from its own Main OS 1.1.2 (a readable PIC32MZ image:
// re/sequential/trigon6; the OB-6's OS at other addresses) through the generated dsi-trigon6-data.js
// (tools/sequential/trigon6_extract.mjs): each parameter's NRPN, range, default and the LED texts the Trigon-6 shows;
// names from the User's Guide 1.1 and the OS 1.1.1 addendum. docs/devices/dsi-trigon6.md.
//
// SysEx (F0 01 39 ...; the guide's "2D" is the Prophet-6's): 05 bank program request, 06 edit buffer request, 0E
// globals request; 02 bank program <1171 packed> a program, 03 <1171> the edit buffer, 0F the globals (24 bytes, sent
// only); F0 7E <id> 08 01 a MIDI Tuning Standard bulk dump into one of the 16 alternative tunings (taken, never sent).
// Parameter changes: NRPN, program 0-904 (NRPN = parameter), globals 1024-1049.
//
// What the OS does with a program it receives (run in unicorn: tools/sequential/trigon6_emu.py, check_trigon6.mjs): the
// pitches are put together from their two bytes (3 + 38 << 8, 4 + 39 << 8), every value over its maximum becomes its
// default and a BPM under 30 becomes 120 (0x9D0D0440); a program dump (02) is then written to its slot in the flash and
// loaded from there, which sets 114 to 1 (0x9D0CB480); an edit buffer dump (03) is only clamped. The editor does the
// same with what it reads.
//
// The sequence is the Prophet-6's / OB-6's 64 x 6 steps nine parameters further on (note lane k at 137 + 128k, its
// velocities 64 further; the OS's own accessors 0x9D0DB98C ... 0x9D0DBA04): a note byte's bit 7 is lane 1's tie, a
// velocity byte's bit 7 marks lane 1's steps in use. check_trigon6.mjs holds it to the Trigon-6's own sequencer.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULT, LFO_SYNC, SEQ_DEFAULTS, GLOBALS as GLOBAL_ROWS } from './dsi-trigon6-data.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName,
  tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { DSI_SIX_SETUP } from './unit-setup-common.js';

export const ID = 0x39;
export const PROGRAM_SIZE = 1024;
export const PARAM_COUNT = 905;
const NAME_AT = 116;
const NAME_LENGTH = 20;
const SEQ_AT = 137;
const STEPS = 64;
const LANES = 6;
const BIT7 = 0x80;
const BPM = 98;
const UNISON = 95;
const FORMAT = 114;
/** The pitches (0-1400) and the parameter holding each one's high byte in the flash and in dumps. */
export const PITCH_HIGH = { 3: 38, 4: 39 };
const BANKS = Array.from({ length: 10 }, (_, b) => [b, b < 5 ? `User ${b}` : `Factory ${b - 5}`]);
const progLabel = (b, i) => `${b}${String(i).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;
const RANGE = new Map([...PROGRAM.map(([p, , , , def, max]) => [p, { def, max }]), ...KEPT.map(([p, , max, def]) => [p, { def, max }])]);
RANGE.set(38, { def: 0, max: 255 }); RANGE.set(39, { def: 0, max: 255 }); RANGE.set(107, { def: 0, max: 1 });
for (let i = 0; i < NAME_LENGTH; i++) RANGE.set(NAME_AT + i, { def: NAME_DEFAULT.padEnd(NAME_LENGTH).charCodeAt(i), max: 127 });
SEQ_DEFAULTS.forEach((def, i) => RANGE.set(SEQ_AT + i, { def, max: 255 }));
export const pitchOf = (d, p) => d[p] | (d[PITCH_HIGH[p]] << 8);
export function setPitch(d, p, v) { d[p] = v & 0xff; d[PITCH_HIGH[p]] = (v >> 8) & 0xff; return d; }

// ------------------------------------------------------------------ what the OS does to a program it takes
/** A received program's values (the unpacker 0x9D0E048C, then 0x9D0D0440): the pitches put together from their two
 *  bytes, over the maximum -> the default, BPM under 30 -> 120. Bytes 905-1023 are not parameters: kept as they come. */
export function clampProgram(d) {
  for (let p = 0; p < PARAM_COUNT; p++) {
    if (PITCH_HIGH[p] != null) { if (pitchOf(d, p) > 1400) setPitch(d, p, RANGE.get(p).def); continue; }
    if (p === 38 || p === 39) continue; // the pitches' high bytes: part of 3 / 4 (the OS writes them from the pitch at a store)
    const r = RANGE.get(p);
    if (r && d[p] > r.max) d[p] = r.def;
  }
  if (d[BPM] < 30) d[BPM] = 120;
  return d;
}
/** What the program load from the flash (0x9D0CB480) does: 114 = 1 (it reads 905 bytes; the clamp runs again). */
export function loadProgram(d) {
  d[FORMAT] = 1;
  return d;
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'Osc 2/Pitch': 'Fine pitch, 7 semitones down or up in cents: 0 = in tune.', 'Osc 3/Pitch': 'Fine pitch, 7 semitones down or up in cents: 0 = in tune.',
  'Osc 3/Octave': 'Lo turns Osc 3 into a low-frequency oscillator (for Poly Mod and drones).',
  'Osc 3/Saw': 'The saw button steps through sawtooth and reverse sawtooth.',
  'Osc 3/Keyboard': 'Off: Osc 3 ignores the keys and plays at its base frequency.',
  'Osc 2/Sync Osc 2': 'Osc 2 restarts with every cycle of Osc 1 (hard sync).',
  'Mixer/Fdbk <> Drive': 'The fdbk <> drive knob: 127 = neither; turned down, the voice output is fed back into the filter; turned up, the filter is driven harder.',
  'Filter/Env Amount': '127 = none; above opens the filter, below closes it.',
  'Filter/2-Pole': 'The 2-POLE button: a gentler 12 dB slope instead of the 24 dB 4-pole ladder.',
  'Aftertouch/Amount': '127 = none; above or below moves the destinations up or down.',
  'Poly Mod/Filter Env': '127 = none; how much the filter envelope modulates the Poly Mod destinations.',
  'Poly Mod/Osc 3': '127 = none; how much Osc 3 modulates the Poly Mod destinations.',
  'LFO/Frequency': 'With LFO Sync on, the rate follows the clock: the Trigon-6 shows the note value (frequency / 14).',
  'Effect A/Sync Time': 'The delay time when Clock Sync is on and the type is a delay (BBD, DDL).', 'Effect B/Sync Time': 'The delay time when Clock Sync is on and the type is a delay (BBD, DDL).',
  'Unison/Voices': 'Voices stacked in unison; CHD plays the chord in memory.',
  'Chord Memory/Note 1': 'The chord memorized with Unison (hold a chord, press UNISON): semitones above its lowest note, - = none.',
  'Arpeggiator/Hold': 'The HOLD button: held notes keep playing.',
  'Sequencer/Record': 'The RECORD button: On starts step recording on the Trigon-6, Off stops it. Not a sound setting.',
  'Sequencer/Seq On/Off': 'Stored, but the Trigon-6 does not act on it: the sequence starts with PLAY (Play sequence above).',
  'Program/Format Version': 'Always 1 on the Trigon-6.',
  'Misc/Pgm Volume': 'The prgm vol knob.', 'Misc/P Whl Range': 'The pitch wheel\'s range in semitones (hold P WHL RANGE).',
  'Misc/Vintage': 'Voice-to-voice variation, as in vintage instruments.',
};
const FX_PARAMS = [null, ['Delay Time', 'Feedback'], ['Delay Time', 'Feedback'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'],
  ['Frequency', 'Pitch Tracking'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Decay', 'Tone']];
const RING_MOD = 7;
// stored with an NRPN, but nothing in OS 1.1.2 reads it (no display, no action in 0x9D0D0F38, no reader): shown, not edited
const NOT_ACTED_ON = new Set([105]);
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : `+${v}`);
const cents = (v) => (v === 700 ? '0' : `${v > 700 ? '+' : ''}${v - 700} cents`);
const parseCents = (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Math.max(0, Math.min(1400, 700 + Number(m[1]))) : null; };
const sectionOf = (group) => (/^(Osc|Mixer|Glide)/.test(group) ? 'osc' : /(Filter|Envelope)/.test(group) ? 'filter'
  : /^(LFO|Poly Mod|Aftertouch)/.test(group) ? 'mod' : /^(Effect|Misc)/.test(group) ? 'fx' : 'perf');
function dynamicOf(group, label) {
  if (group === 'LFO' && label === 'Frequency') return (d) => (d[66] ? { format: (v) => `${LFO_SYNC[Math.min(17, Math.floor(v / 14))]} (${v})` } : {});
  const fx = { 'Effect A': 49, 'Effect B': 50 }[group];
  if (fx != null && /^Parameter [12]$/.test(label)) {
    const k = label.endsWith('1') ? 0 : 1;
    return (d) => {
      const names = FX_PARAMS[d[fx]];
      return { label: names ? `${label} (${names[k]})` : label, ...(k === 1 && d[fx] === RING_MOD ? { format: (v) => (v ? 'On' : 'Off') } : {}) };
    };
  }
  return null;
}
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, def, max, kind, a, b, bn]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? HELP['Chord Memory/Note 1'] : null);
  if (help) p.help = help;
  if (kind === 'p') {
    // a pitch: 0-1400 as a low byte here and a high byte at `a`; its NRPN takes the whole value
    return { ...p, min: 0, max, control: 'knob', format: cents, parse: parseCents, get: (d) => pitchOf(d, byte), set: (d, v) => { setPitch(d, byte, v); },
      send: (v, ctx) => nrpn(ch(ctx), n, v) };
  }
  if (kind === 'L' && b != null) {
    // Osc 3's saw button: parameter 7 (on) and `b` (reverse), one control as the button steps through them
    return { ...p, options: LISTS[a].map((t, v) => [v, t]), get: (d) => (d[byte] ? (d[b] ? 2 : 1) : 0), set: (d, v) => { d[byte] = v ? 1 : 0; d[b] = v === 2 ? 1 : 0; },
      send: (v, ctx) => [...nrpn(ch(ctx), n, v ? 1 : 0), ...nrpn(ch(ctx), bn, v === 2 ? 1 : 0)] };
  }
  if (kind === 'L') {
    p.options = LISTS[a].map((t, v) => [v, t]);
    if (LISTS[a].length === 2 && LISTS[a][0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  } else Object.assign(p, { min: byte === BPM ? 30 : 0, max, control: 'knob', ...(kind === 'c' ? { format: chordNote } : {}) });
  if (byte === FORMAT || NOT_ACTED_ON.has(byte)) p.readOnly = true;
  const dyn = dynamicOf(group, label);
  if (dyn) p.dynamic = dyn;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});

// ------------------------------------------------------------------ the sequence: 64 steps of up to 6 notes
const noteName = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const parseNote = (t) => {
  const m = /^\s*([A-Ga-g])\s*([#b]?)\s*(-?\d+)\s*$/.exec(String(t));
  if (!m) return /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null;
  const v = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return v >= 0 && v <= 127 ? v : null;
};
export const noteAt = (k, s) => SEQ_AT + 128 * k + s;
export const velocityAt = (k, s) => SEQ_AT + 128 * k + 64 + s;
/** Steps in use: up to lane 1's first velocity without bit 7 (0x9D0DBA2C). */
export const sequenceLength = (d) => { for (let s = 0; s < STEPS; s++) if (!(d[velocityAt(0, s)] & BIT7)) return s; return STEPS; };
/** Steps the sequencer goes through before it starts over: 63 and 64 both go through 64 (0x9D0DBB6C). */
export const sequenceCycle = (length) => (length >= 63 ? STEPS : length);
/** Sets the steps in use: lane 1's velocity bit 7 on before the end, off from it. */
export function setSequenceLength(d, length) {
  for (let s = 0; s < STEPS; s++) d[velocityAt(0, s)] = s < length ? d[velocityAt(0, s)] | BIT7 : d[velocityAt(0, s)] & ~BIT7;
  return d;
}
/** The sequence as the OS plays it: {length, cycle, steps: [{used, tie, notes: [[note, velocity]]}]} (notes untransposed). */
export function readSequence(d) {
  const length = sequenceLength(d), cycle = sequenceCycle(length);
  const lanes = d[UNISON] ? 1 : LANES; // Unison: lane 1 only (0x9D0DC0E0)
  const steps = Array.from({ length: cycle }, (_, s) => {
    const used = !!(d[velocityAt(0, s)] & BIT7), tie = s > 0 && !!(d[noteAt(0, s)] & BIT7);
    const notes = [];
    if (used && !tie) for (let k = 0; k < lanes; k++) { const v = d[velocityAt(k, s)] & 0x7f; if (v) notes.push([d[noteAt(k, s)] & 0x7f, v]); }
    return { used, tie, notes };
  });
  return { length, cycle, steps };
}
/** What the sequencer plays over `cycles` passes: ['on', note, velocity] as each step starts, ['off'] at each gate time
 *  that releases (the next step is not tied, or the sequence starts over); notes moved by key - 60, within 0-120
 *  (0x9D0E5B58). */
export function playback(d, { key = 60, cycles = 2 } = {}) {
  const { cycle, steps } = readSequence(d);
  const out = [];
  for (let c = 0; c < cycles; c++) {
    for (let s = 0; s < cycle; s++) {
      for (const [n, v] of steps[s].notes) out.push(['on', Math.max(0, Math.min(120, n + key - 60)), v]);
      const next = (s + 1) % cycle;
      if (!(next !== 0 && d[noteAt(0, next)] & BIT7)) out.push(['off']);
    }
  }
  return out;
}
export const STEP_PARAMS = [];
for (let s = 0; s < STEPS; s++) {
  const tb = noteAt(0, s);
  STEP_PARAMS.push({ key: `s${s + 1}tie`, label: `Step ${s + 1} Tie`, group: 'Step Notes', offset: tb, size: 1, number: tb, nrpn: tb, section: 'seq',
    options: [[0, '-'], [1, 'Tie']], help: 'Holds the notes of the step before: this step starts nothing.',
    get: (d) => d[tb] >> 7, set: (d, v) => { d[tb] = (d[tb] & 0x7f) | (v ? BIT7 : 0); } });
  for (let k = 0; k < LANES; k++) {
    const nb = noteAt(k, s), vb = velocityAt(k, s);
    STEP_PARAMS.push({ key: `s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: 'Step Notes', offset: nb, size: 1, number: nb, nrpn: nb, section: 'seq',
      min: 0, max: 127, control: 'knob', format: (v) => `${noteName(v)} (${v})`, parse: parseNote,
      get: (d) => d[nb] & 0x7f, set: (d, v) => { d[nb] = (d[nb] & BIT7) | (v & 0x7f); } });
    STEP_PARAMS.push({ key: `s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: 'Step Velocities', offset: vb, size: 1, number: vb, nrpn: vb, section: 'seq',
      min: 0, max: 127, control: 'knob', format: (v) => (v ? String(v) : k === 0 ? 'Rest' : 'Off'),
      help: k === 0 ? 'Rest: the step plays nothing. Length sets where the sequence ends.' : 'Off: no note in this lane.',
      get: (d) => d[vb] & 0x7f,
      // lane 1 keeps its step-in-use bit; lanes 2-6 as the recorder writes them (128 + velocity, 0 for none)
      set: k === 0 ? (d, v) => { d[vb] = (d[vb] & BIT7) | (v & 0x7f); } : (d, v) => { d[vb] = v ? BIT7 | (v & 0x7f) : 0; } });
  }
}
const LENGTH = velocityAt(0, 0);
export const LENGTH_PARAM = {
  key: 'seqLength', label: 'Length', group: 'Sequencer', offset: LENGTH, size: 1, number: LENGTH, section: 'perf', min: 0, max: STEPS, control: 'knob', relayout: true,
  help: 'Steps in use. A length of 63 also steps through a silent 64th step (the Trigon-6 counts 63 like 64).',
  get: sequenceLength, set: (d, v) => { setSequenceLength(d, v); },
  // lane 1's 64 velocity bytes, each by its NRPN
  send: (v, ctx, d) => Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), velocityAt(0, s), d[velocityAt(0, s)])).flat(),
};
// the Sequencer card: the length and the record switch first, then the byte the OS stores without acting on it
const SEQ_CARD = [106, 105].map((b) => MAIN_PARAMS.find((p) => p.offset === b));
export const PARAMS = [...MAIN_PARAMS.filter((p) => !SEQ_CARD.includes(p)), LENGTH_PARAM, ...SEQ_CARD, ...STEP_PARAMS];
// Seq Play/Stop: the guide's control NRPN 1088, not stored (0x9D0BDA9C: 0 stops, else starts, with the Seq Jack on Normal)
export const seqPlay = (on, ctx) => nrpn(ch(ctx), 1088, on ? 1 : 0);
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Effects & Misc' },
  { key: 'perf', label: 'Unison, Arp & Clock' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = ['Osc 1', 'Osc 2', 'Osc 3', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Poly Mod', 'Aftertouch',
  'Effects', 'Effect A', 'Effect B', 'Misc', 'Unison', 'Chord Memory', 'Clock', 'Arpeggiator', 'Sequencer', 'Program'].map((group) => ({ group }))
  .concat(['Step Notes', 'Step Velocities'].map((group) => ({ group, wide: true })));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const stepKey = (s, kind, k = '') => `s${s + 1}${kind}${k}`;
const stepLanes = (kind) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const lane = (kd, k) => Array.from({ length: STEPS }, (__, s) => byKey.get(stepKey(s, kd, k)));
    const lanes = Array.from({ length: LANES }, (_, k) => (kind === 'n'
      ? { label: `Note ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, steps: lane('n', k + 1) }
      : { label: `Velocity ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, ...(k === 0 ? { names: { 0: 'Rest' } } : {}), steps: lane('v', k + 1) }));
    if (kind === 'n') lanes.unshift({ label: 'Tie', kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: 'Tie' }, steps: lane('tie') });
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes };
  },
});
// the Generator page (generic/generator.js): parts as the Program page's cards; Hold (a panel latch: held notes would
// keep playing while children are tried) and Record (the RECORD button: it would start step recording) are left alone;
// the chord memory's intervals are generated as a list (a value between two intervals means nothing)
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Osc 1', 'Osc 2', 'Osc 3']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide', ['Glide']],
    ['filter', 'Filter', ['Filter']], ['filterEnv', 'Filter Envelope', ['Filter Envelope']], ['ampEnv', 'Amp Envelope', ['Amp Envelope']],
    ['lfo', 'LFO', ['LFO']], ['polyMod', 'Poly Mod', ['Poly Mod']], ['aftertouch', 'Aftertouch', ['Aftertouch']], ['fx', 'Effects', ['Effects', 'Effect A', 'Effect B']],
    ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['misc', 'Misc', ['Misc']],
    ['seq', 'Sequencer', ['Sequencer', 'Step Notes', 'Step Velocities']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  exclude: ['p104', 'p106'],
  discrete: ['Chord Memory'],
  shorter: true,
};
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Amp Envelope': envelope('Amp Envelope'),
  'Step Notes': { ...stepLanes('n'), note: 'Up to six notes a step (Unison plays Note 1 only). Tie holds the notes of the step before. Steps after Length are dimmed.' },
  'Step Velocities': { ...stepLanes('v'), note: 'Off: no note in that lane; Velocity 1 Rest: the step plays nothing.' },
  'Chord Memory': { note: 'The chord Unison plays when Voices is CHD.' },
};

// ------------------------------------------------------------------ globals: the reply's 24
const POLY_CHAIN_SLAVE = 18;
export const GLOBALS = GLOBAL_ROWS.map(([i, n, label, group, , , texts]) => {
  const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n };
  p.options = texts.map((t, v) => [v, t]);
  // not displayed, not kept over power-off: set by another Trigon-6 whose MIDI Out is Poly Chain (NRPN 1045)
  if (i === POLY_CHAIN_SLAVE) Object.assign(p, { readOnly: true, help: 'On while another Trigon-6 plays this one over Poly Chain: it switches this on with its MIDI Out (NRPN 1045). Not shown on the Trigon-6 and Off after power-on.' });
  if (i === 2) p.help = 'MPE: the six voices follow MIDI channels 2-7 of an MPE controller (lower zone).';
  return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));
/** A global's NRPN with the value's LSB (CC 38) before its MSB (CC 6). The OS's parser (0x9D0CA7B4) posts a value at
 *  each of the two: CC 6 first would set the global to (0 << 7) | the LSB of the NRPN before, for a moment; for MIDI
 *  Channel that moves the channel the Trigon-6 listens on before the right value arrives, for Param Rcv it can turn
 *  NRPN reception off. LSB first posts the right value at once (globals are under 128; a value over the maximum, from
 *  an MSB left at 1 by a program parameter, is ignored and CC 6 then sets it). */
export const globalNrpn = (c, number, v) => [[0xb0 | (c & 15), 0x63, number >> 7], [0xb0 | (c & 15), 0x62, number & 0x7f], [0xb0 | (c & 15), 0x26, v & 0x7f], [0xb0 | (c & 15), 0x06, v >> 7]];

// ------------------------------------------------------------------ messages
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 15, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
const sendable = (d) => Uint8Array.from(first(d));
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 15, prog & 0x7f, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && (raw.length === 5 + GLOBAL_COUNT || raw.length === 5 + 2 * GLOBAL_COUNT);
/** A program or edit buffer message as the Trigon-6 takes it: a program clamped, stored and loaded (114 = 1), an edit
 *  buffer only clamped. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(clampProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE))) };
  if (isEdit(raw)) return { data: clampProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Trigon-6 program message.');
}
/** The globals reply: one byte each (OS 1.1.2) or LS / MS nibbles (the guide's nibbles). */
export function decodeGlobals(raw) {
  const d = new Uint8Array(GLOBAL_COUNT);
  if (raw.length === 5 + GLOBAL_COUNT) d.set(raw.slice(4, 4 + GLOBAL_COUNT));
  else for (let i = 0; i < GLOBAL_COUNT; i++) d[i] = (raw[4 + 2 * i] & 15) | ((raw[5 + 2 * i] & 15) << 4);
  return d;
}
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program: every parameter's default from its range table (0x9D0D0050), the pitches in two bytes. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [p, { def }] of RANGE) d[p] = def;
  for (const p of [3, 4]) setPitch(d, p, RANGE.get(p).def);
  setName(d, NAME_DEFAULT);
  return d;
}

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 39 01 00 00 <major> <minor> <patch> F7 (0x9D0DECC8)
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 1, 1, 2, 0xf7];

// ------------------------------------------------------------------ translator (family "sequential-trigon6")
const FAMILY = 'sequential-trigon6';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const OSCS = [
  { saw: 5, tri: 8, pulse: 11, pw: 14, vol: 17, oct: 0 },
  { saw: 6, tri: 9, pulse: 12, pw: 15, vol: 18, oct: 1, pitch: 3 },
  { saw: 7, tri: 10, pulse: 13, pw: 16, vol: 19, oct: 2, pitch: 4 },
];
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = OSCS.map((o, i) => {
    const wave = d[o.saw] ? (i === 2 && d[107] ? 'saw-down' : 'saw') : d[o.pulse] ? (d[o.pw] === 127 ? 'square' : 'pulse') : d[o.tri] ? 'triangle' : null;
    if (!wave || !d[o.vol]) return { wave: wave || 'saw', on: false, level: 0 };
    const lo = i === 2 && d[2] === 0;
    const octave = i === 2 ? d[2] - 3 : d[o.oct] - 2;
    const fine = o.pitch != null ? pitchOf(d, o.pitch) - 700 : 0;
    return { wave, level: u(d[o.vol], 127), coarse: (lo ? -3 : octave) * 12 + Math.trunc(fine / 100), fine: fine % 100, pulseWidth: u(d[o.pw], 255), ...(i === 1 && d[20] ? { sync: true } : {}), ...(lo ? { lfo: true } : {}) };
  });
  if (d[22]) osc.push({ wave: 'noise', level: u(d[22], 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[UNISON] ? 'unison' : 'poly', portamento: { on: !!d[25], time: u(d[23], 127) }, bendUp: d[26], bendDown: d[26] }, osc,
    filter: { type: 'lpf', slope: d[33] ? 24 : 12, cutoff: u(d[29], 164), resonance: u(d[30], 255), keyTrack: d[31] / 2, envDepth: (d[36] - 127) / 127, env: env(40, 42, 44, 46) },
    amp: { level: u(d[34], 100), env: env(41, 43, 45, 47) },
    lfo: [{ wave: ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'][d[67]], rate: u(d[64], 255), depth: u(d[68], 255) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(first(d)), match: hashBytes(first(d)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(p === BPM ? 30 : 0, Math.min(RANGE.get(p).max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  // by position when the source marks its silent oscillators (on: false), else its first three sounding ones
  const list = (c.osc || []).filter((o) => o && o.wave !== 'noise');
  const oscs = list.some((o) => o.on === false) ? list.slice(0, 3).map((o) => (o.on === false ? null : o)) : list.slice(0, 3);
  OSCS.forEach((o, i) => {
    const s = oscs[i];
    for (const k of ['saw', 'tri', 'pulse']) d[o[k]] = 0;
    if (i === 2) d[107] = 0;
    if (!s) { set(o.vol, 0); return; }
    const w = s.wave;
    if (w === 'saw' || w === 'supersaw' || w === 'saw-down') { d[o.saw] = 1; if (w === 'saw-down') { if (i === 2) d[107] = 1; else r.approximated.push(`Osc ${i + 1}: reverse sawtooth -> sawtooth (only Osc 3 has it)`); } }
    else if (w === 'square' || w === 'pulse') { d[o.pulse] = 1; set(o.pw, w === 'square' ? 127 : (s.pulseWidth ?? 0.5) * 255); }
    else { d[o.tri] = 1; if (w !== 'triangle') r.approximated.push(`Osc ${i + 1}: ${w} -> triangle`); }
    r.mapped.push(`Osc ${i + 1}`);
    set(o.vol, (s.level ?? 1) * 127);
    const semis = Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0;
    const fineC = Number.isFinite(s.fine) ? s.fine : Number.isFinite(s.cents) ? s.cents : 0;
    const oct = Math.max(-2, Math.min(2, Math.round(semis / 12)));
    set(o.oct, i === 2 ? (s.lfo ? 0 : oct + 3) : oct + 2); // Osc 3's Lo: an oscillator at LFO rates
    if (o.pitch != null) setPitch(d, o.pitch, Math.max(0, Math.min(1400, 700 + Math.round((semis - oct * 12) * 100 + fineC))));
    else if (semis - oct * 12 || fineC) r.approximated.push('Osc 1: tuned in octaves only');
  });
  if (oscs[1]?.sync) set(20, 1, 'sync');
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(22, noise ? (noise.level ?? 0.5) * 127 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  set(29, (f.cutoff ?? 1) * 164, 'cutoff'); set(30, (f.resonance ?? 0) * 255, 'resonance');
  if (f.slope) set(33, f.slope >= 18 ? 1 : 0, 'filter slope');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass (the Trigon-6's ladder filter)`);
  if (f.keyTrack != null) set(31, f.keyTrack * 2, 'key tracking');
  if (f.envDepth != null) set(36, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[40, 42, 44, 46], f.env, 'filter'], [[41, 43, 45, 47], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(34, c.amp.level * 100, 'level');
  if (c.voice?.mode === 'mono' || c.voice?.mode === 'unison' || c.voice?.mode === 'legato') set(UNISON, 1, 'mono (unison)');
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide?.on) { set(25, 1); set(23, (glide.time ?? 0.5) * 127, 'glide'); }
  if (Number.isFinite(c.voice?.bendUp)) set(26, c.voice.bendUp, 'bend range');
  const lfo = Array.isArray(c.lfo) ? c.lfo[0] : c.lfo;
  if (lfo) {
    if (lfo.rate != null) set(64, lfo.rate * 255, 'LFO rate');
    if (lfo.depth != null) set(68, lfo.depth * 255, 'LFO depth');
    const shape = { triangle: 0, sine: 0, saw: 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }[lfo.wave];
    if (shape != null) set(67, shape, 'LFO shape');
  }
  return { data: d, report: tidy(r) };
}

// tunings: the OB-6's MIDI Tuning Standard bulk dump (the same receiver code); shared in the Head Library as kind 'tuning'
const TFAMILY = 'sequential-trigon6-tuning';
const tuningToCommon = (d) => { const c = ob6TuningToCommon(d); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => ob6TuningFromCommon(c?.extra?.family === TFAMILY ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot' ? { ...p, help: 'The alternative tuning (1-16) this one replaces on the Trigon-6. Sending it also selects it as Alt Tuning.' } : p));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 16 }, () => tuningInit()) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1) { st.tunings[t - 1] = data; st.globals[14] = t; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals, (x) => x & 0x7f), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Trigon-6 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Trigon-6 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Trigon-6 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'Trigon-6 program request', 0x06: 'Trigon-6 edit buffer request', 0x0e: 'Trigon-6 globals request', 0x0f: 'Trigon-6 globals' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: DSI_SIX_SETUP,
  coverage: 'Edits the Trigon-6 programs: all 108 named parameters with the ranges, defaults and LED texts of its own OS 1.1.2 (three oscillators with their octaves, waves, fine pitch, pulse widths and volumes, sync, Osc 3\'s reverse sawtooth and keyboard switch, noise, feedback / drive, glide, the ladder filter with its 2-pole switch, both envelopes, LFO, Poly Mod, aftertouch, both effects with their sync times, distortion, vintage, unison and its chord memory, clock, arpeggiator and hold, the record switch), the 64-step sequence of six note lanes with ties, rests, velocities and its length as step grids, read as the OS\'s own sequencer plays it, and the 20-character name, live by NRPN; starts and stops the sequence; reads and stores the 1000 programs (writes to the user banks); the 24 globals including MPE and the poly chain state; writes the 16 alternative tunings (MIDI Tuning Standard); keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `Trigon-6 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isTuning(m)) { const t = decodeTuning(m); return [{ key: String(i), label: `Alt tuning ${t.slot}`, name: tuningName(t.data), object: 'tuning', data: t.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      actions: [
        { label: 'Play sequence', title: 'Starts the sequence (Seq Play/Stop, NRPN 1088; the Seq Jack must be Normal)', run: (api) => api.send(seqPlay(true, api.ctx)) },
        { label: 'Stop sequence', title: 'Stops the sequence (NRPN 1088)', run: (api) => api.send(seqPlay(false, api.ctx)) },
      ],
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 100, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: (b) => b < 5,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user bank (0-4); Play selects it (bank select CC 32, then the program change). Banks 5-9 are the factory programs.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Trigon-6 shows only the tuning\'s number)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The Trigon-6 cannot send its alternative tunings back. Send writes this tuning into the chosen slot (1-16) and selects it as Alt Tuning; set Alt Tuning to Normal on the Global page to play in equal temperament again.',
      groupInfo: { 'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' } },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot (1-16) on the Trigon-6 and selects it', build: (data) => tuningFrame(data) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Global', 'MPE'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null && !p.readOnly ? globalNrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Trigon-6 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 100 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { RANGE, simulate, toCommon, fromCommon, identityReply, tuningToCommon, tuningFromCommon };
