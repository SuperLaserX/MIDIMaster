// Sequential Fourm (2025): a compact four-voice analog poly with a polyphonic aftertouch keybed (Tactive): two VCOs (A:
// saw and pulse with sync; B: triangle, saw and pulse, with two low-frequency settings), feedback and noise in the mixer,
// a resonant low-pass filter, two ADSR envelopes, one LFO with combinable shapes, the Pro-One style modulation section
// (three sources over a direct and a mod wheel bus to eight destinations), an aftertouch section, unison with a chord
// memory, an arpeggiator that is also a 64-step note / mod sequencer of chords; 2 user and 2 factory banks of 128 programs,
// 64 alternative tunings.
//
// FIRMWARE NEEDED: the Fourm's main OS (Main 1.0.0.1, the one that handles programs and MIDI) is not published; the only
// update, Fourm-Key-OS-1.0.0.2.zip, is the keybed controller's program (an STM32G0 Cortex-M0+ image: it scans the keys
// and pressure sensors and reports them to the main board; tools/sequential/fourm_key.py). So this editor follows
// Sequential's documents (re/sequential/fourm/dl): the MIDI Implementation V1.1 (byte n of a program = NRPN n, the
// ranges; its global table is the Take 5's and partly stale), the User Guide 1.2 (names and value texts: the panel and
// the Param / Global menus), the alternative tuning file (the 64 tuning names); and it is held to the 296 factory
// programs Sequential publishes (every byte inside its range; tools/sequential/check_fourm.mjs). Where the documents are
// silent the sibling OSes read in this repository (Take 5, Pro 3, Prophet-5 Rev4: the same packing, dumps and global
// NRPN block) decide, and docs/devices/seq-fourm.md says which.
//
// SysEx (F0 01 3B ...): 05 bank program request (bank 0-3: U1, U2, F1, F2; program 0-127), 06 edit buffer request, 0E
// globals request; 02 bank program <4688 packed> a program, 03 <4688> the edit buffer (4102 bytes in packed MS-bit
// format: the program's 727 bytes, then zeros), 0F the globals (sent on request only); F0 7E <id> 08 01 <tt> a MIDI
// Tuning Standard bulk dump into alternative tuning 1-64. Parameter changes: NRPN sent as CC 99, 98, 6, 38 (a received
// NRPN completes at CC 38), program 0-726 and globals 4096-4124. Program change with bank select CC 32 = 0-3.
//
// The Fourm's program files (.fourm_prog, .fourm, .fourm_lib, .fourm_bank, templates), the Bank Loader, copy / paste,
// templates, Initialize and snapshots are in seq-fourm-files.js / seq-fourm-pages.js; the Generator page is the generic
// one (generic/generator.js) over this program's parameters, with the parts in GROUPS below.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, tuningItem, tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { dsiSysex, dsiCable, dsiControl } from './unit-setup-common.js';

export const ID = 0x3b;
/** The program's bytes (the MIDI Implementation's parameters 0-726); a dump carries 4102 bytes, the rest zeros. */
export const PROGRAM_SIZE = 727;
const DUMP_BYTES = 4102; // 586 packed groups of 7
const PACKED = 4688;
const NAME_AT = 89;
const NAME_LENGTH = 20;
const STEPS = 64;
const LANES = 4;
const SEQ_RESET = 116;
const BPM = 87;
const ch = (ctx) => ctx?.channel ?? 0;

/** The 16-bit values: the low byte -> its high byte (the MIDI Implementation's "Freq MSB" / "Cutoff MSB"). */
export const HIGH = { 3: 4, 5: 6, 27: 28 };
export const wordOf = (d, p) => (HIGH[p] != null ? d[p] | (d[HIGH[p]] << 8) : d[p]);
export function setWord(d, p, v) { d[p] = v & 0xff; if (HIGH[p] != null) d[HIGH[p]] = (v >> 8) & 0xff; return d; }

// ------------------------------------------------------------------ value texts (the User Guide 1.2)
const L = (names) => names.map((t, v) => [v, t]);
const OFF_ON = L(['Off', 'On']);
const OCT_A = L(['-2', '-1', '0', '+1', '+2']);
const OCT_B = L(['Lo 2', 'Lo 1', '-2', '-1', '0', '+1', '+2']);
const SRC_ROUTE = L(['Off', 'Direct', 'Mod Wheel']);
const DST_ROUTE = L(['Off', 'Direct', 'Mod Wheel', 'Direct + Mod Wheel']);
/** The 64 alternative tunings as Sequential's Fourm tuning file names them (Alternate_Tunings_1-64.syx). */
export const TUNING_NAMES = ['HrmA1-60', 'HrmA-12T', 'Meantone', '1/4TonET', '19ToneET', '31ToneET', 'PythagoC', 'JIA7/5D#', '3-5LattA', '3-7LattA', '7LimBlkC', 'PelSlenB',
  'JIMajYam', 'JIMinYam', 'Partch11', 'Arabian C', '12 of 19tET', '12 of 31mean', 'Riley Albion C#', 'Artusi Lute', 'JS Bach WellTemp', 'Bulgarian Pipes', 'Carlos Alpha',
  'Carlos Beta', 'Carlos Gamma', 'Carlos SuperJust', 'Catler JI-24', 'Chalmers JI-1', 'Chalmers JI-3', 'Chalmers JI-4', 'Chinese 4th Cent', 'Chinese Lu Scale', 'Colonna 1',
  'Colonna 2', 'Darreg JI-19', 'Dorian Diatonic', 'Duodenarium 12t', 'Ellis JI Hrmnium', 'Emp Slendro', 'Emp Tibetan', 'Erlangen JI', 'Euler Monochord', 'Fokker 7lim JI',
  'Bagpipe G', 'Gam UdanMas', 'Grady 7lim JI', 'Harm+Subharm', 'Harrison M. JI F', 'Helmholtz Pure', 'Indian Hindustan', 'Indian Carnatic', 'Indian Vina', 'JI 7 lim 12.1',
  'JI 7 lim 12.2', 'JI 7 lim 12.3', 'JI 3+7 lim 17t', 'Johnston 11 lim', 'Meantone comma', 'Rousseau 1768', 'Santur 16t', 'Vallotti', 'Young-LM Guitar', 'Young-LM WTPno',
  'Young-T WellTmp'];
/** The 65 tunings of the Alt Scale lists: 1 equal temperament, 2-65 the alternative tunings 1-64. */
const SCALES = ['1. Equal Temperment', ...TUNING_NAMES.map((n, i) => `${i + 2}. ${n}`)];
export const CATEGORIES = ['Favorites', 'Misc', 'Pad', 'Lead', 'Bass', 'Poly', 'Keys', 'String', 'Pluck', 'Bell', 'Arp', 'Brass', 'Voice', 'Organ', 'Percussion',
  'Tuned Percussion', 'SFX'];
