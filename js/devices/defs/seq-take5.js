// Sequential Take 5 (2021): a compact five-voice analog poly (two VCOs a voice with continuously variable shape, a sub
// oscillator, noise, FM and hard sync, a 4-pole low-pass filter with drive, two 5-stage envelopes with an aux envelope
// routing, two LFOs, a 16-slot mod matrix, a digital effect (12 types) and reverb, vintage, distortion, unison with a
// chord memory, an arpeggiator and a 64-step sequencer of five note lanes); 256 user and 256 factory programs (OS 2.x:
// banks 1-9, A-G), 64 alternative tunings. Everything here comes from its own Main OS 2.1.0.2 (an ADSP-SC57x: the ARM
// Cortex-A5 program and its two SHARC+ sound processors' programs are readable; re/sequential/take5) through the generated
// seq-take5-data.js (tools/sequential/take5_extract.mjs): each parameter's NRPN, range, default and the texts the Take 5
// shows; names from the OS and the User's Guide 2.3; the reverb type and the unused bytes from what the SHARC+ programs do
// (tools/sequential/take5_sharc.mjs). docs/devices/seq-take5.md.
//
// SysEx (F0 01 35 ...): 05 bank program request (bank 0-31: 0-15 user, 16-31 factory; program 0-15), 06 edit buffer
// request, 0E globals request; 02 bank program <4688 packed> a program (written to the flash as it comes), 03 <4688> the
// edit buffer, 0F the globals (27 packed, sent only); F0 7E <id> 08 01 a MIDI Tuning Standard bulk dump into alternative
// tuning 1-64 (taken, never sent; taken whole only from a second identical dump: below). Parameter changes: NRPN, program 0-893 (the OS's table), globals 4096-4122; the value
// is taken at CC 38 with the MSB of the last CC 6 (send CC 6 first: the usual order).
//
// What the OS does with a program (run in unicorn: tools/sequential/take5_emu.py, check_take5.mjs): the dump bytes go into
// the edit buffer's words one each, the 16-bit values are put together (2 + 4 << 8, 3 + 5 << 8, 27 + 28 << 8, 125-140 +
// 141-156 << 8: 0x8940E624), every value over its maximum becomes its default and a BPM under 30 becomes 120
// (0x8941B8AC); a program loaded from the flash (02, then selected) first has its format byte 194 set to 0, and when the
// stored one was 0 or 1, Overdrive Mix (52) set to Take 5 (0x8940E6A8). Dumps split the 16-bit values again (0x8940E4EC).
// The editor does the same with what it reads.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULT, SEQ_DEFAULTS, SEQ_MAX, TUNING_NAMES, GLOBALS as GLOBAL_ROWS } from './seq-take5-data.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, tuningItem, tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { dsiSysex, dsiCable, dsiControl } from './unit-setup-common.js';

