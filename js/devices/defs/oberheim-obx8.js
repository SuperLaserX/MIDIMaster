// Oberheim OB-X8 (2022): eight analog voices with the oscillators, filters and envelopes of the OB-X, OB-Xa and OB-8: two VCOs,
// six filter types and a gain-compensated four-pole, two envelopes, the OB-8's LFO with its Page 2 settings, a vibrato LFO, an
// arpeggiator, portamento, unison, hold / chord. Six user banks of 128 programs and their six factory copies; splits and doubles
// of two programs (Split / Double point to programs, Split+ / Double+ hold their own copies, Binaural plays one program twice);
// 63 alternative tunings. The keyboard and the module take the same messages (the module's identity is 59).
// Everything here comes from its own Main OS 2.0.0.1 (an ADSP-SC57x; its ARM program is readable) through the generated
// oberheim-obx8-data.js, and was run in it (tools/oberheim/obx8_emu.py, check_obx8.mjs). docs/devices/oberheim-ob-x8.md.
//
// SysEx F0 10 58 ... (the User's Guide's F0 01 31 is wrong; the OS also takes 01 for 10): 05 bank program request, 51 layer the
// edit buffer of a layer, 0A the split / double buffer, 09 bank program a stored split / double (of the kind being played only),
// 0E globals; 02 bank program <592 packed> a program (stored as it comes; the unit then plays it), 52 layer <592> a layer's edit
// buffer, 07 bank program <152> a split / double, 0C the same with its two programs, 08 the split / double buffer, 0F the
// globals (sent only), 15-19 several of them (Send MIDI and the published banks); F0 7E <id> 08 01 a MIDI Tuning Standard bulk dump. Bank Select CC 32, CC 119 the mode (0 normal, 2 split,
// 3 double). NRPN: 0 + the parameter (layer Lower), 512 + (Upper), 1024 + a split byte, 1152 + a shared control, 1280 + a global.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULTS, SPLIT, SPLIT_MAX, SPLIT_INIT, MAP, GLOBALS as GLOBAL_ROWS, GLOBAL_RANGES } from './oberheim-obx8-data.js';
import { TUNING_NAMES } from './seq-take5-data.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, tuningItem, tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { dsiCable, dsiControl, dsiParam } from './unit-setup-common.js';

export const MAKER = 0x10, ID = 0x58, MODULE = 0x59;
/** The bytes of a program (a dump carries 512: the rest is FF). */
export const PROGRAM_SIZE = 136;
const DUMP_BYTES = 512, PACKED = 592, SPLIT_BYTES = 128, SPLIT_PACKED = 152;
/** A split / double here: its 128 bytes, then the lower and the upper program it holds (Split+ / Double+; first byte FF = none). */
export const SPLIT_SIZE = SPLIT_BYTES + 2 * PROGRAM_SIZE;
const NAME_AT = 102, NAME_LENGTH = 20, SPLIT_NAME_AT = 3, FORMAT = 3, SQUARE_MODE = 10, VINTAGE = 26, DETUNE_RANGE = 4;
const UPPER = 512, SPLIT_NRPN = 1024, SHARED_NRPN = 1152, GLOBAL_NRPN = 1280, GLOBAL_COUNT = GLOBAL_RANGES.length, SHARED_COUNT = 41;
const NORMAL = 0, SPLIT_MODE = 2, DOUBLE = 3;
const BANK_NAMES = ['OB-X8', 'OB-8', 'OB-Xa', 'OB-SX', 'OB-X', 'User'];
const BANKS = Array.from({ length: 12 }, (_, b) => [b, b < 6 ? `Bank ${BANK_NAMES[b]}` : `Factory ${BANK_NAMES[b - 6]}`]);
const groupProg = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
export const progLabel = (b, i) => `${b < 6 ? '' : 'F '}${BANK_NAMES[b % 6]} ${groupProg(i)}`;
/** The banks of splits and doubles: [label, kind (2 split, 3 double), its bank in the messages, holds programs]. */
export const SPLIT_BANKS = [['Split', 2, 0, false], ['Split+', 2, 1, true], ['Double', 3, 0, false], ['Double+', 3, 1, true], ['Binaural', 3, 2, false],
  ['Factory Split', 2, 2, false], ['Factory Split+', 2, 3, true], ['Factory Double', 3, 3, false], ['Factory Double+', 3, 4, true], ['Factory Binaural', 3, 5, false]];