const signed = (k) => (v) => (v > k ? `+${v - k}` : String(v - k));
const parseSigned = (k, max) => (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Math.max(0, Math.min(max, k + Number(m[1]))) : null; };
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : v <= 60 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the program's parameters
// [byte (= NRPN), label, group, kind, arg, help]
//   kind: 'L' options (arg), 'S' a lit panel button (Off / On), 'n' 0-arg, 'w' a 16-bit value 0-arg, 'b' bipolar around
//   127 (0-arg), 'p' pulse width (-63..+64), 'c' chord note, 'k' kept as read (no parameter in the documents)
const ROWS = [
  [1, 'Octave', 'Osc A', 'L', OCT_A],
  [3, 'Frequency', 'Osc A', 'w', 1400, 'Fine pitch in cents, a fifth down or up (100 = one semitone, 0 = in tune; 12 o\'clock on the knob).'],
  [7, 'Sync', 'Osc A', 'S', null, 'Osc A restarts with every cycle of Osc B (hard sync).'],
  [9, 'Saw', 'Osc A', 'S'],
  [11, 'Pulse', 'Osc A', 'S'],
  [13, 'Pulse Width', 'Osc A', 'p', null, 'Pulse Width A: 0 is a square (50 %); towards -63 or +64 the pulse narrows to silence, negative values with the phase reversed.'],
  [2, 'Octave', 'Osc B', 'L', OCT_B, 'Lo 1 and Lo 2 drop Osc B to LFO range for modulation: Lo 1 still follows the keyboard, Lo 2 does not. Lo 2 is the lowest setting (value 0), then Lo 1, then -2 ... +2.'],
  [5, 'Frequency', 'Osc B', 'w', 1400, 'Fine pitch in cents, a fifth down or up (100 = one semitone, 0 = in tune).'],
  [8, 'Tri', 'Osc B', 'S'],
  [10, 'Saw', 'Osc B', 'S'],
  [12, 'Pulse', 'Osc B', 'S'],
  [14, 'Pulse Width', 'Osc B', 'p', null, 'Pulse Width B: 0 is a square (50 %); towards -63 or +64 the pulse narrows to silence.'],
  [15, 'Osc A', 'Mixer', 'n', 127],
  [16, 'Osc B', 'Mixer', 'n', 127],
  [17, 'Feedback', 'Mixer', 'S', null, 'Routes the filter\'s output back into its input (through soft-clipping diodes).'],
  [18, 'Feedback Level', 'Mixer', 'n', 127],
  [19, 'Noise', 'Mixer', 'S'],
  [20, 'Noise Level', 'Mixer', 'n', 127],
  [21, 'Noise Type', 'Mixer', 'L', L(['White', 'Pink', 'Violet'])],
  [23, 'Glide', 'Glide', 'S'],
  [24, 'Glide Mode', 'Glide', 'L', L(['Fixed Rate', 'Fixed Rate A', 'Fixed Time', 'Fixed Time A']), 'Fixed Rate: the time grows with the interval; Fixed Time: the same time for any interval; A: only when playing legato.'],
  [25, 'Glide Rate', 'Glide', 'n', 127],
  [27, 'Cutoff', 'Filter', 'w', 1023],
  [29, 'Resonance', 'Filter', 'n', 255],
  [30, 'Key Track', 'Filter', 'S'],
  [31, 'Key Track Amount', 'Filter', 'L', L(['Quarter', 'Half', 'Full']), 'How much the cutoff follows the keyboard when Key Track is on (Full: in half steps).'],
  [53, 'Env Amount', 'Filter', 'b', 255, 'How far the filter envelope moves the cutoff; negative values invert it.'],
  [40, 'Attack', 'Filter Envelope', 'n', 255],
  [42, 'Decay', 'Filter Envelope', 'n', 255],
  [44, 'Sustain', 'Filter Envelope', 'n', 127],
  [46, 'Release', 'Filter Envelope', 'n', 255],
  [48, 'Velocity', 'Filter Envelope', 'S', null, 'Key velocity opens the filter further (by Velocity Amount).'],
  [50, 'Velocity Amount', 'Filter Envelope', 'n', 127],
  [41, 'Attack', 'Amp Envelope', 'n', 255],
  [43, 'Decay', 'Amp Envelope', 'n', 255],
  [45, 'Sustain', 'Amp Envelope', 'n', 127],
  [47, 'Release', 'Amp Envelope', 'n', 255],
  [49, 'Velocity', 'Amp Envelope', 'S', null, 'Key velocity changes the loudness (by Velocity Amount).'],
  [51, 'Velocity Amount', 'Amp Envelope', 'n', 127],
  [54, 'Amp Env Amount', 'Amp Envelope', 'n', 255, 'Listed in the MIDI Implementation (NRPN 54); the Fourm\'s panel and menus show no control for it. 127 in every factory program.'],
  [52, 'Env Retrig', 'Amp Envelope', 'S', null, 'Each key press restarts both envelopes from their attack.'],
  [33, 'Sync', 'LFO', 'S', null, 'The LFO follows the clock (BPM or MIDI clock) at Sync Freq.'],
  [34, 'Frequency', 'LFO', 'n', 255],
  [35, 'Sync Freq', 'LFO', 'L', L(['32 Steps', '16 Steps', '8 Steps', '6 Steps', '4 Steps', '3 Steps', '2 Steps', '1.5 Steps', '1 Step', '2/3 Step', '1/2 Step', '1/3 Step',
    '1/4 Step', '1/6 Step', '1/8 Step', '1/16 Step'])],
  [37, 'Reverse Saw', 'LFO', 'S', null, 'The saw shape falls instead of rising.'],
  [38, 'S/H Type', 'LFO', 'L', L(['S/H', 'Random', 'Pink', 'White', 'Violet', 'DC']), 'What the S/H shape gives: sample and hold, a random value per key press, pink / white / violet noise, or a constant (DC).'],
  [65, 'Filt Env Route', 'Modulation', 'L', SRC_ROUTE, 'Which bus the filter envelope goes on: Direct (red) or Mod Wheel (blue: scaled by the mod wheel).'],
  [68, 'Filt Env Amount', 'Modulation', 'b', 254],
  [66, 'Osc B Route', 'Modulation', 'L', SRC_ROUTE, 'Which bus Osc B goes on: Direct (red) or Mod Wheel (blue).'],
  [69, 'Osc B Amount', 'Modulation', 'b', 254],
  [67, 'LFO Route', 'Modulation', 'L', SRC_ROUTE, 'Which bus the LFO goes on: Direct (red) or Mod Wheel (blue).'],
  [70, 'LFO Amount', 'Modulation', 'b', 254],
  [72, 'Freq A', 'Modulation', 'L', DST_ROUTE, 'Which buses modulate this destination: Direct (red), Mod Wheel (blue) or both (purple).'],
  [73, 'Freq B', 'Modulation', 'L', DST_ROUTE],
  [74, 'PW A', 'Modulation', 'L', DST_ROUTE],
  [75, 'PW B', 'Modulation', 'L', DST_ROUTE],
  [76, 'Cutoff', 'Modulation', 'L', DST_ROUTE],
  [77, 'Amp', 'Modulation', 'L', DST_ROUTE],
  [78, 'LFO Freq', 'Modulation', 'L', DST_ROUTE],
  [79, 'LFO Amt', 'Modulation', 'L', DST_ROUTE],
  [71, 'Amount', 'Aftertouch', 'b', 254, 'How much key pressure modulates the chosen destinations (one amount for all).'],
  [80, 'Dest Freq', 'Aftertouch', 'L', L(['Off', 'Freq A', 'Freq B', 'Freq A + B'])],
  [81, 'Dest Filt / Amp', 'Aftertouch', 'L', L(['Off', 'Filt', 'Amp', 'Filt + Amp'])],
  [82, 'Dest LFO', 'Aftertouch', 'L', L(['Off', 'LFO Freq', 'LFO Amt', 'LFO Freq + Amt']), 'The LFO destinations are monophonic: the key pressed hardest sets them. Freq is the first choice, Amt the second.'],
  [58, 'Unison', 'Unison', 'S'],
  [59, 'Unison Vox', 'Unison', 'L', L(['1 Voice', '2 Voices', '3 Voices', '4 Voices', 'Chord']), 'Voices stacked in unison; Chord plays the chord in memory.'],
  [60, 'Unison Detune', 'Unison', 'n', 127],
  [61, 'Note 1', 'Chord Memory', 'c'],
  [62, 'Note 2', 'Chord Memory', 'c'],
  [63, 'Note 3', 'Chord Memory', 'c'],
  [64, 'Note 4', 'Chord Memory', 'c'],
  [110, 'On', 'Arpeggiator', 'S'],
  [111, 'Mode', 'Arpeggiator', 'L', L(['Up', 'Down', 'Up+Down1', 'Up+Down2', 'Random', 'Assign', 'Seq Note', 'Seq Mod']), 'Seq Note and Seq Mod play the program\'s 64-step sequence (notes, or a modulation to Seq Mod Dest).'],
  [112, 'Octave', 'Arpeggiator', 'L', L(['1 Octave', '2 Octaves', '3 Octaves'])],
  [113, 'Arp Repeat', 'Arpeggiator', 'L', L(['Off', '1', '2', '3']), 'How many times each note repeats.'],
  [114, 'Arp Relatch', 'Arpeggiator', 'S', null, 'With Hold on, new notes start a new arpeggio instead of adding to it.'],
  [115, 'Arp Beat Sync', 'Arpeggiator', 'S', null, 'Notes start only on the beat of the clock division.'],
  [87, 'BPM', 'Clock', 'n', 250],
  [88, 'Clock Div', 'Clock', 'L', L(['1/2', '1/4', '1/8', '1/8D', '1/8S', '1/8T', '1/16', '1/16S', '1/16T', '1/32', '1/64'])],
  [26, 'Wheel Range', 'Misc', 'n', 12, 'Pitch wheel range in semitones, up and down.'],
  [56, 'Program Vol', 'Misc', 'n', 127],
  [57, 'Vintage', 'Misc', 'n', 127, 'Simulates aging circuits: small to large differences between the voices.'],
  [83, 'Key Priority', 'Misc', 'L', L(['Low', 'High', 'Last']), 'Which note sounds in unison when several keys are held.'],
  [84, 'Alt Tune', 'Misc', 'L', [[0, 'Use Global'], ...SCALES.map((t, i) => [i + 1, t])], 'An alternative tuning for this program, or the global one.'],
  [85, 'Transpose', 'Misc', 'L', L(['-2 Oct', '-1 Oct', '0', '+1 Oct', '+2 Oct']), 'The keyboard transpose (the TRANSPOSE buttons), saved with the program.'],
  [86, 'Category', 'Misc', 'L', L(CATEGORIES), 'The category the Fourm lists the program under when the global Category is on (0 = Favorites).'],
  [109, 'Editor Byte', 'Misc', 'i', 255, 'A byte for editor software (NRPN 109, as in other Sequential programs). 0-10 in the factory programs.'],
  [117, 'Seq Play Mode', 'Sequencer', 'L', L(['Retrig', 'Continue', 'One Shot', 'Step']), 'Retrig: each key restarts it; Continue: carries on from the next step; One Shot: plays it once; Step: one step per key press.'],
  [118, 'Seq Mod Dest', 'Sequencer', 'L', L(['Osc Freq A', 'Osc Freq B', 'Filter Cutoff', 'MOD 1 Amt', 'MOD 2 Amt', 'MOD 3 Amt', 'LFO Freq', 'Pulse Width A', 'Pulse Width B',
    'Pulse Width All', 'Feedback']), 'What a Seq Mod sequence modulates (by each step\'s note number).'],
  [0, 'Program Format', 'Kept as read', 'k', 255, 'Not in the MIDI Implementation; 1 in every factory program (the place other Sequential programs keep a format version). Kept as read.'],
  [22, 'Reserved 22', 'Kept as read', 'k', 255, 'The MIDI Implementation lists no parameter here (---); 0 in every factory program. Kept as read.'],
  [32, 'Reserved 32', 'Kept as read', 'k', 255, 'The MIDI Implementation lists no parameter here (---); 0 in every factory program. Kept as read.'],
  [39, 'Reserved 39', 'Kept as read', 'k', 255, 'The MIDI Implementation lists no parameter here (---); 0 in every factory program. Kept as read.'],
  [55, 'Reserved 55', 'Kept as read', 'k', 255, 'The MIDI Implementation lists no parameter here (---); 0 in every factory program. Kept as read.'],
];
const sectionOf = (group) => (/^(Osc|Mixer|Glide)/.test(group) ? 'osc' : /^(Filter|Amp)/.test(group) ? 'filter'
  : /^(LFO|Modulation|Aftertouch)/.test(group) ? 'mod' : /^Sequencer/.test(group) ? 'seq' : 'perf');