export const ID = 0x35;
/** The parameters a program holds (the edit buffer's 954 words; the flash and the dumps carry them one byte each). */
export const PROGRAM_SIZE = 954;
const DUMP_BYTES = 4102; // 4096 bytes in 586 packed groups (the last one padded)
const PACKED = 4688;
const NAME_AT = 195;
const NAME_LENGTH = 20;
const STEPS = 64;
const LANES = 5;
const BPM = 173;
const FORMAT = 194;
const OD_MIX = 52;
const LENGTH = 231;
const SEQ_AT = 231;
/** The 16-bit values: the low byte's parameter -> its high byte's (0x8940E624). */
export const HIGH = { 2: 4, 3: 5, 27: 28, ...Object.fromEntries(Array.from({ length: 16 }, (_, k) => [125 + k, 141 + k])) };
const IS_HIGH = new Set(Object.values(HIGH));
const BANKS = Array.from({ length: 32 }, (_, b) => [b, `${b < 16 ? 'User' : 'Factory'} ${bankChar(b)}`]);
function bankChar(b) { const i = b % 16; return i < 9 ? String(i + 1) : 'ABCDEFG'[i - 9]; }
export const progLabel = (b, i) => `${b < 16 ? 'U' : 'F'}${bankChar(b)}${String(i + 1).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ the OS's ranges (0x89430A60): {max, default} per parameter
const RANGE = new Map();
for (const r of PROGRAM) RANGE.set(r[0], { def: r[4], max: r[5] });
for (const [p, , max, def] of KEPT) RANGE.set(p, { def, max });
for (const [lo, hi] of Object.entries(HIGH)) RANGE.set(hi, { def: 0, max: Number(lo) >= 125 ? 254 : 255 });
for (let i = 0; i < NAME_LENGTH; i++) RANGE.set(NAME_AT + i, { def: NAME_DEFAULT.padEnd(NAME_LENGTH).charCodeAt(i), max: 127 });
SEQ_DEFAULTS.forEach((def, i) => { if (!RANGE.has(SEQ_AT + i)) RANGE.set(SEQ_AT + i, { def, max: SEQ_MAX[i] }); });
RANGE.set(953, { def: 24949, max: 28997 }); // past the table's end: the next table's bytes, never reached by a byte
export const wordOf = (d, p) => (HIGH[p] != null ? d[p] | (d[HIGH[p]] << 8) : d[p]);
export function setWord(d, p, v) { d[p] = v & 0xff; if (HIGH[p] != null) d[HIGH[p]] = (v >> 8) & 0xff; return d; }

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The words from a dump's bytes: one each, the 16-bit values put together (0x8940E624). */
export function toWords(d) {
  const w = Array.from({ length: PROGRAM_SIZE }, (_, p) => d[p] ?? 0);
  for (const [lo, hi] of Object.entries(HIGH)) w[lo] |= (d[hi] ?? 0) << 8;
  return w;
}
/** The clamp 0x8941B8AC: a value over its maximum becomes its default, a BPM under 30 too. */
export function clampWords(w) {
  for (let p = 0; p < PROGRAM_SIZE; p++) {
    const r = RANGE.get(p);
    if (w[p] > r.max || (p === BPM && w[p] < 30)) w[p] = r.def;
  }
  return w;
}
/** Bytes as a dump carries them: the 16-bit values split (0x8940E4EC), the low bytes. */
export function toBytes(w) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PROGRAM_SIZE; p++) d[p] = w[p] & 0xff;
  for (const [lo, hi] of Object.entries(HIGH)) d[hi] = (w[lo] >> 8) & 0xff;
  return d;
}
/** A received edit buffer (03): put together and clamped. */
export const clampProgram = (d) => toBytes(clampWords(toWords(d)));
/** A program loaded from the flash (0x8940E6A8): format 194 to 0 (Overdrive Mix to Take 5 when it was 0 or 1), clamped. */
export function loadProgram(d) {
  const w = toWords(d);
  const format = w[FORMAT];
  w[FORMAT] = 0;
  if (format <= 1) w[OD_MIX] = 0;
  return toBytes(clampWords(w));
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'Osc 1/Pitch': 'Fine pitch, 7 semitones down or up in cents (0 = in tune).', 'Osc 2/Pitch': 'Fine pitch, 7 semitones down or up in cents (0 = in tune).',
  'Osc 1/Shape': 'The waveshape, continuously from sine through sawtooth to pulse.', 'Osc 2/Shape': 'The waveshape, continuously from sine through sawtooth to pulse.',
  'Osc 1/Sync 2-1': 'Osc 1 restarts with every cycle of Osc 2 (hard sync).', 'Mixer/FM 2-1': 'Osc 2 modulates the frequency of Osc 1; the Osc 2 level sets the amount.',
  'Osc 2/Filter Bypass': 'Osc 2 goes straight to the amplifier, past the filter.',
  'Mixer/Noise': 'Up from 0 adds white noise (the Take 5 also offers pink noise counter-clockwise on its knob).',
  'Envelopes/Env Routing': 'The ENV ROUTING button: where Env 1 and Env 2 go.', 'Envelopes/Aux Destination': 'Where Env 1 goes as the aux envelope (Env Routing 2 or 3).',
  'Effects/Time': 'The TIME knob; with Clock Sync on and a delay type, Sync Freq sets the time instead.',
  'Effects/Fback/Misc': 'The FBACK/MISC knob: Ring Mod turns pitch tracking off (0) or on; Rotating Speaker: Off, Slow, Fast.',
  'Misc/Overdrive Mix': 'Which voicing the overdrive uses: the Take 5\'s or the Oberheim TEO-5\'s.',
  'Misc/Scale': 'An alternative tuning for this program, or the global one.',
  'Reverb/Reverb Type': 'What the reverb section runs: the reverb, or Off (no reverb, whatever Reverb On says). The Take 5 has no control for it: it only comes with whole programs, so it is shown here but not changed.',
  'Unison/Voices': 'Voices stacked in unison; Chord plays the chord in memory.',
  'Chord Memory/Note 1': 'The chord memorized with Unison: semitones above its lowest note, - = none.',
  'Keyboard/Split Key Note': 'Where the -1 Oct / -2 Oct transpose of the low keys starts.',
  'Clock/BPM': 'The tempo of the arpeggiator, the sequencer and the synced LFOs and delay.',
};
const FX_RING = 10, FX_ROTARY = 11;
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : `+${v}`);
const signed = (k) => (v) => (v > k ? `+${v - k}` : String(v - k));
const parseSigned = (k, max) => (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Math.max(0, Math.min(max, k + Number(m[1]))) : null; };
const sectionOf = (group) => (/^(Osc|Mixer|Glide)/.test(group) ? 'osc' : /^(Filter|Envelope)/.test(group) ? 'filter'
  : /^(LFO|Mod)/.test(group) ? 'mod' : /^(Effects|Reverb|Misc)/.test(group) ? 'fx' : 'perf');
const FX_SYNC = LISTS[PROGRAM.find((r) => r[0] === 51)[7]];
function dynamicOf(p) {
  // the display 0x89412FE4: Time shows Sync Freq with Clock Sync on and a delay type (1-4); Fback/Misc shows On / Off for
  // Ring Mod and Off / Slow / Fast for the rotating speaker
  if (p === 48) return (d) => (d[50] && d[46] >= 1 && d[46] <= 4 ? { format: () => `${FX_SYNC[d[51]]} (Sync Freq)` } : {});
  if (p === 49) return (d) => (d[46] === FX_RING ? { format: (v) => (v ? 'On' : 'Off') } : d[46] === FX_ROTARY ? { format: (v) => (v === 0 ? 'Off' : v === 1 ? 'Slow' : 'Fast') } : {});
  return null;
}
export const MAIN_PARAMS = PROGRAM.map((row) => {
  const [byte, n, label, group, , max, kind] = row;
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  // no NRPN and no control on the Take 5 (the reverb type): shown, not edited (the chord memory notes, which the Take 5
  // writes when a chord is memorized, stay editable for the program dumps)
  if (n == null && group !== 'Chord Memory') p.readOnly = true;
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? HELP['Chord Memory/Note 1'] : null);
  if (help) p.help = help;
  const send = (v, ctx) => nrpn(ch(ctx), n, v);
  if (kind === 'p' || kind === 'w' || kind === 'm') {
    const fmt = kind === 'p' ? signed(700) : kind === 'm' ? signed(127) : String;
    return { ...p, min: 0, max, control: 'knob', format: fmt, ...(kind !== 'w' ? { parse: parseSigned(kind === 'p' ? 700 : 127, max) } : {}),
      get: (d) => wordOf(d, byte), set: (d, v) => { setWord(d, byte, v); }, send };
  }
  if (kind === 'L') {
    p.options = LISTS[row[7]].map((t, v) => [v, t]);
    if (LISTS[row[7]].length === 2 && LISTS[row[7]][0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  } else if (kind === 'o') Object.assign(p, { min: 0, max, control: 'knob', format: signed(row[7]), parse: parseSigned(row[7], max) });
  else Object.assign(p, { min: byte === BPM ? 30 : 0, max, control: 'knob', ...(kind === 'c' ? { format: chordNote } : {}) });
  const dyn = dynamicOf(byte);
  if (dyn) p.dynamic = dyn;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});
// the bytes no control or display shows: read only, with the OS's evidence in their help
export const KEPT_PARAMS = KEPT.map(([byte, n, max, def, name, note]) => ({
  key: `k${byte}`, label: name, group: 'Kept as read', offset: byte, size: 1, number: byte, nrpn: n, section: 'perf', min: 0, max: Math.min(max, 255),
  control: 'knob', readOnly: true, help: `Not shown on the Take 5. ${note[0].toUpperCase()}${note.slice(1)}.`, get: (d) => d[byte], set: (d, v) => { d[byte] = v; },
}));

// ------------------------------------------------------------------ the sequence: 64 steps of five note lanes
const noteName = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const parseNote = (t) => {
  const m = /^\s*([A-Ga-g])\s*([#b]?)\s*(-?\d+)\s*$/.exec(String(t));
  if (!m) return /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null;
  const v = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return v >= 0 && v <= 127 ? v : null;
};
export const noteAt = (k, s) => 313 + 128 * k + s;
export const velocityAt = (k, s) => 377 + 128 * k + s;
export const restAt = (k, s) => 233 + 8 * k + (s >> 3);
export const tieAt = (k, s) => 273 + 8 * k + (s >> 3);
const bit = (s) => 1 << (s & 7);
export const isRest = (d, k, s) => !!(d[restAt(k, s)] & bit(s));
export const isTie = (d, k, s) => !!(d[tieAt(k, s)] & bit(s));
/** The steps the sequencer goes through: the length, 0 counting as 1 (0x8941C2B4). */
export const sequenceLength = (d) => Math.max(1, Math.min(STEPS, d[LENGTH]));
/** A lane as the OS's sequencer plays it (0x8941C598): a step starts its note unless its rest bit is set or its velocity is
 *  0; it sounds through every following step whose tie bit is set on the step before. [{step, note, velocity, steps}] */
export function laneNotes(d, k) {
  const len = sequenceLength(d), out = [];
  for (let s = 0; s < len; s++) {
    if (s > 0 && isTie(d, k, s - 1)) continue; // held from the step before
    if (isRest(d, k, s) || !d[velocityAt(k, s)]) continue;
    let n = 1;
    while (s + n < len && isTie(d, k, s + n - 1)) n++;
    out.push({ step: s, note: d[noteAt(k, s)], velocity: d[velocityAt(k, s)], steps: n });
  }
  return out;
}
const STEP_KIND = { n: 'Note', v: 'Velocity', r: 'Rest', t: 'Tie' };
const stepNrpn = (b) => b - 60;
export const STEP_PARAMS = [];
for (let k = 0; k < LANES; k++) {
  for (let s = 0; s < STEPS; s++) {
    const nb = noteAt(k, s), vb = velocityAt(k, s), rb = restAt(k, s), tb = tieAt(k, s);
    STEP_PARAMS.push({ key: `s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: 'Step Notes', offset: nb, size: 1, number: nb, nrpn: stepNrpn(nb), section: 'seq',
      min: 0, max: 127, control: 'knob', format: (v) => `${noteName(v)} (${v})`, parse: parseNote, get: (d) => d[nb], set: (d, v) => { d[nb] = v; } });
    STEP_PARAMS.push({ key: `s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: 'Step Velocities', offset: vb, size: 1, number: vb, nrpn: stepNrpn(vb), section: 'seq',
      min: 0, max: 127, control: 'knob', format: (v) => (v ? String(v) : 'Off'), get: (d) => d[vb], set: (d, v) => { d[vb] = v; } });
    STEP_PARAMS.push({ key: `s${s + 1}r${k + 1}`, label: `Step ${s + 1} Rest ${k + 1}`, group: 'Step Rests', offset: rb, size: 1, number: rb, nrpn: stepNrpn(rb), section: 'seq',
      options: [[0, '-'], [1, 'Rest']], help: 'Rest: this lane plays nothing on this step.',
      get: (d) => (d[rb] & bit(s) ? 1 : 0), set: (d, v) => { d[rb] = v ? d[rb] | bit(s) : d[rb] & ~bit(s); },
      send: (v, ctx, d) => nrpn(ch(ctx), stepNrpn(rb), d[rb]) });
    STEP_PARAMS.push({ key: `s${s + 1}t${k + 1}`, label: `Step ${s + 1} Tie ${k + 1}`, group: 'Step Ties', offset: tb, size: 1, number: tb, nrpn: stepNrpn(tb), section: 'seq',
      options: [[0, '-'], [1, 'Tie']], help: 'Tie: this lane\'s note holds on into the next step.',
      get: (d) => (d[tb] & bit(s) ? 1 : 0), set: (d, v) => { d[tb] = v ? d[tb] | bit(s) : d[tb] & ~bit(s); },
      send: (v, ctx, d) => nrpn(ch(ctx), stepNrpn(tb), d[tb]) });
  }
}
export const LENGTH_PARAM = {
  key: 'seqLength', label: 'Length', group: 'Sequencer', offset: LENGTH, size: 1, number: LENGTH, nrpn: 171, section: 'perf', min: 0, max: STEPS, control: 'knob', relayout: true,
  help: 'Steps the sequencer plays (0 plays one step).', get: (d) => d[LENGTH], set: (d, v) => { d[LENGTH] = v; },
};
export const PARAMS = [...MAIN_PARAMS, LENGTH_PARAM, ...STEP_PARAMS, ...KEPT_PARAMS];
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'LFOs & Mod Matrix' }, { key: 'fx', label: 'Effects & Misc' },
  { key: 'perf', label: 'Unison, Arp & Keyboard' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = ['Osc 1', 'Osc 2', 'Mixer', 'Glide', 'Filter', 'Envelope 1', 'Envelope 2', 'Envelopes', 'LFO 1', 'LFO 2', 'Mod Matrix',
  'Effects', 'Reverb', 'Misc', 'Unison', 'Chord Memory', 'Clock', 'Arpeggiator', 'Keyboard', 'Sequencer', 'Kept as read'].map((group) => ({ group }))
  .concat(['Step Notes', 'Step Velocities', 'Step Rests', 'Step Ties'].map((group) => ({ group, wide: true })));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const stepLanes = (kind) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const lanes = Array.from({ length: LANES }, (_, k) => {
      const steps = Array.from({ length: STEPS }, (__, s) => byKey.get(`s${s + 1}${kind}${k + 1}`));
      return kind === 'n' || kind === 'v'
        ? { label: `${STEP_KIND[kind]} ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, ...(kind === 'v' ? { names: { 0: 'Off' } } : {}), steps }
        : { label: `${STEP_KIND[kind]} ${k + 1}`, kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: STEP_KIND[kind] }, steps };
    });
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes };
  },
});
// the Generator page (generic/generator.js): parts as the Program page's cards (the bytes kept as read are in none);
// the chord memory has no NRPN, so it is generated as a list (the morpher then sends the whole program once, half way,
// not at every step)
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Osc 1', 'Osc 2']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide', ['Glide']], ['filter', 'Filter', ['Filter']],
    ['env', 'Envelopes', ['Envelope 1', 'Envelope 2', 'Envelopes']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']], ['mod', 'Mod Matrix', ['Mod Matrix']],
    ['fx', 'Effects', ['Effects', 'Reverb']], ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']],
    ['misc', 'Keyboard & Misc', ['Keyboard', 'Misc']], ['seq', 'Sequencer', ['Sequencer', 'Step Notes', 'Step Velocities', 'Step Rests', 'Step Ties']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  discrete: ['Chord Memory'],
  shorter: true,
};
const GROUP_INFO = {
  'Envelope 1': envelope('Envelope 1'), 'Envelope 2': envelope('Envelope 2'),
  'Step Notes': { ...stepLanes('n'), note: 'Five note lanes, one per voice. Steps after Length are dimmed.' },
  'Step Velocities': { ...stepLanes('v'), note: 'Off: the lane plays nothing on that step.' },
  'Step Rests': { ...stepLanes('r'), note: 'Rest: the lane plays nothing on that step.' },
  'Step Ties': { ...stepLanes('t'), note: 'Tie: the note holds on into the next step.' },
  'Chord Memory': { note: 'The chord Unison plays when Voices is Chord.' },
  'Kept as read': { note: 'Bytes the Take 5 keeps but never shows: kept as they are.' },
};

// ------------------------------------------------------------------ globals: the dump's 27
export const GLOBALS = GLOBAL_ROWS.map(([i, n, label, group, , , texts]) => {
  const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n, options: texts.map((t, v) => [v, t]) };
  if (i === 7) p.help = 'NRPN lets the editor change sounds live.';
  if (i === 21) p.help = 'The tuning for programs whose Scale is Use Global.';
  return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
/** MIDI Param Rcv = NRPN: the OS takes global NRPNs whatever Param Rcv is (only MIDI Control must be on). */
export const nrpnReceive = (ctx) => nrpn(ch(ctx), 4103, 2);
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));