const splitLabel = (b, i) => `${SPLIT_BANKS[b][0].replace('Factory', 'F')} ${groupProg(i)}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ the OS's ranges and what it does to a program it loads
const RANGE = Array.from({ length: PROGRAM_SIZE }, () => ({ max: 127, def: 0 }));
for (const r of PROGRAM) RANGE[r[0]] = { max: r[3], def: r[4] };
for (const [p, max, def] of KEPT) RANGE[p] = { max, def };
NAME_DEFAULTS.forEach((def, i) => { RANGE[NAME_AT + i] = { max: 127, def }; });
/** A program from a dump or the memory (0x2006D064, 0x2006E1FC): one of an older format (byte 0 under 3) gets the settings it
 *  did not have, a value over its maximum becomes the default. */
export function loadProgram(d) {
  const o = Uint8Array.from({ length: PROGRAM_SIZE }, (_, p) => d[p] ?? 0), format = o[0];
  if (format === 0) o[SQUARE_MODE] = o[SQUARE_MODE] ? 0 : 1;
  if (format <= 1) for (const p of [126, 128, 129, 130, 131]) o[p] = RANGE[p].def;
  if (format <= 2) for (const p of [132, 133, 134, 135]) o[p] = RANGE[p].def;
  o[0] = FORMAT;
  for (let p = 0; p < PROGRAM_SIZE; p++) if (o[p] > RANGE[p].max) o[p] = RANGE[p].def;
  return o;
}
/** A split / double from a dump (0x2006FDBC): byte 0 is 0, a value over its maximum becomes the maximum. */
export const loadSplit = (d) => Uint8Array.from({ length: SPLIT_BYTES }, (_, s) => (s === 0 ? 0 : s < 2 ? d[s] & 3 : Math.min(d[s] ?? 0, SPLIT_MAX[s])));

// ------------------------------------------------------------------ parameters
const HELP = {
  'Oscillator 1/Frequency': 'In semitones.', 'Oscillator 2/Frequency': 'In semitones.', 'Oscillator 2/Detune': 'Fine tuning, about 49 cents down or up.',
  'Oscillator 1/Waveform': 'Triangle can join the others: on the OB-X8, hold a lit waveform button for two seconds.',
  'Oscillator 1/Pulse Width': '0 is a square wave, 127 nearly silent.', 'Oscillator 2/Pulse Width': '0 is a square wave, 127 nearly silent.',
  'Oscillator 1/Level': '127 is the level of the old instruments, 49 their Half.', 'Oscillator 2/Level': '127 is the level of the old instruments, 49 their Half.', 'Noise/Level': '127 is the level of the old instruments, 49 their Half.',
  'Oscillator Mod/X-Mod': "Osc 2's saw modulates the frequency of Osc 1, as on the OB-X.", 'Oscillator Mod/Osc 2 Tri. X-Mod': "Osc 2's triangle modulates the frequency of Osc 1 by this much.",
  'Oscillator Mod/Filter Env to Osc 2': 'The F-Env light: the filter envelope bends Osc 2 by the filter\'s Modulation amount.', 'Oscillator Mod/Sync': 'Osc 2 restarts with every cycle of Osc 1.',
  'Oscillator Mod/Square Mode': 'The level of the pulse waves: the OB-X and OB-Xa\'s, or the softer OB-8\'s.',
  'Filter/Modulation': 'How far the filter envelope opens the filter.', 'Filter/Keyboard': 'The filter follows the keyboard, by Keyboard Track.', 'Filter/Type': 'Modified 4-Pole keeps its level at high resonance.',
  'Envelope Options/Envelope Type': 'The curves of both envelopes.', 'Envelope Options/Pedal Release Time': 'The release while the sustain pedal is down, with Sustain Pedal Mode at Normal.',
  'LFO/LFO Type': 'The ranges, curves and sine (OB-X/Xa) or triangle (OB-8) of the old LFOs.', 'LFO/Shape': 'Sine is a triangle with LFO Type OB-8.', 'LFO/Trigger Point': 'Where the wave starts with Keyboard Trigger: 0 its beginning, 127 half way.',
  'LFO/Shift Voices 5-8': 'The phase of the second four voices\' LFO. Not used with Keyboard Track or Env to LFO Speed.', 'LFO/S/H Input': 'What sample and hold samples.',
  'Mod 1/Env Type': 'Inverted fades out, not in.', 'Mod 2/Env Type': 'Inverted fades out, not in.', 'Mod 1/Quantize': 'In semitone steps.', 'Mod 2/Quantize': 'In semitone steps.', 'Mod 1/Osc 1 Invert': 'Osc 1 goes down while Osc 2 goes up.',
  'Mod 2/Env to LFO Speed': 'The Mod 2 envelope changes the LFO\'s speed, by Depth 2.', 'Mod 2/Volume Destination': 'What the Volume switch modulates.',
  'Vibrato LFO/On Lower': 'Only in a split or double.', 'Vibrato LFO/On Upper': 'Only in a split or double.', 'Arpeggiator/On Lower': 'Only in a split or double.', 'Arpeggiator/On Upper': 'Only in a split or double.',
  'Bend & Transpose/Bend Amount On': 'The AMOUNT button. Off: the lever bends one whole step. On: by Bend Amount.', 'Bend & Transpose/Bend Amount': 'In semitones.',
  'Portamento/Mode': 'The Bend modes start every note from the same interval.', 'Portamento/Match': 'All voices glide at the same speed.', 'Portamento/Legato': 'In unison, glide only between tied notes.',
  'Program/Vintage': 'How much the voices differ, as in an old instrument. Sets Voice Detune Range to half of it.', 'Program/Voice Detune Range': 'How far the voices are out of tune with each other.',
  'Velocity & Touch/MIDI CC 74 to Osc 2': 'The Y axis of an MPE controller, to the pitch of Osc 2.', 'Velocity & Touch/MIDI CC 74 to Filter': 'The Y axis of an MPE controller, to the filter.', 'Velocity & Touch/Aftertouch to Vibrato': 'Pressure adds vibrato.',
  'Unison/Voices': 'Over 8 needs more units chained by MIDI.', 'Hold & Chord/Chord Key Limit': 'A held chord plays from the keys up to this one.', 'Hold & Chord/Chord Hold Mode': 'Infinite: the chord sounds on after the key.',
  'Arpeggiator/Plays': 'The HOLD and KBD buttons: the held voices, the keys, or both.', 'Arpeggiator/Rate': 'With an external Arp Clock, the clock division.',
  'Arp Transpose/Transposed Repeats': 'How often the pattern repeats transposed, by Repeat 1 to 5.', 'Lever Box/Panel Mode': 'What the shared lever box buttons control.',
};
const signed = (zero) => (v) => (v > zero ? `+${v - zero}` : String(v - zero));
const number = (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Number(m[1]) : null; };
const offsetParse = (zero, max) => (t) => { const n = number(t); return n == null ? null : Math.max(0, Math.min(max, n + zero)); };
const sectionOf = (g) => (/^(Osc|Noise)/.test(g) ? 'osc' : /^(Filter|Volume|Envelope)/.test(g) ? 'filter' : /^(LFO|Mod|Vibrato)/.test(g) ? 'mod' : /^(Arp|Hold|Unison|Lever)/.test(g) ? 'arp' : 'perf');
/** The control of one program parameter, in the data at `offset`. */
function control([byte, label, group, max, , kind, list], key, offset, nr) {
  const p = { key, label, group, offset, size: 1, number: nr, nrpn: nr, get: (d) => d[offset], set: (d, v) => { d[offset] = v; } };
  const help = HELP[`${group}/${label}`] ?? (label === 'Waveform' ? HELP['Oscillator 1/Waveform'] : null);
  if (help) p.help = help;
  if (kind === 'L') {
    p.options = LISTS[list].map((t, v) => [v, t]);
    if (max === 1 && LISTS[list][0] === 'Off') p.control = 'switch';
  } else {
    Object.assign(p, { min: 0, max, control: 'knob' });
    if (kind === 'd') Object.assign(p, { format: signed(32), parse: offsetParse(32, max) });
    if (kind === 'i') Object.assign(p, { format: (v) => `+${v}`, help: 'In semitones above the played notes.' });
  }
  return p;
}
export const MAIN_PARAMS = PROGRAM.map((r) => ({ ...control(r, `p${r[0]}`, r[0], r[0]), section: sectionOf(r[2]) }));
// the OS sets the detune range with every change of Vintage (0x2006E498)
Object.assign(MAIN_PARAMS.find((p) => p.offset === VINTAGE), { relayout: true, set: (d, v) => { d[VINTAGE] = v; d[DETUNE_RANGE] = v >> 1; } });
const KEPT_NOTES = { 0: ['Format', 'The format number of the program: the OB-X8 sets it to 3 when it loads one.'] };
export const KEPT_PARAMS = KEPT.map(([byte, max]) => ({ key: `k${byte}`, label: KEPT_NOTES[byte]?.[0] ?? `Value ${byte}`, group: 'Kept as read', offset: byte, size: 1, number: byte, nrpn: byte, section: 'perf', min: 0, max,
  control: 'knob', readOnly: true, help: KEPT_NOTES[byte]?.[1] ?? 'Stored and passed on by the OB-X8, but in none of its menus and on no button.', get: (d) => d[byte], set: (d, v) => { d[byte] = v; } }));
export const PARAMS = [...MAIN_PARAMS, ...KEPT_PARAMS];
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'LFOs' }, { key: 'arp', label: 'Arpeggiator, Hold & Unison' }, { key: 'perf', label: 'Performance' }];
const LAYOUT = [...new Set(PROGRAM.map((r) => r[2])), 'Kept as read'].map((group) => ({ group }));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Volume Envelope': envelope('Volume Envelope'),
  'Mod 1': { note: 'The LFO to pitch and filter, with its own fade-in.' }, 'Mod 2': { note: 'The LFO to pulse width and volume, with its own fade-in.' },
  'Vibrato LFO': { note: 'The LFO of the lever box.' }, 'Kept as read': { note: 'Values the OB-X8 stores but shows nowhere: kept as they are.' },
};
export const GENERATOR = {
  parts: [['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2', 'Oscillator Mod', 'Noise']], ['filter', 'Filter', ['Filter']], ['env', 'Envelopes', ['Filter Envelope', 'Volume Envelope', 'Envelope Options']],
    ['lfo', 'LFOs', ['LFO', 'Mod 1', 'Mod 2', 'Vibrato LFO']], ['bend', 'Bend & Portamento', ['Bend & Transpose', 'Portamento']], ['touch', 'Velocity & Touch', ['Velocity & Touch']], ['prog', 'Program', ['Program']],
    ['unison', 'Unison & Chord', ['Unison', 'Hold & Chord']], ['arp', 'Arpeggiator', ['Arpeggiator', 'Arp Transpose']], ['box', 'Lever Box', ['Lever Box']]].map(([key, label, groups]) => ({ key, label, groups })),
};

// ------------------------------------------------------------------ split / double
const rowOf = (p) => PROGRAM.find((r) => r[0] === p);
const kindOf = (d) => (d[1] === SPLIT_MODE || d[1] === DOUBLE ? d[1] : NORMAL);
const holds = (d) => d[SPLIT_BYTES] !== 0xff;
const OWN = { 0: 'Own: Hold & Chord', 1: 'Own: Lever Box', 2: 'Own: Arpeggiator' };
const SPLIT_HELP = { 98: 'Lower to the left, Upper to the right.', 99: 'Upper plays from this key up (split only). Middle C is 60.', 52: 'For the whole split or double.', 53: 'For the whole split or double.',
  23: 'Whose arpeggiator settings play. The last choice uses the Own card.', 37: 'Whose vibrato, bend and transpose settings play. The last choice uses the Own card.', 48: 'Whose hold and chord settings play. The last choice uses the Own card.' };
const splitParams = () => {
  const out = [{ key: 'kind', label: 'Mode', group: 'Split & Double', offset: 1, size: 1, number: 1, options: [[NORMAL, 'Normal (one program)'], [SPLIT_MODE, 'Split'], [DOUBLE, 'Double']], relayout: true,
    help: 'Switches the OB-X8 (CC 119).', get: kindOf, set: (d, v) => { d[1] = v; } }];
  for (const [byte, label, group, max, kind, list] of SPLIT) {
    const p = { key: `s${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: SPLIT_NRPN + byte, help: SPLIT_HELP[byte], get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
    if (kind === 'L') p.options = LISTS[list].map((t, v) => [v, t === 'Split Program' ? 'Own settings' : t]);
    else {
      const zero = -Number(list);
      Object.assign(p, { min: 0, max, control: 'knob' }, zero ? { format: signed(zero), parse: offsetParse(zero, max) } : {});
    }
    // the lower part's last key goes with the split point, as from the panel (0x200660F0)
    if (byte === 99) p.set = (d, v) => { d[99] = Math.max(1, v); d[68] = Math.max(0, d[99] - 1); };
    if (byte === 99) p.min = 1;
    out.push(p);
  }
  for (const [base, label] of [[64, 'Lower'], [96, 'Upper']]) {
    out.push({ key: `s${base}`, label: `${label} Bank`, group: 'Programs', offset: base, size: 1, number: base, nrpn: SPLIT_NRPN + base, options: BANKS, get: (d) => Math.min(11, d[base]), set: (d, v) => { d[base] = v; },
      help: 'The program this part plays. Binaural plays the lower program twice.' });
    out.push({ key: `s${base + 1}`, label: `${label} Program`, group: 'Programs', offset: base + 1, size: 1, number: base + 1, nrpn: SPLIT_NRPN + base + 1, get: (d) => Math.min(127, d[base + 1]), set: (d, v) => { d[base + 1] = v; },
      ...programList({ object: 'program', count: 128, label: groupProg, bankOf: (d) => Math.min(11, d[base]) }) });
  }
  for (const [p, byte, , cls] of MAP) if (cls !== 3) out.push({ ...control(rowOf(p), `o${byte}`, byte, SPLIT_NRPN + byte), group: OWN[cls], label: ownLabel(p) });
  return out;
};
/** A label that still says what it is when several cards share one. */
function ownLabel(p) {
  const [, label, group] = rowOf(p);
  if (group === 'Vibrato LFO') return `Vibrato ${label}`;
  if (group === 'Arpeggiator' && label !== 'Arpeggiate') return `Arp ${label}`;
  if (group === 'Arp Transpose' && label !== 'Transposed Repeats') return `Transpose ${label}`;
  return label;
}
export const SPLIT_PARAMS = splitParams();
const readSplitName = (d) => String.fromCharCode(...Array.from(d.subarray(SPLIT_NAME_AT, SPLIT_NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();

// ------------------------------------------------------------------ the controls the unit shares between programs
export const SHARED_PARAMS = MAP.map(([p, , b, cls]) => ({ ...control(rowOf(p), `b${b}`, b, SHARED_NRPN + b), label: cls === 3 ? rowOf(p)[1] : ownLabel(p), group: ['Hold & Chord', 'Lever Box', 'Arpeggiator', 'Pan'][cls] }));
const initShared = () => { const d = new Uint8Array(SHARED_COUNT); for (const [p, , b] of MAP) d[b] = RANGE[p].def; return d; };

// ------------------------------------------------------------------ globals: the dump's 36
const scaleText = (n) => `${n}. ${n === 1 ? 'Equal Temperament' : TUNING_NAMES[n - 2]}`;
const GLOBAL_LABEL = { 18: 'Volume Pedal Polarity', 20: 'Pitch Lever Direction', 10: 'MIDI Arp Notes', 2: 'MIDI Channel', 21: 'MIDI Param Send', 22: 'MIDI Param Receive', 23: 'MIDI Control Enable', 24: 'MIDI Preset Change', 25: 'MIDI Sysex Cable', 26: 'MIDI Output' };
const GLOBAL_HELP = { 2: 'With a channel 1 to 16, the upper part of a split plays on the next channel. MPE: one channel per voice.', 21: 'NRPN shows a knob turned on the OB-X8 here.', 22: 'NRPN lets the editor change sounds live.',
  13: 'The tuning of the whole instrument.', 25: 'The one port that takes and sends SysEx. Another port than this one cuts the editor off.', 23: 'Off stops everything the editor sends as MIDI controllers. It can only be set to On on the OB-X8 again.',
  8: 'Global: the arpeggiator does not change with the program (the Shared Controls page).', 11: 'Global: the pan does not change with the program (the Shared Controls page).', 14: 'Global: hold and chord do not change with the program (the Shared Controls page).',
  15: 'Global: vibrato, bend and transpose do not change with the program (the Shared Controls page).', 26: 'The Chain settings play two to four OB-X8s as one.' };
export const GLOBALS = GLOBAL_ROWS.map(([g, label, group, , , texts]) => ({ key: `g${g}`, label: GLOBAL_LABEL[g] ?? label, group, offset: g, size: 1, number: g, nrpn: GLOBAL_NRPN + g, options: texts.map((t, v) => [v, g === 13 ? scaleText(v + 1) : t]),
  ...(GLOBAL_HELP[g] ? { help: GLOBAL_HELP[g] } : {}), get: (d) => d[g], set: (d, v) => { d[g] = v; } }));
const initGlobals = () => Uint8Array.from(GLOBAL_RANGES, (r) => r[1]);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, MAKER, ID];
export const requestProgram = (bank, prog) => [...HEAD, 0x05, bank & 31, prog & 127, 0xf7];
export const requestLayer = (layer) => [...HEAD, 0x51, layer ? 1 : 0, 0xf7];
export const requestSplit = () => [...HEAD, 0x0a, 0xf7];
export const requestStoredSplit = (bank, prog) => [...HEAD, 0x09, bank & 7, prog & 127, 0xf7];
export const requestGlobals = () => [...HEAD, 0x0e, 0xf7];
/** CC 119: 0 normal, 2 split, 3 double (1 is the upper program alone). */
export const setMode = (ctx, mode) => [0xb0 | (ch(ctx) & 15), 119, mode];
/** Plays a program of the six user banks. */
// The OS ignores a program change to the number it plays already (an edited program would stay), so another one goes first.
const select = (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i ^ 1], [0xc0 | (ch(ctx) & 15), i]];
export const recallProgram = (b, i, ctx) => [setMode(ctx, NORMAL), ...select(b, i, ctx)];
/** Selects a split or double of the user banks. Never 0B for this: that command stores what plays into the slot (0x2005FE80). */
export const recallSplit = (b, i, ctx) => [setMode(ctx, SPLIT_BANKS[b][1]), ...select(SPLIT_BANKS[b][2], i, ctx)];
const padded = (d, size, bytes, fill) => { const b = new Uint8Array(Math.ceil(bytes / 7) * 7); b.fill(fill, 0, bytes); b.set(Uint8Array.from(d).subarray(0, size)); return packMS(b); };
const packProgram = (d) => padded(d, PROGRAM_SIZE, DUMP_BYTES, 0xff);
const packSplit = (d) => padded(d, SPLIT_BYTES, SPLIT_BYTES, 0);
export const programFrame = (d, bank, prog) => [...HEAD, 0x02, bank & 31, prog & 127, ...packProgram(d), 0xf7];
export const editFrame = (d, layer = null) => [...HEAD, ...(layer == null ? [0x03] : [0x52, layer ? 1 : 0]), ...packProgram(d), 0xf7];
const lowerOf = (d) => d.subarray(SPLIT_BYTES, SPLIT_BYTES + PROGRAM_SIZE), upperOf = (d) => d.subarray(SPLIT_BYTES + PROGRAM_SIZE, SPLIT_SIZE);
/** The banks of the unit's memory where a Split+ / Double+ keeps its lower program (its upper one is in the next). */
const heldBank = (kind, bank) => (kind === SPLIT_MODE ? (bank === 1 ? 12 : 16) : bank === 1 ? 14 : 18);
const isPlus = (kind, bank) => SPLIT_BANKS.some(([, k, b, plus]) => k === kind && b === bank && plus);
/** A split / double into its slot: 0C with both programs for Split+ / Double+, else 07. */
export function splitFrame(d, kind, bank, prog) {
  const own = Uint8Array.from(d);
  own[1] = kind;
  if (!isPlus(kind, bank)) return [...HEAD, 0x07, bank, prog & 127, ...packSplit(own), 0xf7];
  const b = heldBank(kind, bank);
  return [...HEAD, 0x0c, bank, prog & 127, ...packSplit(own), 0x02, b, prog & 127, ...packProgram(lowerOf(own)), 0x02, b + 1, prog & 127, ...packProgram(upperOf(own)), 0xf7];
}
export const splitEditFrame = (d) => [...HEAD, 0x08, ...packSplit(d), 0xf7];
/** The buffer with both programs, as the unit sends it (18; six bytes longer when it is to take it: it counts those of a stored one). */
export const splitFullFrame = (d) => [...HEAD, 0x18, ...packSplit(d), ...packProgram(lowerOf(d)), ...packProgram(upperOf(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && (raw[1] === MAKER || raw[1] === 0x01) && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 7 + PACKED;
export const isEdit = (raw) => ours(raw) && ((raw[3] === 0x03 && raw.length === 5 + PACKED) || (raw[3] === 0x52 && raw.length === 6 + PACKED));
export const isSplitEdit = (raw) => ours(raw) && ((raw[3] === 0x08 && raw.length === 5 + SPLIT_PACKED) || (raw[3] === 0x18 && raw.length >= 5 + SPLIT_PACKED + 2 * PACKED));
export const isStoredSplit = (raw) => ours(raw) && ((raw[3] === 0x07 && raw.length === 7 + SPLIT_PACKED) || (raw[3] === 0x0c && raw.length === 7 + SPLIT_PACKED + 2 * (PACKED + 3)));
// Send MIDI on the unit and the published banks: 15 eight programs, 16 / 19 eight / 32 splits, 17 eight Split+ / Double+
const BULK = { 0x15: [8, 3 + PACKED], 0x16: [8, 2 + SPLIT_PACKED], 0x17: [8, 2 + SPLIT_PACKED + 2 * (3 + PACKED)], 0x19: [32, 2 + SPLIT_PACKED] };
export const isBulk = (raw) => ours(raw) && !!BULK[raw[3]] && raw.length === 5 + BULK[raw[3]][0] * BULK[raw[3]][1];
/** A message as the single stored programs, splits and doubles it holds. */
export function expandBulk(raw) {
  if (!isBulk(raw)) return [raw];
  const [count, size] = BULK[raw[3]];
  return Array.from({ length: count }, (_, k) => {
    const part = Array.from(raw.slice(4 + k * size, 4 + (k + 1) * size));
    return [...HEAD, ...(raw[3] === 0x15 ? [] : [raw[3] === 0x17 ? 0x0c : 0x07]), ...part, 0xf7];
  });
}
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length === 53;
/** A program or edit buffer message as the OB-X8 takes it. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: loadProgram(unpackMS(raw.slice(raw[3] === 0x03 ? 4 : 5, -1), PROGRAM_SIZE)) };
  throw new Error('Not an OB-X8 program message.');
}
export function decodeSplit(raw) {
  const stored = isStoredSplit(raw), at = stored ? 6 : 4;
  if (!stored && !isSplitEdit(raw)) throw new Error('Not an OB-X8 split or double message.');
  const data = new Uint8Array(SPLIT_SIZE).fill(0xff);
  data.set(loadSplit(unpackMS(raw.slice(at, at + SPLIT_PACKED), SPLIT_BYTES)));
  if (raw[3] === 0x0c || raw[3] === 0x18) {
    const skip = stored ? 3 : 0;
    for (const k of [0, 1]) { const a = at + SPLIT_PACKED + k * (PACKED + skip) + skip; data.set(loadProgram(unpackMS(raw.slice(a, a + PACKED), PROGRAM_SIZE)), SPLIT_BYTES + k * PROGRAM_SIZE); }
  }
  return { ...(stored ? { bank: raw[4], prog: raw[5] } : {}), data };
}
export const globalsFrame = (g) => [...HEAD, 0x0f, ...packMS(Uint8Array.from([...Array.from(g).slice(0, GLOBAL_COUNT), 0, 0, 0, 0, 0, 0])), 0xf7];
const text = (t, c = String(t).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH)) => Array.from({ length: NAME_LENGTH }, (_, i) => (c.charCodeAt(i) >= 32 && c.charCodeAt(i) < 127 ? c.charCodeAt(i) : 32));
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export const setName = (d, t) => { d.set(text(t), NAME_AT); return d; };
/** The OS's Basic Program. */
export const initProgram = () => Uint8Array.from(RANGE, (r) => r.def);
export const initSplit = (_ctx, _n, kind = SPLIT_MODE) => { const d = new Uint8Array(SPLIT_SIZE).fill(0xff); d.set(SPLIT_INIT[kind]); return d; };
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === MAKER && (raw[6] === ID || raw[6] === MODULE);

// ------------------------------------------------------------------ what the editor knows of the unit
/** layer: the program edited (0 lower, 1 upper); channel: the unit's MIDI Channel (0 All, 17 MPE), kind: what it plays. */
const unit = { layer: 0, channel: 0, kind: NORMAL };
export function decodeGlobals(raw) { const d = unpackMS(raw.slice(4, -1), GLOBAL_COUNT); unit.channel = d[2]; return d; }
/** One value of the edited program. The upper part of a split on one channel (1-16) has the next channel and the lower part's
 *  numbers; else it has numbers of its own. */
export function layerNrpn(ctx, p, v) {
  if (!unit.layer) return nrpn(ch(ctx), p, v);
  return unit.kind === SPLIT_MODE && unit.channel >= 1 && unit.channel <= 16 ? nrpn((unit.channel % 16), p, v) : nrpn(ch(ctx), UPPER + p, v);
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** The OB-X8's own knobs (MIDI Param Send = NRPN): 99, 98, 6, 38 -> the data with the change, else null. */
const heard = { n: null, msb: 0 };
function receiveNrpn(raw, d, limit, at, set) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const [, c, v] = raw;
  if (c === 99) { heard.n = v << 7; heard.msb = 0; } else if (c === 98 && heard.n != null) heard.n = (heard.n & ~0x7f) | v;
  else if (c === 6) heard.msb = v << 7;
  else if (c === 38 && heard.n != null && heard.n >= at && heard.n < at + limit) { const out = Uint8Array.from(d); set(out, heard.n - at, heard.msb | v); return out; }
  return null;
}

// ------------------------------------------------------------------ translator (family "oberheim-obx8")
const FAMILY = 'oberheim-obx8';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const WAVE_SETS = [['triangle'], ['saw'], ['pulse'], ['saw', 'pulse'], ['saw', 'triangle'], ['pulse', 'triangle'], ['saw', 'pulse', 'triangle']];
const LFO_WAVES = ['sine', 'square', 'saw', 'sample-hold', 'saw-down'];
/** A split or double as a performance. The lower program plays the keys up to byte 68, the upper one those above (0x2006C85C);
 *  Split+ and Double+ carry their two programs in extra. */
export function splitToCommon(d) {
  const kind = kindOf(d), split = kind === SPLIT_MODE;
  const part = (k) => ({ on: true, name: holds(d) ? nameOf(k ? upperOf(d) : lowerOf(d)) : '', program: { number: d[k ? 97 : 65], bank: d[k ? 96 : 64] }, transpose: d[k ? 101 : 69] - 36,
    low: split && k ? Math.min(127, d[68] + 1) : 0, high: split && !k ? d[68] : 127 });
  return { model: COMMON_MODEL, kind: 'performance', name: readSplitName(d), keyMode: split ? 'split' : kind === DOUBLE ? 'layer' : 'single', ...(split ? { splitPoint: d[68] + 1 } : {}),
    parts: kind === NORMAL ? [part(0)] : [part(0), part(1)], extra: { family: FAMILY, model: FAMILY, split: toBase64(d), match: hashBytes(d) } };
}
export function splitFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.split) { const d = fromBase64(c.extra.split); if (d.length === SPLIT_SIZE) { r.mapped.push('the whole split or double (same family)'); return { data: Uint8Array.from(d), report: r }; } }
  const parts = (c?.parts || []).filter((p) => p && p.on !== false && !p.rhythm), two = parts.slice(0, 2).sort((a, b) => (a.low ?? 0) - (b.low ?? 0));
  const split = two.length > 1 && (two[0].high ?? 127) < (two[1].low ?? 0), d = initSplit(null, 1, split ? SPLIT_MODE : DOUBLE);
  if (base?.length === SPLIT_SIZE) for (const b of [64, 65, 96, 97]) d[b] = base[b];
  if (c?.name) { d.set(text(c.name), SPLIT_NAME_AT); r.mapped.push('name'); }
  if (split) { const at = Math.max(1, Math.min(127, two[1].low)); d[99] = at; d[68] = at - 1; r.mapped.push('split point'); if (two[0].high < two[1].low - 1) r.approximated.push('the keys between the two parts play the lower one'); }
  else if (two.length > 1) { r.mapped.push('two programs on all keys'); if (two.some((p) => (p.low ?? 0) > 0 || (p.high ?? 127) < 127)) r.approximated.push('overlapping key ranges -> both on all keys'); }
  two.forEach((p, k) => {
    const t = Number(p.transpose) || 0;
    if (Math.abs(t) > 36) r.approximated.push('transpose limited to 36 semitones');
    d[k ? 101 : 69] = 36 + Math.max(-36, Math.min(36, Math.round(t)));
    if (t) r.mapped.push(`${k ? 'upper' : 'lower'} transpose`);
  });
  if (parts.length === 1) r.approximated.push('one part: the upper program stays as it was');
  if (parts.length > 2) r.dropped.push(`${parts.length - 2} more parts (the OB-X8 plays two)`);
  if (parts.length) r.approximated.push('programs left to choose (another model\'s numbers do not apply here)');
  return { data: d, report: r };
}
export function toCommon(d) {
  const env = (i) => ({ attack: u(d[60 + i], 255), decay: u(d[62 + i], 255), sustain: u(d[64 + i], 127), release: u(d[66 + i], 255) });
  const octave = d[122] === 1 ? -12 : d[122] === 2 ? 12 : 0, osc = [];
  for (const i of [0, 1]) {
    const waves = WAVE_SETS[d[5 + i]], wave = waves[0], isPulse = wave === 'pulse', pw = d[7 + i];
    osc.push({ wave: isPulse && pw < 2 ? 'square' : wave, on: !!d[19 + i], level: d[19 + i] ? u(d[97 + i], 127) : 0, coarse: d[1 + i] + octave, fine: i ? Math.round((d[3] - 32) * 1.54) : 0,
      ...(isPulse ? { pulseWidth: u(127 - pw, 254) } : {}), ...(i === 1 && d[13] ? { sync: true } : {}) });
  }
  if (d[21]) osc.push({ wave: 'noise', level: u(d[99], 127) });
  const wave = d[30] === 0 && d[27] ? 'triangle' : LFO_WAVES[d[30]], pitch = d[33] || d[34];
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[74] ? 'unison' : 'poly', portamento: { on: d[14] > 0, time: u(d[14], 127) }, bendUp: d[128] ? d[72] || 1 : 2, bendDown: d[128] ? d[72] || 1 : 2 }, osc,
    filter: { type: ['lpf', 'hpf', 'bpf', 'notch', 'lpf', 'lpf', 'lpf'][d[24]], slope: d[24] >= 5 ? 24 : 12, cutoff: u(d[22], 175), resonance: u(d[23], 127), keyTrack: d[25] ? u(d[123], 127) : 0, envDepth: u(d[59], 127), env: env(0) },
    amp: { level: u(d[73], 127), env: env(1) },
    lfo: [{ wave, rate: u(d[29], 127), depth: pitch || d[35] ? u(d[31], 127) : 0 }, { wave: ['triangle', 'square', 'saw', 'sample-hold', 'saw-down', 'random'][d[55]], rate: u(d[54], 127), depth: d[56] || d[57] ? u(d[58], 127) : 0 }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(0, Math.min(RANGE[p].max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const all = (c.osc || []).filter((o) => o && o.wave !== 'noise'), list = all.slice(0, 2);
  if (all.length > 2) r.approximated.push(`${all.length} oscillators -> the first two`);
  const semisOf = (s) => (Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0);
  // Frequency only goes up: a lower oscillator takes both down with Transpose
  const down = Math.min(...list.filter((s) => s.on !== false).map(semisOf), 0) < 0 ? 12 : 0;
  set(122, down ? 1 : 0);
  for (const i of [0, 1]) {
    const s = list[i];
    set(19 + i, s && s.on !== false ? 1 : 0);
    if (!s || s.on === false) continue;
    const w = s.wave;
    set(5 + i, w === 'triangle' || w === 'sine' ? 0 : w === 'square' || w === 'pulse' ? 2 : 1);
    if (w === 'sine') r.approximated.push(`Osc ${i + 1}: sine -> triangle`);
    else if (!['triangle', 'saw', 'supersaw', 'square', 'pulse'].includes(w)) r.approximated.push(`Osc ${i + 1}: ${w} -> sawtooth`);
    set(7 + i, w === 'pulse' ? 127 - (s.pulseWidth ?? 0.5) * 254 : 0);
    set(97 + i, (s.level ?? 1) * 127, `Osc ${i + 1}`);
    let want = semisOf(s) + down;
    while (want < 0) want += 12;
    while (want > 63) want -= 12;
    set(1 + i, want);
  }
  const cents = (s) => (Number.isFinite(s?.fine) ? s.fine : Number.isFinite(s?.cents) ? s.cents : 0);
  if (list[1]) set(3, 32 + Math.max(-32, Math.min(31, (cents(list[1]) - cents(list[0])) / 1.54)), 'detune');
  set(13, list[1]?.sync || list[0]?.sync ? 1 : 0);
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(21, noise ? 1 : 0, noise ? 'noise' : null); if (noise) set(99, (noise.level ?? 0.5) * 127);
  const f = c.filter || {};
  set(22, (f.cutoff ?? 1) * 175, 'cutoff'); set(23, (f.resonance ?? 0) * 127, 'resonance');
  const type = { lpf: (f.slope ?? 24) >= 24 ? 5 : 4, hpf: 1, bpf: 2, notch: 3 }[f.type ?? 'lpf'];
  set(24, type ?? 5, 'filter type'); if (type == null) r.approximated.push(`filter ${f.type} -> low-pass`);
  if (f.keyTrack != null) { set(25, f.keyTrack > 0 ? 1 : 0); set(123, f.keyTrack * 127, 'key tracking'); }
  if (f.envDepth != null) { set(59, Math.max(0, f.envDepth) * 127, 'filter envelope depth'); if (f.envDepth < 0) r.approximated.push('negative filter envelope -> none'); }
  for (const [i, e, w] of [[0, f.env, 'filter'], [1, c.amp?.env, 'amp']]) {
    if (e) [['attack', 60, 255], ['decay', 62, 255], ['sustain', 64, 127], ['release', 66, 255]].forEach(([s, p, m]) => { if (e[s] != null) set(p + i, e[s] * m, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(73, c.amp.level * 127, 'level');
  if (['mono', 'unison', 'legato'].includes(c.voice?.mode)) set(74, 1, 'mono (unison)');
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide) set(14, glide.on ? (glide.time ?? 0.5) * 127 : 0, glide.on ? 'glide' : null);
  const bend = c.voice?.bendUp;
  if (Number.isFinite(bend)) { set(128, bend === 2 ? 0 : 1, 'bend range'); if (bend !== 2) set(72, Math.max(1, Math.min(12, bend))); if (bend > 12) r.approximated.push(`bend range ${bend} -> 12`); }
  const lfo = (Array.isArray(c.lfo) ? c.lfo : [c.lfo]).find((x) => x && x.depth) ?? null;
  if (lfo) {
    if (lfo.rate != null) set(29, lfo.rate * 127, 'LFO rate');
    set(31, lfo.depth * 127, 'LFO depth'); set(33, 1); set(34, 1);
    const shape = { triangle: 0, sine: 0, square: 1, saw: 2, 'saw-up': 2, 'sample-hold': 3, random: 3, 'saw-down': 4 }[lfo.wave];
    if (shape != null) set(30, shape, 'LFO shape');
  }
  return { data: d, report: tidy(r) };
}

// tunings: 400 bytes counted, 401 read, as on the Take 5: each goes out twice (oberheim-ob6-tuning.js)
const TWICE = { twice: true }, SLOTS = 63;
const TFAMILY = 'oberheim-obx8-tuning';
const tuningToCommon = (dd) => { const c = ob6TuningToCommon(dd); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => {
  const mine = c?.extra?.family === TFAMILY;
  const res = ob6TuningFromCommon(mine ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  if (mine && c.extra.tuning) { const src = fromBase64(c.extra.tuning); if (src[0] >= 1 && src[0] <= SLOTS) res.data[0] = src[0]; }
  return res;
};
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot'
  ? { ...p, options: Array.from({ length: SLOTS }, (_, i) => [i + 1, `Scale ${scaleText(i + 2)}`]), help: 'The alternative tuning this one replaces on the OB-X8. Sending it also selects it as the Alt. Tuning Scale.' }
  : p));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: [initProgram(), initProgram()], split: initSplit(), mode: NORMAL, slots: new Map(), splits: new Map(), globals: initGlobals(), shared: initShared(), tunings: new Map(), n: null, msb: 0, bank: 0, splitBank: 0, now: null };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || initProgram();
  const change = (n, v) => {
    if (n >= GLOBAL_NRPN) { const g = n - GLOBAL_NRPN; if (g < GLOBAL_COUNT && v <= GLOBAL_RANGES[g][0]) st.globals[g] = v; return; }
    if (n >= SHARED_NRPN) { if (n - SHARED_NRPN < SHARED_COUNT) st.shared[n - SHARED_NRPN] = v; return; }
    if (st.globals[22] !== 2) return;
    if (n >= SPLIT_NRPN) { const s = n - SPLIT_NRPN; if (st.mode >= 2 && s < SPLIT_BYTES && s !== 0 && s !== 51) { st.split[s] = Math.min(v, SPLIT_MAX[s]); load(s); } return; }
    if ((n & 511) < PROGRAM_SIZE && v <= RANGE[n & 511].max) st.edit[n >> 9][n & 511] = v;
  };
  const load = (s) => { for (const [k, base] of [[0, 64], [1, 96]]) if (s === base || s === base + 1) st.edit[k] = Uint8Array.from(slot(st.split[base], st.split[base + 1])); };
  const playSplit = (data) => { st.split = Uint8Array.from(data); if (holds(data)) st.edit = [lowerOf(data).slice(), upperOf(data).slice()]; else { load(64); load(96); } };
  const enter = (mode) => { if (mode === st.mode) return; st.mode = mode; st.now = null; if (mode < 2) { st.edit[0] = Uint8Array.from(slot(st.bank, 0)); return; } st.split = initSplit(null, 1, mode); load(64); load(96); };
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, MAKER, ID, 0x01, 0, 0, 2, 0, 0, 0xf7]];
      if ((b[0] & 0xf0) === 0xb0) {
        if (b[1] === 99) st.n = b[2] << 7; else if (b[1] === 98) st.n = (st.n & ~0x7f) | b[2]; else if (b[1] === 6) st.msb = b[2] << 7; else if (b[1] === 38 && st.n != null) change(st.n, st.msb | b[2]);
        else if (b[1] === 32) { if (st.mode < 2) { if (b[2] < 6) st.bank = b[2]; } else if (b[2] <= st.mode - 1) st.splitBank = b[2]; } else if (b[1] === 119 && b[2] < 4) enter(b[2]);
        return null;
      }
      if ((b[0] & 0xf0) === 0xc0) { // not the number that plays already
        if (st.mode < 2) { if (st.now !== `${st.bank}:${b[1]}`) { st.now = `${st.bank}:${b[1]}`; st.edit[0] = loadProgram(slot(st.bank, b[1])); } return null; }
        const at = `${st.mode}:${st.splitBank}:${b[1]}`;
        if (st.now !== at) { st.now = at; playSplit(st.splits.get(at) || initSplit(null, 1, st.mode)); }
        return null;
      }
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1 && t <= SLOTS) { st.tunings.set(t, data); st.globals[13] = t; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return st.mode < 2 ? [editFrame(st.edit[0])] : null;
      if (b[3] === 0x51) return [editFrame(st.edit[b[4] & 1])];
      if (b[3] === 0x0a) return [splitEditFrame(Uint8Array.from(st.split, (v, i) => (i === 1 ? st.mode : v)))];
      if (b[3] === 0x09 && st.mode >= 2) {
        const at = `${st.mode}:${b[4]}:${b[5]}`;
        let d = st.splits.get(at);
        if (!d) { d = initSplit(null, 1, st.mode); if (isPlus(st.mode, b[4])) { d.set(initProgram(), SPLIT_BYTES); d.set(initProgram(), SPLIT_BYTES + PROGRAM_SIZE); } }
        return [splitFrame(d, st.mode, b[4], b[5])];
      }
      if (b[3] === 0x0e) return [globalsFrame(st.globals)];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); if (bank < 6) { st.mode = NORMAL; st.bank = bank; st.now = `${bank}:${prog}`; st.edit[0] = Uint8Array.from(data); } }
      if (isEdit(b)) { const { data } = decodeProgram(b); if (b[3] === 0x52) st.edit[st.mode < 2 ? 0 : b[4] & 1] = data; else if (st.mode < 2) st.edit[0] = data; }
      if (isStoredSplit(b)) { const { bank, prog, data } = decodeSplit(b); st.splits.set(`${data[1]}:${bank}:${prog}`, data); st.mode = data[1]; st.splitBank = bank; st.now = `${st.mode}:${bank}:${prog}`; st.split = Uint8Array.from(data); if (holds(data)) { st.edit = [lowerOf(data).slice(), upperOf(data).slice()]; } else { load(64); load(96); } }
      if (isSplitEdit(b) && b[3] === 0x08) { const { data } = decodeSplit(b); if (data[1] === st.mode) { st.split = data; load(64); load(96); } }
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `OB-X8 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `OB-X8 program ${raw[4] < 12 ? progLabel(raw[4], raw[5]) : `held by ${groupProg(raw[5])}`} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `OB-X8 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  if (isBulk(raw)) { const list = expandBulk(raw); return `OB-X8 ${list.length} messages: ${describe(list[0])} ...`; }
  if (isStoredSplit(raw)) { const s = decodeSplit(raw); return `OB-X8 ${s.data[1] === DOUBLE ? 'double' : 'split'} ${splitLabel(splitBankOf(s), s.prog)} ${readSplitName(s.data)}`; }
  if (isSplitEdit(raw)) return `OB-X8 split / double buffer ${readSplitName(decodeSplit(raw).data)}`;
  return { 0x05: 'OB-X8 program request', 0x06: 'OB-X8 edit buffer request', 0x51: 'OB-X8 layer request', 0x0a: 'OB-X8 split / double request', 0x09: 'OB-X8 stored split / double request', 0x0e: 'OB-X8 globals request', 0x0f: 'OB-X8 globals' }[raw[3]] ?? null;
};
const splitBankOf = ({ bank, data }) => Math.max(0, SPLIT_BANKS.findIndex(([, k, b]) => k === (data[1] === DOUBLE ? DOUBLE : SPLIT_MODE) && b === bank));
const at = (b, i) => (raw) => isProgram(raw) && raw[4] === b && raw[5] === i;
const splitAt = (b, i) => (raw) => isStoredSplit(raw) && raw[4] === SPLIT_BANKS[b][2] && raw[5] === i;
/** The messages that make the unit play `data` as its split / double buffer. */
export const sendSplit = (data, ctx) => {
  const kind = kindOf(data);
  if (!kind) return [setMode(ctx, NORMAL)];
  return [setMode(ctx, kind), splitEditFrame(data), ...(holds(data) ? [editFrame(lowerOf(data), 0), editFrame(upperOf(data), 1)] : [])];
};

const def = {
  simulate,
  unitSetup: [dsiCable('Midi Sysex Cable', 'MIDI or USB, the port in use', 'GLOBAL, item 26'),
    { ...dsiControl('Midi Control Enable', 'GLOBAL, item 24', 'everything but whole programs: live changes, modes, bank choices.'), required: true },
    dsiParam('Midi Param Receive', 'NRPN', 'GLOBAL, item 23'),
    { name: 'Midi Preset Change', value: 'Receive Only or Transmit & Receive', where: 'GLOBAL, item 25', need: 'Play in the program and split lists.' },
    { name: 'Midi Param Send', value: 'NRPN', where: 'GLOBAL, item 22', need: 'showing the OB-X8\'s knobs on the page.' }],
  coverage: 'Edits OB-X8 programs live, lower and upper: every parameter and the name. Reads the 1536 programs and the splits and doubles, stores into the user banks. Also the shared controls, the globals and the alternative tunings. For the keyboard and the module. Checked with its own OS 2.0.0.1 in an emulator, not on hardware.',
  sysex: { manufacturer: [MAKER], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `OB-X8${raw[6] === MODULE ? ' Module' : ''} (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  sendItems: true,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isBulk(raw) || isStoredSplit(raw) || isSplitEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && (raw[1] === MAKER || raw[1] === 0x01) && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x09, 0x0a, 0x0e, 0x51].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isBulk(m)) return def.libraryItems(expandBulk(m)).map((it) => ({ ...it, key: `${i}.${it.key}` }));
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank == null ? 'Edit buffer' : r.bank < 12 ? `Program ${progLabel(r.bank, r.prog)}` : `Held program ${groupProg(r.prog)}`, name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isStoredSplit(m) || isSplitEdit(m)) { const r = decodeSplit(m); return [{ key: String(i), label: r.bank == null ? 'Split / double buffer' : splitLabel(splitBankOf(r), r.prog), name: readSplitName(r.data), object: 'split', data: r.data, msgs: [m] }]; }
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => layerNrpn(ctx, NAME_AT + i, d[NAME_AT + i])).flat() },
      target: {
        label: 'Program', title: 'The program the editor edits: Upper exists in splits and doubles only. Get, Send and live changes go to it.',
        options: () => [[0, 'Lower (or the only one)'], [1, 'Upper']], value: () => unit.layer, set: (v) => { unit.layer = Number(v) ? 1 : 0; },
      },
      fetch: async (api) => {
        if (unit.layer) { // where the upper program's changes go depends on the unit's channel and mode
          await api.request(requestGlobals(), isGlobals, decodeGlobals);
          unit.kind = kindOf((await api.request(requestSplit(), isSplitEdit, decodeSplit)).data);
        }
        return api.request(requestLayer(unit.layer), isEdit, (raw) => decodeProgram(raw).data);
      },
      match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.readOnly ? null : layerNrpn(ctx, p.nrpn, data[p.offset])),
      receive: (raw, d) => receiveNrpn(raw, d, PROGRAM_SIZE, unit.layer ? UPPER : 0, (o, p, v) => { if (v <= RANGE[p].max) o[p] = v; }),
      sendAll: { memory: false, label: 'Send to the edit buffer', build: (data) => editFrame(data, unit.layer) },
      warning: () => (unit.layer ? 'Upper: only in a split or double. Press Get first: the OB-X8\'s mode and channel decide where its changes go.' : null),
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs.flatMap(expandBulk)) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), at(b, i), (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), at(b, i), (raw) => nameOf(decodeProgram(raw).data)),
        // a store into the slot that plays does not reload it: the edit buffer gets the program too
        store: (b, i, ctx, data) => [programFrame(data, b, i), editFrame(data, 0)],
        // the OS takes the six user banks only: a factory program is read and put into the edit buffer
        play: async (api, b, i) => {
          if (b < 6) { for (const m of recallProgram(b, i, api.ctx)) api.send(m); return; }
          const d = await api.request(requestProgram(b, i), at(b, i), (raw) => decodeProgram(raw).data);
          api.send(editFrame(d, unit.layer));
        },
        writable: (b) => b < 6,
        note: () => 'Edit reads a program; Store writes the editor\'s program into one of the six banks and the OB-X8 then plays it; Play selects it (CC 32, program change), or puts a factory one into the edit buffer. The factory copies are read only here: Reset Prgm To Fact on the OB-X8 needs them.',
      },
      toCommon, fromCommon, generator: GENERATOR,
    },
    {
      key: 'split', page: 'Split & Double', icon: '◫', label: 'Split / Double', size: SPLIT_SIZE, init: initSplit, params: SPLIT_PARAMS, cols: 3, namesFrom: ['program'],
      layout: ['Split & Double', 'Programs', 'Settings From', ...Object.values(OWN)].map((group) => ({ group })),
      groupInfo: {
        Programs: { note: 'Split+ and Double+ hold copies of their two programs: these say where they came from.' },
        [OWN[0]]: { note: 'Used when Hold/Chord Params is Own settings.' }, [OWN[1]]: { note: 'Used when Box Mod Params is Own settings.' }, [OWN[2]]: { note: 'Used when Arp Params is Own settings.' },
      },
      name: readSplitName,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: readSplitName, set: (d, t) => { const o = Uint8Array.from(d); o.set(text(t), SPLIT_NAME_AT); return o; },
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), SPLIT_NRPN + SPLIT_NAME_AT + i, d[SPLIT_NAME_AT + i])).flat() },
      request: () => requestSplit(), match: isSplitEdit, decode: (raw) => { const { data } = decodeSplit(raw); unit.kind = kindOf(data); return data; },
      sendParam: (p, v, data, ctx) => {
        if (p.key === 'kind') { unit.kind = kindOf(data); return sendSplit(data, ctx); }
        if (p.offset === 99) return [...nrpn(ch(ctx), SPLIT_NRPN + 68, data[68]), ...nrpn(ch(ctx), SPLIT_NRPN + 99, data[99])];
        return nrpn(ch(ctx), p.nrpn, data[p.offset]);
      },
      receive: (raw, d) => receiveNrpn(raw, d, SPLIT_BYTES, SPLIT_NRPN, (o, s, v) => { if (s > 1 && v <= SPLIT_MAX[s]) o[s] = v; }),
      sendAll: { memory: false, label: 'Send and play', title: 'Switches the OB-X8 to split or double and sends this one, with the two programs it holds.', build: (data, ctx) => { unit.kind = kindOf(data); return sendSplit(data, ctx); } },
      warning: () => 'Live changes need the OB-X8 in the same mode, split or double: Send and play sets it.',
      actions: [{ label: 'Take both programs', title: 'Reads the lower and the upper program as the OB-X8 plays them into this split or double, for Split+ and Double+',
        run: async (api) => {
          const d = Uint8Array.from(api.data);
          for (const k of [0, 1]) d.set(await api.request(requestLayer(k), isEdit, (raw) => decodeProgram(raw).data), SPLIT_BYTES + k * PROGRAM_SIZE);
          api.setData(d);
        } }],
      toSyx: (data) => (holds(data) ? splitFullFrame(data) : splitEditFrame(data)),
      fromSyx: (msgs) => { for (const m of msgs.flatMap(expandBulk)) if (isStoredSplit(m) || isSplitEdit(m)) return decodeSplit(m).data; return null; },
      slots: {
        label: 'Splits and doubles', banks: SPLIT_BANKS.map(([label], b) => [b, label]), count: 128, slotLabel: splitLabel, needs: 'reply',
        namesSwitch: true, // (it answers only for the kind it plays)
        fetch: async (api, b, i) => { api.send(setMode(api.ctx, SPLIT_BANKS[b][1])); await wait(30); return api.request(requestStoredSplit(SPLIT_BANKS[b][2], i), splitAt(b, i), (raw) => decodeSplit(raw).data); },
        fetchName: async (api, b, i) => { api.send(setMode(api.ctx, SPLIT_BANKS[b][1])); return api.request(requestStoredSplit(SPLIT_BANKS[b][2], i), splitAt(b, i), (raw) => readSplitName(decodeSplit(raw).data)); },
        store: (b, i, ctx, data) => {
          if (SPLIT_BANKS[b][3] && !holds(data)) throw new Error('Split+ and Double+ hold two programs: press Take both programs first.');
          const d = Uint8Array.from(data); d[1] = SPLIT_BANKS[b][1];
          return [splitFrame(d, SPLIT_BANKS[b][1], SPLIT_BANKS[b][2], i), ...sendSplit(SPLIT_BANKS[b][3] ? d : d.fill(0xff, SPLIT_BYTES), ctx)];
        },
        // CC 32 takes the user banks only: a factory one is read and put into the edit buffer
        play: async (api, b, i) => {
          if (b < 5) { for (const m of recallSplit(b, i, api.ctx)) api.send(m); return; }
          api.send(setMode(api.ctx, SPLIT_BANKS[b][1])); await wait(30);
          const d = await api.request(requestStoredSplit(SPLIT_BANKS[b][2], i), splitAt(b, i), (raw) => decodeSplit(raw).data);
          for (const m of sendSplit(d, api.ctx)) api.send(m);
        },
        writable: (b) => b < 5,
        note: () => 'The OB-X8 answers only for the kind it plays: reading here switches it to split or double. Store plays what it stores. Split and Double keep the numbers of two programs, Split+ and Double+ the programs themselves. Play selects it (CC 32, program change), or puts a factory one into the edit buffer. The factory ones are read only here.',
      },
      toCommon: splitToCommon, fromCommon: splitFromCommon,
    },
    {
      key: 'shared', mainlib: false, page: 'Shared Controls', icon: '⇄', label: 'Shared controls', size: SHARED_COUNT, init: initShared, params: SHARED_PARAMS, cols: 3,
      layout: ['Lever Box', 'Arpeggiator', 'Hold & Chord', 'Pan'].map((group) => ({ group })), name: () => '',
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), p.nrpn, v),
      receive: (raw, d) => receiveNrpn(raw, d, SHARED_COUNT, SHARED_NRPN, (o, b, v) => { o[b] = v; }),
      sendAll: { memory: false, label: 'Send all', build: (data, ctx) => SHARED_PARAMS.flatMap((p) => nrpn(ch(ctx), p.nrpn, data[p.offset])) },
      warning: () => 'Used in place of the program\'s own settings where the Global page says Global (Arp, Voice Pan, Hold/Chord and Box Mod Params). The OB-X8 cannot send them: this page starts with its defaults.',
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the OB-X8 shows it in its Global menu)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The OB-X8 cannot send its alternative tunings back. Send writes this tuning into the selected slot and selects it as the Alt. Tuning Scale.',
      groupInfo: {
        Slot: { note: 'Sent twice: the OB-X8 reads the end of a tuning from the first copy.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it. Middle C is note 60.' },
      },
      sendAll: { memory: true, label: 'Send to the slot', title: 'Writes this tuning into its slot on the OB-X8 and selects it. It goes out twice: the second copy completes the pitch of the top key.', build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: [...new Set(GLOBAL_ROWS.map((r) => r[2]))].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => { unit.channel = data[2]; return nrpn(ch(ctx), p.nrpn, v); },
      receive: (raw, d) => receiveNrpn(raw, d, GLOBAL_COUNT, GLOBAL_NRPN, (o, g, v) => { if (v <= GLOBAL_RANGES[g][0]) o[g] = v; }),
      warning: () => 'The OB-X8 sends its globals on request and takes them as NRPN changes: each change here is sent as one. Calibration, resets and the cassette input are on the OB-X8 only.',
    },
  ],
  requests: [{ label: 'Edit buffer', bytes: () => requestLayer(0), needs: 'reply' }, { label: 'Split / double', bytes: () => requestSplit(), needs: 'reply' }, { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' }],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2, accept: at(b, i), entry: label }))),
    // the unit answers for the kind it plays: each request sets it, the last step goes back to normal
    ...SPLIT_BANKS.flatMap(([label, kind, bank, plus], b) => Array.from({ length: 128 }, (_, i) => ({ label: splitLabel(b, i), bytes: (ctx) => [setMode(ctx, kind), requestStoredSplit(bank, i)], expect: 1, timeout: 3000, seconds: plus ? 0.45 : 0.06,
      accept: splitAt(b, i), entry: label }))),
    { label: 'Globals', bytes: (ctx) => [setMode(ctx, NORMAL), requestGlobals()], expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};
export default def;

export const _test = { RANGE, simulate, tuningToCommon, tuningFromCommon, unit, holds };