export const MAIN_PARAMS = ROWS.map(([byte, label, group, kind, arg, help]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: byte, section: sectionOf(group) };
  if (help) p.help = help;
  const send = (v, ctx) => nrpn(ch(ctx), byte, v);
  if (kind === 'w') {
    return { ...p, min: 0, max: arg, control: 'knob', ...(arg === 1400 ? { format: signed(700), parse: parseSigned(700, 1400) } : {}),
      get: (d) => wordOf(d, byte), set: (d, v) => { setWord(d, byte, v); }, send };
  }
  if (kind === 'L') Object.assign(p, { options: arg });
  else if (kind === 'S') Object.assign(p, { options: OFF_ON, control: 'switch' });
  else if (kind === 'b') Object.assign(p, { min: 0, max: arg, control: 'knob', format: signed(127), parse: parseSigned(127, arg) });
  else if (kind === 'p') Object.assign(p, { min: 0, max: 127, control: 'knob', format: signed(63), parse: parseSigned(63, 127) });
  else if (kind === 'c') Object.assign(p, { min: 0, max: 127, control: 'knob', format: chordNote, help: 'The chord Unison plays when Unison Vox is Chord: semitones above its lowest note, - = none (127).' });
  else if (kind === 'k') Object.assign(p, { min: 0, max: arg, input: 'number', readOnly: true });
  else if (kind === 'i') Object.assign(p, { min: 0, max: arg, input: 'number' });
  else Object.assign(p, { min: byte === BPM ? 30 : 0, max: arg, control: 'knob' });
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; }, send };
});
// the LFO's shape buttons: one byte, a bit each (several can be lit); each change sends the whole byte
const LFO_SHAPES = [['Triangle', 0], ['Saw', 1], ['Square', 2], ['S/H', 3]];
export const SHAPE_PARAMS = LFO_SHAPES.map(([label, bit]) => ({
  key: `lfo${bit}`, label, group: 'LFO', offset: 36, size: 1, number: 36, nrpn: 36, section: 'mod', options: OFF_ON, control: 'switch',
  help: 'The LFO shape buttons can be combined: the shapes add up.',
  get: (d) => (d[36] >> bit) & 1, set: (d, v) => { d[36] = v ? d[36] | (1 << bit) : d[36] & ~(1 << bit); },
  send: (v, ctx, d) => nrpn(ch(ctx), 36, d[36]),
}));

