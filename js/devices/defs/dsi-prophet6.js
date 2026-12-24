// Dave Smith Instruments / Sequential Prophet-6 (2015): a six-voice analog poly (two VCOs and a sub per voice,
// low-pass and high-pass filters, two envelopes, LFO, poly mod, aftertouch, two digital effects, distortion, unison
// with chord memory, an arpeggiator and a 64-step sequencer of up to six notes a step); 1000 programs (banks 0-4
// user, 5-9 factory). Everything here comes from its own Main OS 1.7.5 (a readable PIC32MZ image:
// re/sequential/prophet6) through the generated dsi-prophet6-data.js (tools/sequential/p6_extract.mjs): each
// parameter's NRPN, range, default and the LED texts the Prophet-6 shows; names from the Operation Manual 1.0 and
// the OS addenda. docs/devices/dsi-prophet6.md.
//
// SysEx (F0 01 2D ...): 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program <1171
// packed> a program, 03 <1171> the edit buffer, 0F the globals (OS 1.7.5: 25 bytes; the manual 1.0: 50 nibbles; sent
// only). Parameter changes: NRPN, program 0-1023, globals 1024-1050.
//
// What the OS does with a program it receives (run in unicorn: tools/sequential/p6_emu.py, check_p6.mjs): every
// value over its maximum becomes its default and a BPM under 30 becomes 120 (0x9D080CB4); a program dump is then
// written to its slot and loaded, and loading upgrades an older format (parameter 105 below 6: the LFO's synced
// rates, the effects' sync times and types, the high-pass envelope amount and resonance) and turns Hold off
// (0x9D076050). The editor does both when it reads a program, and always sends format 6.
//
// The sequence is read as the OS's own step sequencer reads it (0x9D0883C8 length, 0x9D088750 step, 0x9D0889D4 clock
// and gate, 0x9D088570 next step; the recorder in the panel handler 0x9D06EFF0 writes the same bits), checked by running
// that sequencer in unicorn: a note byte's bit 7 is lane 1's tie, a velocity byte's bit 7 marks lane 1's steps in use.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULT, LFO_SYNC, SEQ_DEFAULTS, GLOBALS as GLOBAL_ROWS } from './dsi-prophet6-data.js';
import { DSI_SIX_SETUP } from './unit-setup-common.js';