// ------------------------------------------------------------------ messages
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 31, prog & 15, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
const sendable = (d) => { const b = new Uint8Array(DUMP_BYTES); b.set(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); return b; };
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 31, prog & 15, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + PACKED + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + PACKED + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length === 4 + 32 + 1;
/** A program or edit buffer message as the Take 5 takes it: a program stored and loaded, an edit buffer clamped. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: clampProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Take 5 program message.');
}
/** The globals reply as the OS sends it (0x89409044): the 27 globals and a zero, in 4 packed groups. */
export const globalsFrame = (g) => [0xf0, DSI, ID, 0x0f, ...packMS(Uint8Array.from([...Array.from(g).slice(0, GLOBAL_COUNT), 0])), 0xf7];
/** The globals reply: 27 bytes in packed MS-bit format (0x89409044). */
export const decodeGlobals = (raw) => unpackMS(raw.slice(4, -1), GLOBAL_COUNT);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program: every parameter's default from its range table (0x8941B684), split as a dump carries it. */
export function initProgram() {
  const w = Array.from({ length: PROGRAM_SIZE }, (_, p) => RANGE.get(p).def);
  for (const hi of IS_HIGH) w[hi] = 0;
  w[953] = 0;
  const d = toBytes(w);
  return setName(d, NAME_DEFAULT);
}

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 35 01 00 00 <major> <minor> <patch> F7 (0x89409604; 36 when the OS runs a TEO-5)
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 2, 1, 0, 0xf7];