// ------------------------------------------------------------------ the sequence: 64 steps of up to four notes (a chord)
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
const stepNote = (v) => (v < 128 ? `${noteName(v)} (${v})` : v === 128 ? 'None' : String(v));
const parseNote = (t) => {
  const s = String(t).trim();
  if (/^none$/i.test(s) || s === '-') return 128;
  const m = /^([A-Ga-g])\s*([#b]?)\s*(-?\d+)/.exec(s);
  if (!m) return /^\d+$/.test(s) ? Math.min(255, Number(s)) : null;
  const v = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return v >= 0 && v <= 127 ? v : null;
};
export const noteAt = (k, s) => 183 + 64 * k + s;
export const velocityAt = (k, s) => 439 + 64 * k + s;
export const restAt = (k, s) => 119 + 8 * k + (s >> 3);
export const tieAt = (k, s) => 151 + 8 * k + (s >> 3);
export const glideAt = (k, s) => 695 + 8 * k + (s >> 3);
const bit = (s) => 1 << (s & 7);
export const isRest = (d, k, s) => !!(d[restAt(k, s)] & bit(s));
export const isTie = (d, k, s) => !!(d[tieAt(k, s)] & bit(s));
export const isGlide = (d, k, s) => !!(d[glideAt(k, s)] & bit(s));
/** The steps before the sequence starts over (Seq Reset, 1-64). */
export const sequenceLength = (d) => Math.max(1, Math.min(STEPS, d[SEQ_RESET]));
/** What step s holds, as the factory programs write it: rest / tie, else the notes of its chord (note 128 = no note in
 *  that voice). */
export function stepContent(d, s) {
  if (isRest(d, 0, s)) return { rest: true };
  if (isTie(d, 0, s)) return { tie: true };
  const notes = [];
  for (let k = 0; k < LANES; k++) { const n = d[noteAt(k, s)]; if (n < 128 && d[velocityAt(k, s)]) notes.push({ note: n, velocity: d[velocityAt(k, s)] }); }
  return { notes, glide: isGlide(d, 0, s) };
}
const FLAG = { r: ['Rest', restAt, 'Rest: nothing plays on this step.'], t: ['Tie', tieAt, 'Tie: the notes hold on through this step.'],
  g: ['Glide', glideAt, 'Glide: the notes glide to the next step (at the Glide Rate, Glide on or not).'] };
export const STEP_PARAMS = [];
for (let k = 0; k < LANES; k++) {
  for (let s = 0; s < STEPS; s++) {
    const nb = noteAt(k, s), vb = velocityAt(k, s);
    STEP_PARAMS.push({ key: `s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: 'Step Notes', offset: nb, size: 1, number: nb, nrpn: nb, section: 'seq',
      min: 0, max: 255, control: 'knob', format: stepNote, parse: parseNote, get: (d) => d[nb], set: (d, v) => { d[nb] = v; },
      send: (v, ctx) => nrpn(ch(ctx), nb, v) });
    STEP_PARAMS.push({ key: `s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: 'Step Velocities', offset: vb, size: 1, number: vb, nrpn: vb, section: 'seq',
      min: 0, max: 255, control: 'knob', get: (d) => d[vb], set: (d, v) => { d[vb] = v; }, send: (v, ctx) => nrpn(ch(ctx), vb, v) });
    for (const [f, [name, at, help]] of Object.entries(FLAG)) {
      const b = at(k, s);
      STEP_PARAMS.push({ key: `s${s + 1}${f}${k + 1}`, label: `Step ${s + 1} ${name} ${k + 1}`, group: `Step ${name}s`, offset: b, size: 1, number: b, nrpn: b, section: 'seq',
        options: [[0, '-'], [1, name]], help,
        get: (d) => (d[b] & bit(s) ? 1 : 0), set: (d, v) => { d[b] = v ? d[b] | bit(s) : d[b] & ~bit(s); },
        send: (v, ctx, d) => nrpn(ch(ctx), b, d[b]) });
    }
  }
}
export const RESET_PARAM = {
  key: 'p116', label: 'Seq Reset', group: 'Sequencer', offset: SEQ_RESET, size: 1, number: SEQ_RESET, nrpn: SEQ_RESET, section: 'seq', min: 1, max: 64, control: 'knob', relayout: true,
  help: 'The step count after which the sequence starts over (recording sets it).', get: (d) => d[SEQ_RESET], set: (d, v) => { d[SEQ_RESET] = v; },
  send: (v, ctx) => nrpn(ch(ctx), SEQ_RESET, v),
};
export const PARAMS = [...MAIN_PARAMS, ...SHAPE_PARAMS, RESET_PARAM, ...STEP_PARAMS];

// ------------------------------------------------------------------ parts of a program: [key, label, bytes]. The generator
// keeps them from the mother or takes them from another program; a template applies the filter, the arpeggiator or the
// sequencer; copy / paste takes the arpeggiator or the sequencer (seq-fourm-files.js). Bytes 0, 22, 32, 39, 55 (kept as
// read) and 109 (Editor Byte) are in no part.
const span = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
export const GROUPS = [
  ['osc', 'Oscillators', span(1, 14)],
  ['mixer', 'Mixer', span(15, 21)],
  ['glide', 'Glide', [23, 24, 25]],
  ['filter', 'Filter', [27, 28, 29, 30, 31, 53]],
  ['filterEnv', 'Filter Envelope', [40, 42, 44, 46, 48, 50]],
  ['ampEnv', 'Amp Envelope', [41, 43, 45, 47, 49, 51, 52, 54]],
  ['lfo', 'LFO', span(33, 38)],
  ['mod', 'Modulation', [65, 66, 67, 68, 69, 70, ...span(72, 79)]],
  ['aftertouch', 'Aftertouch', [71, 80, 81, 82]],
  ['unison', 'Unison & Chord', span(58, 64)],
  ['arp', 'Arpeggiator & Clock', [...span(110, 115), 87, 88]],
  ['misc', 'Misc', [26, 56, 57, 83, 84, 85, 86]],
  ['seq', 'Sequencer', span(116, PROGRAM_SIZE - 1)],
  ['name', 'Name', span(NAME_AT, NAME_AT + NAME_LENGTH - 1)],
];
/** The files the program actions, the Banks and the Generator pages open. */
export const FILE_ACCEPT = '.fourm_prog,.fourm,.fourm_lib,.fourm_seq,.fourm_arp,.fourm_filter,.fourm_bank,.syx,.dat';
/** The generic generator over the program (generic/generator.js): the parts above (the name is its own part there); a
 *  step's note 0-128 (128: no note in that voice) and velocity 0-127 of their 0-255 bytes; Fourm files open and save. */
const GENERATOR = {
  parts: GROUPS.filter(([k]) => k !== 'name').map(([key, label, offsets]) => ({ key, label, offsets })),
  range: (p) => (p.group === 'Step Notes' ? { min: 0, max: 128 } : p.group === 'Step Velocities' ? { min: 0, max: 127 } : null),
  file: {
    accept: FILE_ACCEPT, label: 'A Fourm program file (.fourm_prog, .fourm, .fourm_lib, .fourm_bank, templates) or a .syx',
    saveLabel: 'Save as a .fourm_prog program file',
    read: async (bytes, name) => (await import('./seq-fourm-files.js')).readFile(bytes, name).items
      .map((it) => ({ data: it.data, name: it.name, label: it.bank != null ? progLabel(it.bank, it.prog) : undefined })),
    save: async (d) => ({ bytes: (await import('./seq-fourm-files.js')).progFile(d), name: `${(nameOf(d) || 'Fourm program').replace(/[^\w.-]+/g, '_')}.fourm_prog` }),
  },
};
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'LFO & Modulation' },
  { key: 'perf', label: 'Unison, Arp & Misc' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = ['Osc A', 'Osc B', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Modulation', 'Aftertouch', 'Unison', 'Chord Memory',
  'Arpeggiator', 'Clock', 'Misc', 'Kept as read', 'Sequencer'].map((group) => ({ group }))
  .concat(['Step Notes', 'Step Velocities', 'Step Rests', 'Step Ties', 'Step Glides'].map((group) => ({ group, wide: true })));
const STEP_KIND = { n: 'Note', v: 'Velocity', r: 'Rest', t: 'Tie', g: 'Glide' };
const stepLanes = (kind) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const lanes = Array.from({ length: LANES }, (_, k) => {
      const steps = Array.from({ length: STEPS }, (__, s) => byKey.get(`s${s + 1}${kind}${k + 1}`));
      return kind === 'n' || kind === 'v'
        ? { label: `${STEP_KIND[kind]} ${k + 1}`, kind: 'bar', min: 0, max: kind === 'n' ? 128 : 127, zero: 0, ...(kind === 'n' ? { names: { 128: 'None' } } : {}), steps }
        : { label: `${STEP_KIND[kind]} ${k + 1}`, kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: STEP_KIND[kind] }, steps };
    });
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes };
  },
});
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Amp Envelope': envelope('Amp Envelope'),
  Modulation: { note: 'Sources (left) go on the direct bus or the mod wheel bus; each destination (right) takes one bus or both.' },
  'Step Notes': { ...stepLanes('n'), note: 'A step holds a chord of up to four notes (None: no note in that voice). Steps after Seq Reset are dimmed.' },
  'Step Velocities': stepLanes('v'),
  'Step Rests': { ...stepLanes('r'), note: 'Rest: nothing plays on that step.' },
  'Step Ties': { ...stepLanes('t'), note: 'Tie: the notes hold on through that step.' },
  'Step Glides': { ...stepLanes('g'), note: 'Glide: the notes glide to the next step.' },
  'Chord Memory': { note: 'The chord Unison plays when Unison Vox is Chord.' },
  'Kept as read': { note: 'Bytes the documents name no parameter for: kept as they are.' },
};