export const ID = 0x2d;
export const PROGRAM_SIZE = 1024;
export const PARAM_COUNT = 896;
export const FORMAT = 6;
const NAME_AT = 107;
const NAME_LENGTH = 20;
const SEQ_AT = 128;
const STEPS = 64;
const LANES = 6;
const BIT7 = 0x80;
const BANKS = Array.from({ length: 10 }, (_, b) => [b, b < 5 ? `User ${b}` : `Factory ${b - 5}`]);
const progLabel = (b, i) => `${b}${String(i).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;
/** A global by NRPN with the value's LSB (CC 38) before its MSB (CC 6): the OS takes a value at CC 6 with the last LSB
 *  it saw, so MSB first briefly sets the previous NRPN's LSB: for MIDI Channel that moves the channel the Prophet-6
 *  listens on before the right value arrives, for Param Rcv it can turn NRPN reception off (found on the OB-6, which
 *  runs the same parser: tools/sequential/check_ob6.mjs). Globals are under 128. */
export const globalNrpn = (c, number, v) => [[0xb0 | (c & 15), 0x63, number >> 7], [0xb0 | (c & 15), 0x62, number & 0x7f], [0xb0 | (c & 15), 0x26, v & 0x7f], [0xb0 | (c & 15), 0x06, v >> 7]];
const RANGE = new Map([...PROGRAM.map(([p, , , , def, max]) => [p, { def, max }]), ...KEPT.map(([p, , max, def]) => [p, { def, max }])]);
for (let i = 0; i < NAME_LENGTH; i++) RANGE.set(NAME_AT + i, { def: NAME_DEFAULT.padEnd(NAME_LENGTH).charCodeAt(i), max: 127 });
SEQ_DEFAULTS.forEach((def, i) => RANGE.set(SEQ_AT + i, { def, max: 255 }));

// ------------------------------------------------------------------ what the OS does to a program it takes
/** A received program's values: over the maximum -> the default, BPM under 30 -> 120 (0x9D080CB4). */
export function clampProgram(d) {
  for (let p = 0; p < PARAM_COUNT; p++) { const r = RANGE.get(p); if (r && d[p] > r.max) d[p] = r.def; }
  if (d[87] < 30) d[87] = 120;
  return d;
}
// LFO frequency of a synced LFO in formats 0-1: 16 rates in steps of 16, now 18 in steps of 14 (0x9D0761B0)
const OLD_SYNC = [0, 14, 28, 42, 56, 70, 84, 98, 112, 126, 154, 168, 196, 210, 224, 238];
/** The format upgrades of the OS's program load (0x9D076050), by parameter 105; Hold off, format 6. */
export function upgradeProgram(d) {
  const v = d[105];
  if (v < 6) {
    if (v < 2) {
      if (d[61]) d[59] = OLD_SYNC[d[59] >> 4];
      for (const p of [56, 57]) if (d[p] >= 2) d[p] = d[p] + 1 >= 5 ? d[p] + 2 : d[p] + 1;
    }
    if (v <= 2 && d[45] >= 5) d[45] += 1;
    if (v <= 3) d[30] = d[30] >= 128 ? 127 + ((d[30] - 127) >> 1) : 127 - Math.trunc((127 - d[30]) / 2);
    if (v <= 4) d[24] = Math.floor((d[24] * (d[20] < 76 ? 82 : 100 - Math.trunc((18 * (127 - d[20])) / 51))) / 100);
    if (d[45] >= 6) d[45] += 4;
  }
  d[88] = 0;
  d[105] = FORMAT;
  return d;
}
const taken = (d) => upgradeProgram(clampProgram(d));

// ------------------------------------------------------------------ parameters
const HELP = {
  'Oscillator 2/Fine': '127 = in tune.', 'Low-pass Filter/Env Amount': '127 = none; above opens, below closes.', 'High-pass Filter/Env Amount': '127 = none.',
  'Aftertouch/Amount': '127 = none.', 'Poly Mod/Filter Env': '127 = none.', 'Poly Mod/Osc 2': '127 = none.',
  'LFO/Frequency': 'With LFO Sync on, the rate follows the clock: the Prophet-6 shows the note value (frequency / 14).',
  'Effect A/Sync Time': 'The delay time when Clock Sync is on and the type is a delay (BBD, DDL).', 'Effect B/Sync Time': 'The delay time when Clock Sync is on and the type is a delay (BBD, DDL).',
  'Unison/Voices': 'Voices stacked in unison; CHD plays the chord in memory.',
  'Chord Memory/Note 1': 'The chord memorized with Unison (hold a chord, press Unison): semitones above its lowest note, - = none. Set by playing it; it has no NRPN, so a change here goes with the whole program (Send to the edit buffer).',
  'Arpeggiator/Hold': 'The Hold switch: the Prophet-6 turns it off when it loads a program.',
  'Sequencer/Record': 'The RECORD button: On starts step recording on the Prophet-6, Off stops it. Not a sound setting.',
  'Sequencer/Seq On/Off': 'Named in the manual\'s NRPN table (168). Stored, but the Prophet-6 does not act on it: the sequence starts with PLAY (Play sequence above).',
  'Sequencer/Seq Mode': 'Named in the manual\'s NRPN table (170). Stored, but the Prophet-6 does not act on it and shows no value.',
  'Sequencer/Seq Play Mode': 'Named in the manual\'s NRPN table (171). Stored, but the Prophet-6 does not act on it and shows no value.',
  'Program/Format Version': 'The program format: the Prophet-6 upgrades older ones (below 6) when it loads them; the editor does the same.',
  'Misc/Program Volume': 'The prgm vol knob.',
};
const FX_PARAMS = [null, ['Delay Time', 'Feedback'], ['Delay Time', 'Feedback'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'],
  ['Frequency', 'Pitch Tracking'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Decay', 'Tone']];
const RING_MOD = 7;
// stored with an NRPN, but nothing in OS 1.7.5 reads them (no display, no action in 0x9D080F08, no reader): shown, not edited
const NOT_ACTED_ON = new Set([93, 95, 96]);
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : `+${v}`);
const sectionOf = (group) => (/^(Oscillator|Mixer|Glide)/.test(group) ? 'osc' : /(Filter|Envelope)/.test(group) ? 'filter'
  : /^(LFO|Poly Mod|Aftertouch)/.test(group) ? 'mod' : /^Effect/.test(group) ? 'fx' : 'perf');
function dynamicOf(p, group, label) {
  if (group === 'LFO' && label === 'Frequency') return (d) => (d[61] ? { format: (v) => `${LFO_SYNC[Math.min(17, Math.floor(v / 14))].trim()} (${v})` } : {});
  const fx = { 'Effect A': 44, 'Effect B': 45 }[group];
  if (fx != null && /^Parameter [12]$/.test(label)) {
    const k = label.endsWith('1') ? 0 : 1;
    return (d) => {
      const names = FX_PARAMS[d[fx]];
      return { label: names ? `${label} (${names[k]})` : label, ...(k === 1 && d[fx] === RING_MOD ? { format: (v) => (v ? 'On' : 'Off') } : {}) };
    };
  }
  return null;
}
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, def, max, kind, a]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? HELP['Chord Memory/Note 1'] : null);
  if (help) p.help = help;
  if (kind === 'L') {
    p.options = LISTS[a].map((t, v) => [v, t]);
    if (LISTS[a].length === 2 && LISTS[a][0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  }
  else Object.assign(p, { min: byte === 87 ? 30 : 0, max, control: 'knob', ...(kind === 'c' ? { format: chordNote } : {}) });
  if (byte === 105 || NOT_ACTED_ON.has(byte)) p.readOnly = true;
  const dyn = dynamicOf(p, group, label);
  if (dyn) p.dynamic = dyn;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});

// ------------------------------------------------------------------ the sequence: 64 steps of up to 6 notes
// Note lane k: parameter 128 + 128k + step; its velocity 64 further (NRPN = parameter + 128). As the OS's sequencer
// reads them: a note byte's low 7 bits are the note, a velocity byte's low 7 bits the velocity (0 = no note in that
// lane: lane 1's 0 is a rest). Lane 1's note bit 7 is a tie (from step 2 on: the step starts nothing and the notes of
// the step before are not released at its gate time, 0x9D0889D4); lane 1's velocity bit 7 marks a step in use: the
// sequence ends at the first step without it (0x9D0883C8), and a length of 63 is stepped as 64 (0x9D088570: the 64th
// step plays nothing; its tie still holds). The recorder writes 128 + velocity for each note it records, lane 1's
// velocity 128 for a rest, and bit 7 on lane 1's note for each step a held chord is tied over; the bits 7 of lanes 2-6
// are not read. Unison plays lane 1 only; notes are moved by the key held with RECORD (60 = none, 0x9D089050) and
// kept within 0-120 (0x9D0955D8).
const noteName = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const parseNote = (t) => {
  const m = /^\s*([A-Ga-g])\s*([#b]?)\s*(-?\d+)\s*$/.exec(String(t));
  if (!m) return /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null;
  const n = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return n >= 0 && n <= 127 ? n : null;
};
export const noteAt = (k, s) => SEQ_AT + 128 * k + s;
export const velocityAt = (k, s) => SEQ_AT + 128 * k + 64 + s;
/** Steps in use: up to lane 1's first velocity without bit 7 (0x9D0883C8). */
export const sequenceLength = (d) => { for (let s = 0; s < STEPS; s++) if (!(d[velocityAt(0, s)] & BIT7)) return s; return STEPS; };
/** Steps the sequencer goes through before it starts over: 63 and 64 both go through 64 (0x9D088570). */
export const sequenceCycle = (length) => (length >= 63 ? STEPS : length);
/** Sets the steps in use: lane 1's velocity bit 7 on before the end, off from it. */
export function setSequenceLength(d, length) {
  for (let s = 0; s < STEPS; s++) d[velocityAt(0, s)] = s < length ? d[velocityAt(0, s)] | BIT7 : d[velocityAt(0, s)] & ~BIT7;
  return d;
}
/** The sequence as the OS plays it: {length, cycle, steps: [{used, tie, notes: [[note, velocity]]}]} (notes untransposed). */
export function readSequence(d) {
  const length = sequenceLength(d), cycle = sequenceCycle(length);
  const lanes = d[84] ? 1 : LANES; // Unison: lane 1 only (0x9D088750)
  const steps = Array.from({ length: cycle }, (_, s) => {
    const used = !!(d[velocityAt(0, s)] & BIT7), tie = s > 0 && !!(d[noteAt(0, s)] & BIT7);
    const notes = [];
    if (used && !tie) for (let k = 0; k < lanes; k++) { const v = d[velocityAt(k, s)] & 0x7f; if (v) notes.push([d[noteAt(k, s)] & 0x7f, v]); }
    return { used, tie, notes };
  });
  return { length, cycle, steps };
}
/** What the sequencer plays over `cycles` passes: ['on', note, velocity] as each step starts, ['off'] at each gate time
 *  that releases (the next step is not tied, or the sequence starts over); notes moved by key - 60, within 0-120. */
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
  STEP_PARAMS.push({ key: `s${s + 1}tie`, label: `Step ${s + 1} Tie`, group: 'Step Notes', offset: tb, size: 1, number: tb, nrpn: tb + 128, section: 'seq',
    options: [[0, '-'], [1, 'Tie']], help: 'Holds the notes of the step before: this step starts nothing.',
    get: (d) => d[tb] >> 7, set: (d, v) => { d[tb] = (d[tb] & 0x7f) | (v ? BIT7 : 0); } });
  for (let k = 0; k < LANES; k++) {
    const nb = noteAt(k, s), vb = velocityAt(k, s);
    STEP_PARAMS.push({ key: `s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: 'Step Notes', offset: nb, size: 1, number: nb, nrpn: nb + 128, section: 'seq',
      min: 0, max: 127, control: 'knob', format: (v) => `${noteName(v)} (${v})`, parse: parseNote,
      get: (d) => d[nb] & 0x7f, set: (d, v) => { d[nb] = (d[nb] & BIT7) | (v & 0x7f); } });
    STEP_PARAMS.push({ key: `s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: 'Step Velocities', offset: vb, size: 1, number: vb, nrpn: vb + 128, section: 'seq',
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
  help: 'Steps in use. A length of 63 also steps through a silent 64th step (the Prophet-6 counts 63 like 64).',
  get: sequenceLength, set: (d, v) => { setSequenceLength(d, v); },
  // lane 1's 64 velocity bytes, each by its NRPN
  send: (v, ctx, d) => Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), velocityAt(0, s) + 128, d[velocityAt(0, s)])).flat(),
};
// the Sequencer card: the length and the record switch first, then the bytes the OS stores without acting on them
const SEQ_CARD = [94, 93, 95, 96].map((b) => MAIN_PARAMS.find((p) => p.offset === b));
export const PARAMS = [...MAIN_PARAMS.filter((p) => !SEQ_CARD.includes(p)), LENGTH_PARAM, ...SEQ_CARD, ...STEP_PARAMS];
// Seq Play/Stop: the manual's control NRPN 1088, not stored (0x9D06EFF0: 1 starts, 0 stops, with the Seq Jack on Normal)
export const seqPlay = (on, ctx) => nrpn(ch(ctx), 1088, on ? 1 : 0);
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Effects' },
  { key: 'perf', label: 'Unison, Arp & Clock' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Mixer', 'Glide', 'Low-pass Filter', 'High-pass Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Poly Mod', 'Aftertouch',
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
// the Generator page (generic/generator.js): parts as the Program page's cards; Hold (the Prophet-6 turns it off when it
// loads a program) and Record (the RECORD button: it would start step recording) are left alone; the chord memory has
// no NRPN, so it is generated as a list (the morpher then sends the whole program once, half way, not at every step)
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide', ['Glide']],
    ['filters', 'Filters', ['Low-pass Filter', 'High-pass Filter']], ['filterEnv', 'Filter Envelope', ['Filter Envelope']], ['ampEnv', 'Amp Envelope', ['Amp Envelope']],
    ['lfo', 'LFO', ['LFO']], ['polyMod', 'Poly Mod', ['Poly Mod']], ['aftertouch', 'Aftertouch', ['Aftertouch']], ['fx', 'Effects', ['Effects', 'Effect A', 'Effect B']],
    ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['misc', 'Misc', ['Misc']],
    ['seq', 'Sequencer', ['Sequencer', 'Step Notes', 'Step Velocities']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  exclude: ['p88', 'p94'],
  discrete: ['Chord Memory'],
  shorter: true,
};
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Amp Envelope': envelope('Amp Envelope'),
  'Step Notes': { ...stepLanes('n'), note: 'Up to six notes a step (Unison plays Note 1 only). Tie holds the notes of the step before. Steps after Length are dimmed.' },
  'Step Velocities': { ...stepLanes('v'), note: 'Off: no note in that lane; Velocity 1 Rest: the step plays nothing.' },
  'Chord Memory': { note: 'The chord Unison plays when Voices is CHD.' },
};

// ------------------------------------------------------------------ globals: the reply's 25
const POLY_CHAIN_SLAVE = 18;
export const GLOBALS =GLOBAL_ROWS.map(([i, n, label, group, , max, texts]) => {
  const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n };
  p.options = texts.map((t, v) => [v, t]);
  // not displayed, not kept over power-off: set by another Prophet-6 whose MIDI Out is Poly Chain (NRPN 1045)
  if (i === POLY_CHAIN_SLAVE) Object.assign(p, { readOnly: true, help: 'On while another Prophet-6 plays this one over Poly Chain: it switches this on with its MIDI Out (NRPN 1045). Not shown on the Prophet-6 and Off after power-on.' });
  return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));

// ------------------------------------------------------------------ messages
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 15, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
const sendable = (d) => { const x = Uint8Array.from(first(d)); x[105] = FORMAT; return x; };
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 15, prog & 0x7f, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && (raw.length === 5 + GLOBAL_COUNT || raw.length === 5 + 2 * GLOBAL_COUNT);
/** A program or edit buffer message as the Prophet-6 takes it: values clamped, an older format upgraded. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: taken(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: taken(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Prophet-6 program message.');
}
/** The globals reply: one byte each (OS 1.7.5) or LS / MS nibbles (the manual 1.0). */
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
/** The OS's Basic Program: every parameter's default from its range table (0x9D07FF08). */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [p, { def }] of RANGE) d[p] = def;
  setName(d, NAME_DEFAULT);
  return d;
}

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 2D 01 00 00 <major> <minor> <patch> F7 (0x9D08BA78)
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 1, 7, 5, 0xf7];

// ------------------------------------------------------------------ translator (family "dsi-prophet6")
const FAMILY = 'dsi-prophet6';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const SHAPE_WAVE = (v) => (v < 64 ? 'triangle' : v < 191 ? 'saw' : 'pulse'); // the shape knob sweeps triangle -> sawtooth -> pulse
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = [[0, 3, 7], [1, 4, 8]].filter(([, , lv]) => d[lv]).map(([f, sh, lv], i) => ({ wave: SHAPE_WAVE(d[sh]), level: u(d[lv], 127), semitone: d[f] - 24, cents: i ? Math.round(((d[2] - 127) / 127) * 50) : 0 }));
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[84] ? 'mono' : 'poly', glide: d[16] ? u(d[14], 127) : 0 }, osc,
    filter: { type: 'lpf', cutoff: u(d[19], 164), resonance: u(d[20], 255), envDepth: (d[29] - 127) / 127, env: env(35, 37, 39, 41) },
    amp: { level: u(d[27], 127), env: env(36, 38, 40, 42) },
    lfo: [{ rate: u(d[59], 255), depth: u(d[63], 255), wave: ['triangle', 'saw', 'saw-down', 'square', 'random'][d[62]] }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(first(d)), match: hashBytes(first(d)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(p === 87 ? 30 : 0, Math.min(RANGE.get(p).max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  [[0, 3, 7], [1, 4, 8]].forEach(([f, sh, lv], i) => {
    const o = oscs[i];
    if (!o) { set(lv, 0); return; }
    set(sh, { triangle: 0, sine: 0, saw: 127, pulse: 254, square: 254 }[o.wave] ?? 127, `oscillator ${i + 1}`);
    if (o.wave === 'square') set(5 + i, 127);
    set(lv, (o.level ?? 1) * 127);
    if (o.semitone != null) set(f, 24 + o.semitone);
    if (i && o.cents != null) set(2, 127 + (o.cents / 50) * 127);
    if (o.wave === 'sine') r.approximated.push(`oscillator ${i + 1}: sine -> triangle`);
  });
  if ((c.osc || []).some((o) => o?.wave === 'noise')) set(10, 64, 'noise');
  const f = c.filter || {};
  set(19, (f.cutoff ?? 1) * 164, 'cutoff'); set(20, (f.resonance ?? 0) * 255, 'resonance');
  if (f.envDepth != null) set(29, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[35, 37, 39, 41], f.env, 'filter'], [[36, 38, 40, 42], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(27, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') { set(84, 1, 'mono (unison)'); }
  if (c.voice?.glide) { set(16, 1); set(14, c.voice.glide * 127, 'glide'); }
  const lfo = Array.isArray(c.lfo) ? c.lfo[0] : c.lfo;
  if (lfo) { if (lfo.rate != null) set(59, lfo.rate * 255, 'LFO rate'); if (lfo.depth != null) set(63, lfo.depth * 255, 'LFO depth'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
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
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Prophet-6 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Prophet-6 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'Prophet-6 program request', 0x06: 'Prophet-6 edit buffer request', 0x0e: 'Prophet-6 globals request', 0x0f: 'Prophet-6 globals' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: DSI_SIX_SETUP,
  coverage: 'Edits the Prophet-6 programs: all 99 named parameters with the ranges, defaults and LED texts of its own OS 1.7.5 (oscillators, mixer, glide, both filters, envelopes, LFO, poly mod, aftertouch, both effects with their sync times, distortion, unison and its chord memory, clock, arpeggiator, the record switch), the 64-step sequence of six note lanes with ties, rests, velocities and its length as step grids, read as the OS\'s own sequencer plays it, and the 20-character name, live by NRPN; starts and stops the sequence; reads and stores the 1000 programs (writes to the user banks), taking older program formats as the OS upgrades them; the 25 globals including MPE, Vintage and the poly chain state; keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `Prophet-6 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), 236 + i, d[NAME_AT + i])).flat() },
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
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Global', 'MPE'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null && !p.readOnly ? globalNrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Prophet-6 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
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

export const _test = { RANGE, simulate, toCommon, fromCommon, identityReply, taken };