// ------------------------------------------------------------------ translator (family "sequential-take5")
const FAMILY = 'sequential-take5';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const OSCS = [{ oct: 0, pitch: 2, shape: 6, level: 23 }, { oct: 1, pitch: 3, shape: 7, level: 24 }];
const waveOf = (v) => (v < 64 ? 'sine' : v < 191 ? 'saw' : v === 254 ? 'square' : 'pulse');
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = OSCS.map((o) => {
    if (!d[o.level]) return { wave: waveOf(d[o.shape]), on: false, level: 0 };
    const fine = wordOf(d, o.pitch) - 700;
    return { wave: waveOf(d[o.shape]), level: u(d[o.level], 127), coarse: (d[o.oct] - 2) * 12 + Math.trunc(fine / 100), fine: fine % 100,
      ...(waveOf(d[o.shape]) === 'pulse' ? { pulseWidth: u(254 - d[o.shape], 127) } : {}), ...(o.oct === 0 && d[12] ? { sync: true } : {}) };
  });
  if (d[25]) osc.push({ wave: 'square', level: u(d[25], 127), coarse: (d[0] - 3) * 12, sub: true });
  if (d[26]) osc.push({ wave: 'noise', level: u(d[26], 127) });
  const routing = d[107];
  const filterEnv = routing === 0 ? env(89, 92, 95, 98) : env(90, 93, 96, 99);
  const envDepth = routing === 0 ? (d[83] - 127) / 127 : d[84] / 127;
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[35] ? 'unison' : 'poly', portamento: { on: !!d[20], time: u(d[8], 127) }, bendUp: d[21], bendDown: d[22] }, osc,
    filter: { type: 'lpf', slope: 24, cutoff: u(wordOf(d, 27), 1023), resonance: u(d[29], 255), keyTrack: u(d[31], 127), envDepth, env: filterEnv },
    amp: { level: u(d[34], 127), env: routing === 2 ? { attack: 0, decay: 0, sustain: 1, release: 0 } : env(90, 93, 96, 99) },
    lfo: [0, 1].map((i) => ({ wave: ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'][d[67 + i]], rate: u(d[63 + i], 255), depth: Math.abs(d[65 + i] - 127) / 127 })),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; setWord(d, p, Math.max(p === BPM ? 30 : 0, Math.min(RANGE.get(p).max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const list = (c.osc || []).filter((o) => o && o.wave !== 'noise' && !o.sub);
  const oscs = list.some((o) => o.on === false) ? list.slice(0, 2).map((o) => (o.on === false ? null : o)) : list.slice(0, 2);
  OSCS.forEach((o, i) => {
    const s = oscs[i];
    if (!s) { set(o.level, 0); return; }
    const w = s.wave;
    const shape = w === 'sine' || w === 'triangle' ? 0 : w === 'square' ? 254 : w === 'pulse' ? 254 - Math.round((s.pulseWidth ?? 0.5) * 127) : 127;
    if (!['sine', 'triangle', 'saw', 'supersaw', 'square', 'pulse'].includes(w)) r.approximated.push(`Osc ${i + 1}: ${w} -> sawtooth`);
    else if (w === 'triangle') r.approximated.push(`Osc ${i + 1}: triangle -> sine`);
    set(o.shape, shape, `Osc ${i + 1}`);
    set(o.level, (s.level ?? 1) * 127);
    const semis = Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0;
    const fineC = Number.isFinite(s.fine) ? s.fine : Number.isFinite(s.cents) ? s.cents : 0;
    const oct = Math.max(-2, Math.min(2, Math.round(semis / 12)));
    set(o.oct, oct + 2);
    setWord(d, o.pitch, Math.max(0, Math.min(1400, 700 + Math.round((semis - oct * 12) * 100 + fineC))));
  });
  if (oscs[0]?.sync) set(12, 1, 'sync');
  const sub = (c.osc || []).find((o) => o?.sub);
  set(25, sub ? (sub.level ?? 0.5) * 127 : 0, sub ? 'sub oscillator' : null);
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(26, noise ? (noise.level ?? 0.5) * 127 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  set(27, (f.cutoff ?? 1) * 1023, 'cutoff'); set(29, (f.resonance ?? 0) * 255, 'resonance');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass (the Take 5's 4-pole filter)`);
  if (f.keyTrack != null) set(31, f.keyTrack * 127, 'key tracking');
  set(107, 0); // Env 1 to the filter, Env 2 to the amplifier
  if (f.envDepth != null) set(83, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[89, 92, 95, 98], f.env, 'filter'], [[90, 93, 96, 99], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(34, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono' || c.voice?.mode === 'unison' || c.voice?.mode === 'legato') set(35, 1, 'mono (unison)');
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide?.on) { set(20, 1); set(8, (glide.time ?? 0.5) * 127, 'glide'); set(9, (glide.time ?? 0.5) * 127); }
  if (Number.isFinite(c.voice?.bendUp)) set(21, c.voice.bendUp, 'bend range');
  if (Number.isFinite(c.voice?.bendDown)) set(22, c.voice.bendDown);
  const lfos = Array.isArray(c.lfo) ? c.lfo : c.lfo ? [c.lfo] : [];
  lfos.slice(0, 2).forEach((lfo, i) => {
    if (lfo.rate != null) set(63 + i, lfo.rate * 255, `LFO ${i + 1} rate`);
    if (lfo.depth != null) set(65 + i, 127 + lfo.depth * 127, `LFO ${i + 1} depth`);
    const shape = { triangle: 0, sine: 0, saw: 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }[lfo.wave];
    if (shape != null) set(67 + i, shape, `LFO ${i + 1} shape`);
  });
  return { data: d, report: tidy(r) };
}

// tunings: 64 alternative tunings written by MIDI Tuning Standard bulk dumps (the OB-6's format: 0x89409604 stores tuning
// tt (1-64, 0 ignored) and sets global Scale to it). Its first pass sets the countdown 0x895F82DE to 400 after the sub-ID
// (0x89409956), and its second reads 401 bytes from the input ring 0x896078FC: key 127's last byte is what the ring held at
// the dump's byte 404 from its 7E (0 after start-up). The rest of the dump still lands in the ring and the next message
// only resets its indices (0x894086D4), so a second identical dump is stored whole: the editor sends each tuning twice
// (oberheim-ob6-tuning.js tuningMessages; checked in the emulator, check_take5.mjs part 7).
const TWICE = { twice: true };
const TFAMILY = 'sequential-take5-tuning';
const tuningToCommon = (dd) => { const c = ob6TuningToCommon(dd); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => {
  const res = ob6TuningFromCommon(c?.extra?.family === TFAMILY ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  if (c?.extra?.family === TFAMILY && c.extra.tuning) { const src = fromBase64(c.extra.tuning); if (src[0] >= 1 && src[0] <= 64) res.data[0] = src[0]; } // slots 1-64 here
  return res;
};
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot'
  ? { ...p, options: Array.from({ length: 64 }, (_, i) => [i + 1, `Tuning ${i + 1} (${TUNING_NAMES[i]})`]), help: 'The alternative tuning (1-64) this one replaces on the Take 5. Sending it also selects it as the global Scale.' }
  : p));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 64 }, () => tuningInit()) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Basic P${p + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1 && t <= 64) { st.tunings[t - 1] = data; st.globals[21] = t; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [globalsFrame(st.globals)];
      if (isProgram(b)) st.slots.set(`${b[4]}:${b[5]}`, unpackMS(b.slice(6, -1), PROGRAM_SIZE));
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Take 5 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Take 5 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Take 5 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'Take 5 program request', 0x06: 'Take 5 edit buffer request', 0x0e: 'Take 5 globals request', 0x0f: 'Take 5 globals' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 21', 'MIDI Sysex On'), dsiCable('MIDI Sysex Cable', 'MIDI or USB, the port in use', 'GLOBAL, item 22'),
    { ...dsiControl('MIDI Control On', 'GLOBAL, item 20', 'everything: with it off the Take 5 takes no MIDI from here.'), required: true }],
  coverage: 'Edits the Take 5 programs: all 145 named parameters with the ranges, defaults and screen texts of its own OS 2.1.0.2 (two oscillators with octave, fine pitch, shape, glide, key follow, sync, FM and Osc 2\'s filter bypass, the mixer with sub oscillator and noise, glide, the filter with drive and key tracking, both envelopes with delay, velocity, routing, aux destination and repeat, both LFOs with sync, destination, reset and slew, the 16-slot mod matrix, the effect with its 12 types and sync, the reverb (its type shown read only), vintage, distortion, overdrive mix, scale, unison with its chord memory, the arpeggiator, the keyboard transpose and split), the 64-step sequence of five note lanes with velocities, rests, ties and its length, read as the OS\'s own sequencer plays it, and the 20-character name, live by NRPN; reads and stores the 512 programs (writes to the user banks); the 27 globals; writes the 64 alternative tunings (MIDI Tuning Standard); keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `Take 5 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  sendItems: true, // the Branch Library sends each tuning item twice even when a whole entry is selected (librarian.js)
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    // a tuning goes twice to be taken whole (the editor's .syx holds it twice: one item)
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i - 56, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly ? null : nrpn(ch(ctx), p.nrpn, p.get ? p.get(data) : data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      warning: () => 'Live changes need MIDI Param Rcv set to NRPN on the Take 5 (Receive NRPN sets it) and MIDI Control on.',
      actions: [
        { label: 'Receive NRPN', title: "Sets the Take 5's MIDI Param Rcv to NRPN (global NRPN 4103), so it takes the editor's live changes", run: (api) => api.send(nrpnReceive(api.ctx)) },
      ],
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 16, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: (b) => b < 16,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user bank; Play selects it (bank select CC 32, then the program change). The factory banks are read only.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Take 5 shows it in the Scale menus)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The Take 5 cannot send its alternative tunings back. Send writes this tuning into the chosen slot (1-64) and selects it as the global Scale.',
      groupInfo: {
        Slot: { note: 'Sent twice: the Take 5 reads the end of a tuning from the first copy.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' },
      },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot (1-64) on the Take 5 and selects it. The tuning goes out twice: from the first copy the Take 5 keeps all but the very end (a tiny part of the top key\'s pitch), and the second copy completes it.',
        build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Global'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Take 5 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 16 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.3,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { RANGE, simulate, toCommon, fromCommon, identityReply, tuningToCommon, tuningFromCommon };