// ------------------------------------------------------------------ globals: NRPN 4096-4124, the order of the globals reply,
// with the Global menu's names from the User Guide (docs/devices/seq-fourm.md "Globals"). The MIDI Implementation's table
// (4096-4122) is the Take 5's: it has Mono/Stereo at 4112, Pot Mode at 4113 and Arp Beat Sync at 4122; the Fourm's are Pot
// Mode 4112, Preset Mode 4113, Category 4122, Foot Control 4123 and Seq Review 4124, at those places of the reply too.
// [index (= NRPN - 4096), label, group, options, default]
const GLOBAL_ROWS = [
  [0, 'Coarse Tune', 'Master Tuning', L(Array.from({ length: 25 }, (_, v) => signed(12)(v))), 12],
  [1, 'Fine Tune', 'Master Tuning', L(Array.from({ length: 101 }, (_, v) => signed(50)(v))), 50],
  [2, 'MIDI Channel', 'MIDI', L(['All', ...Array.from({ length: 16 }, (_, c) => String(c + 1))]), 1],
  [3, 'Clock Mode', 'Clock', L(['Off', 'Out', 'In', 'In/Thru']), 0],
  [4, 'Clock Input', 'Clock', L(['MIDI', 'USB']), 0],
  [5, 'Clock Output', 'Clock', L(['None', 'MIDI', 'USB', 'All']), 3],
  [6, 'MIDI Param Out', 'MIDI', L(['Off', 'CC', 'NRPN']), 2],
  [7, 'MIDI Param In', 'MIDI', L(['Off', 'CC', 'NRPN']), 2],
  [8, 'MIDI Control', 'MIDI', OFF_ON, 1],
  [9, 'MIDI SysX', 'MIDI', OFF_ON, 1],
  [10, 'MIDI SysX Port', 'MIDI', L(['MIDI', 'USB']), 1],
  [11, 'MIDI Out Port', 'MIDI', L(['Off', 'MIDI', 'USB', 'All']), 3],
  [12, 'MIDI Prog Send', 'MIDI', OFF_ON, 1],
  [13, 'MIDI Prog Rcv', 'MIDI', OFF_ON, 1],
  [14, 'Arp Xmits MIDI', 'Arp & Seq', OFF_ON, 0],
  [15, 'Local Control', 'Control', L(['All Off', 'Key/Wheels Off', 'On']), 2],
  [16, 'Pot Mode', 'Control', L(['Relative', 'Passthru', 'Jump']), 0],
  [17, 'Preset Mode', 'Misc', OFF_ON, 1],
  [18, 'Exp Pedal Function', 'Control', L(['Filter Full', 'Filter Half', 'Mod Filter Env', 'Mod Osc B', 'Mod LFO', 'Volume']), 0],
  [19, 'FtSw Polarity', 'Control', L(['Normal', 'Reverse']), 0],
  [20, 'Ft Switch Function', 'Control', L(['Sustain', 'Arp Hold', 'Arp Hold Mom', 'Seq Start/Stop', 'Trigger', 'Gate', 'T+G']), 0],
  [21, 'Alt Scale', 'Alt Scale', L(SCALES), 0],
  [22, 'Aftertouch', 'Control', L(['Off', 'Mono', 'Poly']), 2],
  [23, 'Atouch Curve', 'Control', L(['Hard 2', 'Hard 1', 'Medium', 'Soft 1', 'Soft 2']), 2],
  [24, 'Velocity Curve', 'Control', L(['Hard+', 'Hard', 'Medium', 'Soft', 'Soft+']), 2],
  [25, 'Screen Saver', 'Misc', OFF_ON, 1],
  [26, 'Category', 'Misc', OFF_ON, 0],
  [27, 'Foot Control', 'Control', L(['Exp Pedal', 'Foot Switch']), 0],
  [28, 'Seq Review', 'Arp & Seq', OFF_ON, 0],
];
const GLOBAL_HELP = {
  2: 'Changing it here can cut the editor off: set the editor\'s channel to match (or the Fourm to All).',
  6: 'NRPN lets other gear record the Fourm\'s knob moves in full resolution.', 7: 'NRPN lets the editor change sounds live.',
  10: 'The port the Fourm sends and takes SysEx on: dumps, tunings and OS updates go only through this one.',
  16: 'NRPN 4112 (the MIDI Implementation\'s table has Mono/Stereo here and Pot Mode at 4113; to confirm on a unit).',
  17: 'Off: live panel mode (the knobs as they stand); On: the program banks. NRPN 4113 (to confirm on a unit).',
  18: 'What the expression pedal does when Foot Control is Exp Pedal (the MIDI Implementation lists the Take 5\'s values here).',
  20: 'What the foot switch does when Foot Control is Foot Switch.',
  21: 'The tuning for programs whose Alt Tune is Use Global.',
  22: 'The MIDI Implementation calls it Pressure Enable (Off / On); the Global menu offers Off, Mono and Poly.',
  23: 'Medium in the middle, as the keybed\'s five pressure settings; the User Guide lists Medium first (the order to confirm on a unit).',
  24: 'Medium in the middle; the User Guide lists Medium first (the order to confirm on a unit).',
  26: 'On: program selection goes by category (Favorites, Misc, Pad...) instead of by bank. NRPN 4122 (to confirm on a unit).',
  27: 'Whether the pedal jack takes an expression pedal or a foot switch. NRPN 4123 (to confirm on a unit).',
  28: 'On: turning the select knob through a recorded sequence plays each note. NRPN 4124 (to confirm on a unit).',
};
export const GLOBALS = GLOBAL_ROWS.map(([i, label, group, options]) => ({
  key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: 4096 + i, options, ...(GLOBAL_HELP[i] ? { help: GLOBAL_HELP[i] } : {}),
  get: (d) => d[i], set: (d, v) => { d[i] = v; },
}));
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));
/** MIDI Param In = NRPN (global NRPN 4103 = 2). */
export const nrpnReceive = (ctx) => nrpn(ch(ctx), 4103, 2);

// ------------------------------------------------------------------ messages
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 3, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
const sendable = (d) => { const b = new Uint8Array(DUMP_BYTES); b.set(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); return b; };
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 3, prog & 0x7f, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + PACKED + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + PACKED + 1;
/** The globals reply: packed MS-bit groups in NRPN order (global n at message byte 5 + n + n / 7, after each group's
 *  MS-bit byte); the MIDI Implementation's "50 nibbles" is also read. */
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length > 5;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Fourm program message.');
}
/** The globals reply in NRPN order: packed MS-bit groups (as the Take 5 and Pro 3 send theirs), or 50 / 58 nibbles (LS
 *  then MS) as the MIDI Implementation describes. Globals the reply does not hold stay as they were. */
export function decodeGlobals(raw, base = initGlobals()) {
  const body = raw.slice(4, -1);
  const g = Uint8Array.from(base);
  const nibbles = (body.length === 50 || body.length === 58) && body.every((x) => x < 16);
  const vals = nibbles ? Array.from({ length: body.length >> 1 }, (_, i) => (body[2 * i] & 15) | ((body[2 * i + 1] & 15) << 4))
    : Array.from(unpackMS(body, Math.min(GLOBAL_COUNT, body.length - Math.ceil(body.length / 8))));
  vals.slice(0, GLOBAL_COUNT).forEach((v, i) => { g[i] = v; });
  return g;
}
/** The globals reply: packed MS-bit groups (the demo unit's). */
export const globalsFrame = (g) => [0xf0, DSI, ID, 0x0f, ...packMS(Uint8Array.from(g).slice(0, GLOBAL_COUNT)), 0xf7];
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** A Basic Program as the User Guide describes it (Osc A saw only, an open filter, a held amp envelope, the arpeggiator's
 *  defaults: Up+Down1, Relatch on, 1 octave). The Fourm's own Basic Program comes from its OS, which is not published. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  const v = { 0: 1, 1: 2, 2: 4, 9: 1, 13: 63, 14: 63, 15: 127, 18: 100, 20: 127, 26: 2, 31: 2, 34: 128, 36: 1, 45: 127, 50: 127, 51: 127, 53: 127,
    54: 127, 56: 100, 68: 127, 69: 127, 70: 127, 71: 127, 61: 127, 62: 127, 63: 127, 64: 127, 83: 2, 85: 2, 86: 1, 87: 120, 88: 6, 111: 2, 114: 1, 116: 16 };
  for (const [k, x] of Object.entries(v)) d[k] = x;
  setWord(d, 3, 700); setWord(d, 5, 700); setWord(d, 27, 1023);
  return setName(d, 'Basic Program');
}

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 3B 01 00 00 <main OS high, middle, low> F7
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 1, 0, 0, 0xf7];

// ------------------------------------------------------------------ translator (family "sequential-fourm")
const FAMILY = 'sequential-fourm';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const KEYTRACK = [0.25, 0.5, 1];
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 255), decay: u(d[dc], 255), sustain: u(d[s], 127), release: u(d[r], 255) });
  const fine = (p) => wordOf(d, p) - 700;
  const osc = [];
  const a = { wave: d[11] && !d[9] ? 'pulse' : 'saw', level: u(d[15], 127), coarse: (d[1] - 2) * 12 + Math.trunc(fine(3) / 100), fine: fine(3) % 100,
    ...(d[11] ? { pulseWidth: u(Math.abs(d[13] - 63), 64) } : {}), ...(d[7] ? { sync: true } : {}) };
  if (!d[9] && !d[11]) a.on = false;
  osc.push(a);
  const b = { wave: d[8] ? 'triangle' : d[12] && !d[10] ? 'pulse' : 'saw', level: u(d[16], 127), coarse: (Math.max(2, d[2]) - 4) * 12 + Math.trunc(fine(5) / 100), fine: fine(5) % 100,
    ...(d[12] ? { pulseWidth: u(Math.abs(d[14] - 63), 64) } : {}), ...(d[2] < 2 ? { lfoRange: true } : {}) };
  if (!d[8] && !d[10] && !d[12]) b.on = false;
  osc.push(b);
  if (d[19]) osc.push({ wave: 'noise', level: u(d[20], 127) });
  const shapes = d[36];
  const wave = shapes & 1 ? 'triangle' : shapes & 2 ? (d[37] ? 'saw-down' : 'saw') : shapes & 4 ? 'square' : shapes & 8 ? 'sample-hold' : 'triangle';
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[58] ? 'unison' : 'poly', portamento: { on: !!d[23], time: u(d[25], 127) }, bendUp: d[26], bendDown: d[26] }, osc,
    filter: { type: 'lpf', slope: 24, cutoff: u(wordOf(d, 27), 1023), resonance: u(d[29], 255), keyTrack: d[30] ? KEYTRACK[d[31]] ?? 1 : 0, envDepth: (d[53] - 127) / 127, env: env(40, 42, 44, 46) },
    amp: { level: u(d[56], 127), env: env(41, 43, 45, 47) },
    lfo: [{ wave, rate: u(d[34], 255) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
const RANGE = new Map(PARAMS.filter((p) => p.max != null || p.options).map((p) => [p.offset, p.options ? { min: 0, max: Math.max(...p.options.map((o) => o[0])) } : { min: p.min ?? 0, max: p.max }]));
RANGE.set(36, { min: 0, max: 15 }); // the LFO shape bits
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; const g = RANGE.get(p) || { min: 0, max: 255 }; setWord(d, p, Math.max(g.min, Math.min(g.max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const list = (c.osc || []).filter((o) => o && o.wave !== 'noise' && !o.sub);
  const oscs = list.some((o) => o.on === false) ? list.slice(0, 2).map((o) => (o.on === false ? null : o)) : list.slice(0, 2);
  // [octave byte, its 0 value, frequency, level, triangle, saw, pulse, pulse width]
  [[1, 2, 3, 15, null, 9, 11, 13], [2, 4, 5, 16, 8, 10, 12, 14]].forEach(([oct, zero, freq, level, tri, saw, pulse, pw], i) => {
    const s = oscs[i];
    for (const x of [tri, saw, pulse]) if (x != null) set(x, 0);
    if (!s) { set(level, 0); return; }
    const w = s.wave;
    if (w === 'pulse' || w === 'square') { set(pulse, 1, `Osc ${'AB'[i]}`); set(pw, 63 + Math.round((s.pulseWidth ?? 0) * 63)); }
    else if ((w === 'triangle' || w === 'sine') && tri != null) set(tri, 1, `Osc ${'AB'[i]}`);
    else { set(saw, 1, `Osc ${'AB'[i]}`); if (!['saw', 'supersaw'].includes(w)) r.approximated.push(`Osc ${'AB'[i]}: ${w} -> sawtooth`); }
    set(level, (s.level ?? 1) * 127);
    const semis = Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0;
    const fineC = Number.isFinite(s.fine) ? s.fine : Number.isFinite(s.cents) ? s.cents : 0;
    const o = Math.max(-2, Math.min(2, Math.round(semis / 12)));
    set(oct, zero + o);
    set(freq, 700 + Math.round((semis - o * 12) * 100 + fineC));
    if ((semis - o * 12) * 100 + fineC > 700 || (semis - o * 12) * 100 + fineC < -700) r.approximated.push(`Osc ${'AB'[i]}: pitch beyond a fifth from the octave`);
  });
  if (oscs[0]?.sync) set(7, 1, 'sync');
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(19, noise ? 1 : 0); if (noise) set(20, (noise.level ?? 1) * 127, 'noise');
  const f = c.filter || {};
  set(27, (f.cutoff ?? 1) * 1023, 'cutoff'); set(29, (f.resonance ?? 0) * 255, 'resonance');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass (the Fourm's filter)`);
  if (f.keyTrack != null) { set(30, f.keyTrack > 0.1 ? 1 : 0, 'key tracking'); if (f.keyTrack > 0.1) set(31, f.keyTrack < 0.375 ? 0 : f.keyTrack < 0.75 ? 1 : 2); }
  if (f.envDepth != null) set(53, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[40, 42, 44, 46], f.env, 'filter'], [[41, 43, 45, 47], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * (s === 'sustain' ? 127 : 255), `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(56, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono' || c.voice?.mode === 'unison' || c.voice?.mode === 'legato') { set(58, 1, 'mono (unison)'); set(59, c.voice.mode === 'unison' ? 3 : 0); }
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide) { set(23, glide.on === false ? 0 : 1); if (glide.on !== false) set(25, (glide.time ?? 0.5) * 127, 'glide'); }
  const bend = Math.max(c.voice?.bendUp ?? 0, c.voice?.bendDown ?? 0);
  if (bend) set(26, bend, 'bend range');
  const lfo = (Array.isArray(c.lfo) ? c.lfo : c.lfo ? [c.lfo] : [])[0];
  if (lfo) {
    if (lfo.rate != null) set(34, lfo.rate * 255, 'LFO rate');
    const bitOf = { triangle: 1, sine: 1, saw: 2, 'saw-down': 2, square: 4, pulse: 4, 'sample-hold': 8, random: 8 }[lfo.wave];
    if (bitOf) { set(36, bitOf, 'LFO shape'); set(37, lfo.wave === 'saw-down' ? 1 : 0); }
  }
  if ((Array.isArray(c.lfo) ? c.lfo : []).length > 1) r.dropped.push('LFOs beyond one');
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none on the Fourm)');
  return { data: d, report: tidy(r) };
}

// tunings: 64 alternative tunings written by MIDI Tuning Standard bulk dumps (tt 1-64, as Sequential's Fourm tuning file).
// Sent twice, as to the Take 5, Pro 3 and Prophet-5 Rev4, whose receivers (the same SysEx code family) keep a whole tuning
// only from a second identical dump (oberheim-ob6-tuning.js tuningMessages); the Fourm's own receiver is not published.
const TWICE = { twice: true };
const TFAMILY = 'sequential-fourm-tuning';
const tuningToCommon = (dd) => { const c = ob6TuningToCommon(dd); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => {
  const res = ob6TuningFromCommon(c?.extra?.family === TFAMILY ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  if (c?.extra?.family === TFAMILY && c.extra.tuning) { const src = fromBase64(c.extra.tuning); if (src[0] >= 1 && src[0] <= 64) res.data[0] = src[0]; } // slots 1-64 here
  return res;
};
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot'
  ? { ...p, options: Array.from({ length: 64 }, (_, i) => [i + 1, `Tuning ${i + 1} (${TUNING_NAMES[i]})`]), help: 'The alternative tuning (1-64) this one replaces on the Fourm (Alt Scale / Alt Tune show it as number + 1).' }
  : p));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 64 }, () => tuningInit()) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${p + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1 && t <= 64) st.tunings[t - 1] = data; return null; }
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

const BANKS = [[0, 'User 1'], [1, 'User 2'], [2, 'Factory 1'], [3, 'Factory 2']];
export const progLabel = (b, i) => `${b < 2 ? 'U' : 'F'}${(b % 2) + 1}-${String(i + 1).padStart(3, '0')}`;
const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Fourm alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Fourm program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Fourm edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'Fourm program request', 0x06: 'Fourm edit buffer request', 0x0e: 'Fourm globals request', 0x0f: 'Fourm globals' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 19', 'MIDI SysX'), dsiCable('MIDI SysX Port', 'MIDI or USB, the port in use', 'GLOBAL, item 20'),
    dsiControl('MIDI Control', 'GLOBAL, item 18')],
  coverage: 'Edits the Fourm programs: every parameter of the MIDI Implementation with the User Guide\'s names and value texts (both oscillators with octave, fine frequency, waves, sync and pulse width, the mixer with feedback and noise type, glide, the filter with key tracking, both envelopes with velocity, the LFO\'s combinable shapes, sync and S/H types, the modulation section\'s routes, amounts and eight destinations, the aftertouch destinations, unison with its chord memory, the arpeggiator, clock, key priority, alternative tuning, transpose, category), the 64-step sequence of up to four notes a step with rests, ties and glides, and the 20-character name, live by NRPN; reads and stores the 512 programs; the globals; writes the 64 alternative tunings (MIDI Tuning Standard); keeps them in the Branch Library. Fourm program files open and save (.fourm, .fourm_bank, .fourm_lib, .fourm_prog, filter / arp / sequencer templates); a Bank Loader with search and categories, copy / paste of the sequence and the arpeggiator, Initialize, snapshots; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker). Built from Sequential\'s documents, checked against the 296 factory programs: the Fourm\'s main OS is not published.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `Fourm (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  // Measure speed (generic/speedtest.js): the edit buffer written whole (its NRPNs need MIDI Param In set to NRPN),
  // read back and put back
  speedTest: { target: { object: 'program', label: 'Edit buffer', whole: true } },
  sendItems: true, // the Branch Library sends each tuning item twice even when a whole entry is selected (librarian.js)
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  // the Bank Loader with search and categories (seq-fourm-pages.js); the Generator page is the generic one (program.generator)
  pages: [{
    key: 'fourm-banks', label: 'Banks', icon: '▤',
    view: (root, g) => {
      let v = null;
      import('./seq-fourm-pages.js').then((m) => { v = m.banksPage(root, g); }).catch((err) => g.error(err, 'Banks page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    // a tuning goes twice (the editor's .syx holds it twice: one item)
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly ? null : nrpn(ch(ctx), p.nrpn, p.get ? p.get(data) : data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      warning: () => 'Live changes need MIDI Param In set to NRPN on the Fourm (Receive NRPN sets it) and MIDI Control on. Reading and storing need MIDI SysX on, with MIDI SysX Port set to the port this editor uses.',
      actions: [
        { label: 'Receive NRPN', title: "Sets the Fourm's MIDI Param In to NRPN (global NRPN 4103), so it takes the editor's live changes", run: (api) => api.send(nrpnReceive(api.ctx)) },
        // file and program functions (seq-fourm-pages.js)
        ...[
          ['Open file…', 'Load a program from a Fourm file (.fourm_prog, .fourm, .fourm_lib, .fourm_bank, templates) or a .syx, and send it to the edit buffer', (a) => a.open],
          ['Save .fourm_prog', 'Save this program as a .fourm_prog program file', (a) => a.save],
          ['Copy / paste…', 'Copy or paste the sequence or the arpeggiator between programs', (a) => a.copyPaste],
          ['Templates…', 'Save this program as a filter, arpeggiator or sequencer template (.fourm_filter, .fourm_arp, .fourm_seq), or apply one', (a) => a.templates],
          ['Initialize…', 'An empty sequence, or the sound back to the Basic Program (the rest stays)', (a) => a.initialize],
          ['Snapshots…', 'Keep the program as it is now, or go back to a kept one', (a) => a.snapshotMenu],
        ].map(([label, title, pick]) => ({ label, title, run: async (api) => pick((await import('./seq-fourm-pages.js')).programActions)(api) })),
      ],
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      generator: GENERATOR,
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change). The factory banks take stores too (Sequential\'s own Factory Bank 2 update writes them): their programs are on sequential.com.',
      },
      toCommon, fromCommon,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Fourm shows it in the Alt Scale and Alt Tune lists)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The Fourm cannot send its alternative tunings back. Send writes this tuning into the chosen slot (1-64).',
      groupInfo: {
        Slot: { note: 'Sent twice, as the other current Sequential synths need: each copy writes the same tuning.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' },
      },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot (1-64) on the Fourm. The tuning goes out twice: the other current Sequential synths keep the very end of a tuning only from a second copy.',
        build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Master Tuning', 'Clock', 'Control', 'Alt Scale', 'MIDI', 'Arp & Seq', 'Misc'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: (raw) => decodeGlobals(raw),
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'Each change is sent as an NRPN. The Fourm keeps a change only after you enter and leave its Global menu (press GLOBAL twice).',
      groupInfo: { MIDI: { note: 'Channel, Param In, SysX and the ports carry the editor\'s link: change them on the Fourm if the editor loses it.' } },
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.3,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { ROWS, GLOBAL_ROWS, simulate, toCommon, fromCommon, identityReply, tuningToCommon, tuningFromCommon, initGlobals, DUMP_BYTES, PACKED };
