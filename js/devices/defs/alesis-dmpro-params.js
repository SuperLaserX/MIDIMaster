// The Alesis DM Pro (OS 2.00): where every parameter is and what its values are called. Places, ranges and texts are the
// unit's own, read from its OS in an emulator (tools/alesis/emu, docs/devices/alesis-dmpro.md).
//
// Kits (560 bytes), effects (24) and drum programs (166) are packed bit by bit, the lowest bit first; the global settings (14)
// and the four trigger setups (82 each) have a byte per value. A row: { key, label, group, at (first bit), bits, spec, op }.
//   spec   what a parameter shows (min, max, options, format, help); zero: the stored value of a shown 0; raw: the unit's edit
//          message takes the stored value, not the shown one
//   op     [function, page] of the unit's own edit message
import { getBits, setBits, noteText as qsNote } from './alesis-qs-params.js';

export { getBits, setBits };
export const KIT_SIZE = 560, EFFECT_SIZE = 24, DRUM_SIZE = 166, GLOBAL_SIZE = 14, TRIGGERS_SIZE = 328, SETUP_BYTES = 82;
export const KIT_DATA = KIT_SIZE + EFFECT_SIZE; // the editor's kit: the kit and its effect
export const PADS = 64, FIRST_NOTE = 33, SOUNDS = 4, TRIGGERS = 16;
export const PAD_AT = 44 * 8, PAD_BITS = 64, KIT_NAME_AT = 5, FX_AT = KIT_SIZE * 8;
export const SOUND_AT = 9 * 8, SOUND_BITS = 39 * 8, DRUM_NAME = 8, KIT_NAME = 10;

const list = (...t) => t.map((x, i) => [i, x]);
export const pp2 = (v) => String(v).padStart(2, '0');
export const pp3 = (v) => String(v).padStart(3, '0');
export const noteText = (n) => { const [name, no] = qsNote(n).split(' '); return `${Number(no)} ${name}`; };
export const OFF_ON = list('OFF', 'ON');
/** A drum of the kit by its note: OFF, 33 A0 ... 96 C6. */
export const PAD_NOTES = [[0, 'OFF'], ...Array.from({ length: PADS }, (_, i) => [i + 1, noteText(FIRST_NOTE + i)])];

// ---------------------------------------------------------------- value lists, as the display writes them
export const PANS = list('<3', '<2', '<1', '<>', '1>', '2>', '3>');
export const VEL_CURVES = list('LINEAR', '1of2XFD', '2of2XFD', '1of3XFD', '2of3XFD', '3of3XFD', '1of4XFD', '2of4XFD', '3of4XFD', '4of4XFD', 'INVERTD', 'MAXIMUM', 'MINIMUM');
export const MOD_SOURCES = list('VELOCITY', 'MOD WHL', 'PITCH WH', 'MIDI VOL', 'SUST PED', 'PENV', 'FENV', 'AENV', 'RANDOM', 'TRIGRATE', 'CNTRL A', 'CNTRL B', 'CNTRL C', 'CNTRL D', 'AUX PED', 'HAT PED');
export const MOD_DESTS = list('PITCH', 'FILTER', 'AMPLITUDE', ...['P', 'F', 'A'].flatMap((e) => ['DELAY', 'ATTCK', 'DECAY', 'SUSDC', 'RELES', 'AMP'].map((x) => `${e}ENV ${x}`)));
export const ENV_TRIGS = list('NORMAL', 'FREERUN', 'RESET', 'RES-FRE');
export const REVERBS = list('PLATE 1', 'PLATE 2', 'ROOM', 'HALL', 'LARGE', 'GATE', 'REVERSE');
export const PITCHES = list('MN CHORUS', 'ST CHORUS', 'MN FLANGE', 'ST FLANGE', 'RESONATOR');
export const TRIG_CURVES = list('Linear', 'Exp 1', 'Exp 2', 'Exp 3', 'Exp 4', 'Exp 5', 'Log 1', 'Log 2', 'Offst1', 'Offst2', 'JCurv1', 'JCurv2', 'Invert', 'Max', 'Fixed');
export const SEQ_MODES = list('Off', 'MIDI Start', 'MIDI Contin', 'MIDI Stop', 'MIDI StrStp', 'Card Start', 'Card Stop', 'Card StrStp');
export const PEDALS = list('Pedal', 'Switch');
/** The drum groups of a kit: the display's three letters and what they stand for (the reference manual's words). */
export const DRUM_GROUPS = [['AKk', 'Acoustic kicks'], ['EKk', 'Electronic kicks'], ['ASn', 'Acoustic snares'], ['ESn', 'Electronic snares'], ['Tom', 'Toms'], ['Hat', 'Hi-hats'], ['Cym', 'Cymbals'], ['AP1', 'Acoustic percussion 1'], ['AP2', 'Acoustic percussion 2'], ['EPc', 'Electronic percussion'], ['SFx', 'Sound effects'], ['Chr', 'Chromatic'], ['USR', 'User'],
  ...Array.from({ length: 8 }, (_, i) => [`Cd${i + 1}`, `Card bank ${i + 1}`])];
export const USER = 12;
/** The sound groups of a drum. */
export const SOUND_GROUPS = [...['AcKick', 'ElKick', 'AcSnar', 'ElSnar', 'Tom', 'Hi Hat', 'Cymbal', 'AcPrc1', 'AcPrc2', 'ElPerc', 'SndEfx', 'Reverb', 'Chrmtc'].map((t, i) => [i, t]), ...Array.from({ length: 8 }, (_, i) => [16 + i, `CART ${i + 1}`])];

// ---------------------------------------------------------------- shapes of values
const amt = { min: 0, max: 99, format: pp2 }, bip = { min: -99, max: 99, zero: 99 };
const holds = { min: 0, max: 100, format: (v) => (v === 100 ? 'HOLD' : pp2(v)), parse: (t) => (/^h/i.test(String(t).trim()) ? 100 : Number(t)) };
const o = (options, help) => ({ options, ...(help ? { help } : {}) });
const h = (spec, help) => ({ ...spec, help });
/** Rows in the order they are stored, each after the one before: their first bits; then in the order of the unit's pages. */
function placed(at0, rows) {
  let at = at0;
  return rows.map(([key, label, group, bits, spec, op]) => { const r = { key, label, group, at, bits, spec, op }; at += bits; return r; });
}
const byPage = (rows) => rows.slice().sort((a, b) => a.op[0] * 16 + a.op[1] - b.op[0] * 16 - b.op[1]);

// ---------------------------------------------------------------- a drum of a kit (bits from the drum's own first)
export const cents = (v) => `${v < 0 ? '-' : '+'}${pp2(Math.floor(Math.abs(v) / 100))}.${pp2(Math.abs(v) % 100)}`;
export const PAD_ROWS = placed(0, [
  ['drum', 'Drum', 'Drums', 7, { min: 0, max: 127 }, [0, 1]],
  ['group', 'Group', 'Drums', 5, o(DRUM_GROUPS.map(([t, w], i) => [i, `${t} ${w}`]), 'Where the drum comes from: 12 preset groups of 128, the User drums, or a card'), [0, 0]],
  ['on', 'On', 'Drums', 1, { ...o(OFF_ON), control: 'switch' }, [2, 7]],
  ['vol', 'Volume', 'Drums', 7, amt, [2, 0]],
  ['pan', 'Pan', 'Drums', 3, o([...PANS, [7, 'PROG']], 'PROG: each sound of the drum keeps the place it has in the drum'), [2, 1]],
  ['out', 'Output', 'Drums', 3, o(list('MAIN L/R', 'AUX 1/2', 'AUX 3', 'AUX 4', 'FX ONLY')), [2, 2]],
  ['fxlevel', 'FX level', 'Drums', 7, amt, [2, 3]],
  ['fxbus', 'FX bus', 'Drums', 1, o(list('REVERB', 'OD~DL~PCH'), 'Straight to the reverb, or through overdrive, delay and pitch. Not used while Output is AUX 3 or AUX 4'), [2, 4]],
  ['tune', 'Tune', 'Drums', 8, { min: -2400, max: 2400, step: 25, unit25: true, zero: 96, format: cents, help: 'In cents, by 25 (-2400 to 2400); beside it in semitones, as the display shows it' }, [1, 0]],
  ['mute', 'Mute group', 'Drums', 3, o(list('OFF', '1', '2', '3', '4'), 'Drums of one group cut each other off (open and closed hi-hats)'), [2, 5]],
  ['in', 'MIDI in', 'Drums', 1, { ...o(OFF_ON, 'The drum plays from MIDI'), control: 'switch' }, [3, 14]],
  ['out2', 'MIDI out', 'Drums', 1, { ...o(OFF_ON, 'The drum\'s trigger also sends its note'), control: 'switch' }, [3, 15]],
  ['chan', 'Channel', 'Drums', 5, o([[0, 'BASIC'], ...Array.from({ length: 16 }, (_, i) => [i + 1, pp2(i + 1)])], 'BASIC: the unit\'s basic channel'), [3, 13]],
  ['link', 'Link', 'Drums', 7, o(PAD_NOTES, 'Another drum of the kit that plays with this one'), [2, 6]],
]);

// ---------------------------------------------------------------- the kit's own values: triggers (the unit counts these as trigger edits)
/** The name of a trigger: 13 and 14 are the hi-hat pad's two zones, 15 and 16 its pedal. */
export const TRIG_NAMES = Array.from({ length: TRIGGERS }, (_, t) => `Trigger ${t + 1}${['', ' (hi-hat center)', ' (hi-hat edge)', ' (hat pedal down)', ' (hat pedal up)'][Math.max(0, t - 11)]}`);
const HATS = [12, 13]; // two notes each
const noteOf = (t, help) => ({ ...o(PAD_NOTES), help });
export const KIT_ROWS = placed(75, [
  ...Array.from({ length: 16 }, (_, t) => [`t${t + 1}.note`, HATS.includes(t) ? 'Note, pedal down' : 'Note', 'Triggers', 7, noteOf(t, `The drum that ${TRIG_NAMES[t].toLowerCase()} plays`), [5 + t, 0]]),
  ...HATS.map((t) => [`t${t + 1}.up`, 'Note, pedal up', 'Triggers', 7, noteOf(t, `The drum that ${TRIG_NAMES[t].toLowerCase()} plays while the hi-hat pedal is up`), [5 + t, 1]]),
  ...Array.from({ length: 16 }, (_, t) => [`t${t + 1}.seq`, 'Sequence', 'Triggers', 3, o(SEQ_MODES, 'What a hit also does: start or stop a sequencer over MIDI, or a sequence on the card. StrStp: start with one hit, stop with the next'), [5 + t, t === 15 ? 7 : HATS.includes(t) ? 9 : 8]]),
  ...Array.from({ length: 16 }, (_, t) => [`t${t + 1}.no`, 'Sequence no.', 'Triggers', 6, { min: 0, max: 49, format: pp2 }, [5 + t, t === 15 ? 8 : HATS.includes(t) ? 10 : 9]]),
  ['aux', 'AUX note', 'AUX pedal', 7, o(PAD_NOTES, 'The drum that the AUX pedal plays'), [20, 10]],
]);

// ---------------------------------------------------------------- the effect of a kit
const FX = { rev: 'Reverb', od: 'Overdrive', del: 'Delay', pitch: 'Pitch' };
const FX_BITS = placed(FX_AT, [
  ['rev.level', '', '', 7], ['rev.type', '', '', 3], ['rev.pre10', '', '', 5], ['rev.pre1', '', '', 4], ['rev.premix', '', '', 8], ['rev.input', '', '', 7], ['rev.decay', '', '', 7], ['rev.low', '', '', 7], ['rev.high', '', '', 7], ['rev.density', '', '', 7],
  ['od.amount', '', '', 7], ['od.bright', '', '', 7],
  ['del.level', '', '', 7], ['del.input', '', '', 8], ['del.ms10', '', '', 7], ['del.ms1', '', '', 4], ['del.feedback', '', '', 7], ['del.rev', '', '', 7],
  ['pitch.level', '', '', 7], ['pitch.input', '', '', 8], ['pitch.type', '', '', 3], ['pitch.shape', '', '', 1], ['pitch.speed', '', '', 7], ['pitch.depth', '', '', 7], ['pitch.feedback', '', '', 7], ['pitch.rev', '', '', 7],
  ['eq.hifreq', '', '', 3], ['eq.higain', '', '', 4], ['eq.lofreq', '', '', 3], ['eq.logain', '', '', 4],
]);
export const fxBits = new Map(FX_BITS.map((r) => [r.key, r]));
export const reverbType = (d) => getBits(d, fxBits.get('rev.type').at, 3);
export const pitchType = (d) => getBits(d, fxBits.get('pitch.type').at, 3);
const balance = (left, right) => ({ ...bip, format: (v) => (v === 0 ? `${left}<0>${right}` : v < 0 ? `${left}<${pp2(-v)}${right}` : `${left}${pp2(v)}>${right}`), help: `-99: ${left} only; 99: ${right} only`, parse: (t) => { const m = /([<>]?)\s*(-?\d+)\s*([<>]?)/.exec(String(t)); return m ? (m[1] === '<' && m[3] !== '>' ? -Number(m[2]) : Number(m[2])) : NaN; } });
const minus = { min: 0, max: 99, format: (v) => `-${pp2(v)}`, parse: (t) => Math.abs(Number(t)), help: '0: these tones last as long as the others; higher: shorter' };
const ms = (max) => ({ min: 0, max, format: (v) => `${pp3(v)}mS`, parse: (t) => parseInt(t, 10) });
const hz = (from, step, n, unit, w) => list(...Array.from({ length: n }, (_, i) => `${String(from + step * i).padStart(w, '0')}${unit}`));
const gated = (d) => reverbType(d) > 4, resonator = (d) => pitchType(d) === 4;
/** when(d): the value belongs to the chosen type; op(d): its page there. pair: two stored digits shown as one time. */
export const FX_ROWS = [
  { key: 'rev.level', label: 'Level', group: FX.rev, spec: amt, op: () => [0, 0] },
  { key: 'rev.type', label: 'Type', group: FX.rev, spec: o(REVERBS), op: () => [0, 1], type: true },
  { key: 'rev.predelay', label: 'Predelay', group: FX.rev, spec: ms(299), pair: ['rev.pre10', 'rev.pre1'], op: () => [0, 2] },
  { key: 'rev.premix', label: 'Predelay mix', group: FX.rev, spec: balance('IN', 'Pre'), op: () => [0, 4] },
  { key: 'rev.input', label: 'Input filter', group: FX.rev, spec: amt, op: () => [0, 5] },
  { key: 'rev.decay', label: 'Decay', group: FX.rev, spec: amt, op: () => [0, 6] },
  { key: 'rev.low', label: 'Low decay', group: FX.rev, spec: minus, op: () => [0, 7], when: (d) => !gated(d) },
  { key: 'rev.high', label: 'High decay', group: FX.rev, spec: minus, op: (d) => [0, gated(d) ? 7 : 8] },
  { key: 'rev.density', label: 'Density', group: FX.rev, spec: amt, op: (d) => [0, gated(d) ? 8 : 9], when: (d) => reverbType(d) !== 4 },
  { key: 'od.amount', label: 'Amount', group: FX.od, spec: amt, op: () => [1, 0] },
  { key: 'od.bright', label: 'Brightness', group: FX.od, spec: amt, op: () => [1, 1] },
  { key: 'del.level', label: 'Level', group: FX.del, spec: amt, op: () => [2, 0] },
  { key: 'del.input', label: 'Input', group: FX.del, spec: balance('OD', 'SEND'), op: () => [2, 1] },
  { key: 'del.time', label: 'Time', group: FX.del, spec: ms(799), pair: ['del.ms10', 'del.ms1'], op: () => [2, 2] },
  { key: 'del.feedback', label: 'Feedback', group: FX.del, spec: amt, op: () => [2, 4] },
  { key: 'del.rev', label: 'To reverb', group: FX.del, spec: amt, op: () => [2, 5] },
  { key: 'pitch.level', label: 'Level', group: FX.pitch, spec: amt, op: () => [3, 0] },
  { key: 'pitch.input', label: 'Input', group: FX.pitch, spec: balance('DEL', 'SND'), op: () => [3, 1] },
  { key: 'pitch.type', label: 'Type', group: FX.pitch, spec: o(PITCHES), op: () => [3, 2], type: true },
  { key: 'pitch.speed', label: 'Speed', group: FX.pitch, spec: amt, op: () => [3, 3], when: (d) => !resonator(d) },
  { key: 'pitch.shape', label: 'Shape', group: FX.pitch, spec: o(list('SINE', 'TRIANGLE')), op: () => [3, 4], when: (d) => !resonator(d) },
  { key: 'pitch.depth', label: 'Depth', group: FX.pitch, spec: amt, op: () => [3, 5], when: (d) => !resonator(d) },
  { key: 'pitch.feedback', label: 'Feedback', group: FX.pitch, spec: amt, op: () => [3, 6], when: (d) => !resonator(d) },
  { key: 'pitch.tuning', label: 'Tuning', group: FX.pitch, bitsOf: 'pitch.speed', spec: { ...amt, max: 60 }, op: () => [3, 3], when: resonator },
  { key: 'pitch.decay', label: 'Decay', group: FX.pitch, bitsOf: 'pitch.depth', spec: amt, op: () => [3, 4], when: resonator },
  { key: 'pitch.rev', label: 'To reverb', group: FX.pitch, spec: amt, op: (d) => [3, resonator(d) ? 5 : 7] },
  { key: 'eq.hifreq', label: 'High frequency', group: 'Equalizer', spec: o(hz(3, 1, 8, 'kHz', 2)), op: () => [4, 0] },
  { key: 'eq.higain', label: 'High gain', group: 'Equalizer', spec: o(hz(0, 1, 10, 'dB', 1).map(([v, t]) => [v, `+${t}`])), op: () => [4, 1] },
  { key: 'eq.lofreq', label: 'Low frequency', group: 'Equalizer', spec: o(hz(30, 30, 6, 'Hz', 3)), op: () => [4, 2] },
  { key: 'eq.logain', label: 'Low gain', group: 'Equalizer', spec: o(hz(0, 1, 13, 'dB', 2).map(([v, t]) => [v, `+${t}`])), op: () => [4, 3] },
].map((r) => { const b = fxBits.get(r.bitsOf ?? r.key); return b ? { ...r, at: b.at, bits: b.bits } : r; });

// ---------------------------------------------------------------- one sound of a drum (bits from the sound's own first)
const env = (key, group, f, first, [level, vel]) => [
  [`${key}.attack`, 'Attack', group, 7, amt, [f, first + 1]],
  [`${key}.decay`, 'Decay', group, 7, amt, [f, first + 2]],
  [`${key}.sustain`, 'Sustain', group, 7, amt, [f, first + 3]],
  [`${key}.release`, 'Release', group, 7, f === 5 ? holds : amt, [f, first + 5]],
  [`${key}.delay`, 'Delay', group, 7, holds, [f, first]],
  [`${key}.susdecay`, 'Sustain decay', group, 7, h(amt, 'How fast the sustain level falls while the drum is held (99: it stays)'), [f, first + 4]],
  [`${key}.trig`, 'Trigger', group, 2, o(ENV_TRIGS, 'FREERUN runs to its end after the note is off; RESET starts from zero each time; RES-FRE does both'), [f, first + 7]],
  [`${key}.pedal`, 'Sustain pedal', group, 1, o(OFF_ON), [f, first + 8]],
  [`${key}.level`, level, group, 7, amt, [f, first + 6]],
  ...(vel ? [[`${key}.vel`, vel, group, 8, bip, [f, first + 9]]] : []),
];
const mod = (n, f) => [
  [`m${n}.src`, `Mod ${n} source`, 'Modulation', 5, o(MOD_SOURCES), [f, 0]],
  [`m${n}.dst`, `Mod ${n} destination`, 'Modulation', 5, o(MOD_DESTS), [f, 1]],
  [`m${n}.level`, `Mod ${n} level`, 'Modulation', 8, bip, [f, 2]],
];
export const SOUND_ROWS = byPage(placed(0, [
  ['group', 'Group', 'Sound', 6, o(SOUND_GROUPS), [0, 1]],
  ['sound', 'Sound', 'Sound', 7, { min: 0, max: 127 }, [0, 2]],
  ['vol', 'Volume', 'Sound', 7, amt, [1, 0]],
  ['pan', 'Pan', 'Sound', 3, o(PANS), [1, 1]],
  ['semi', 'Semitone', 'Pitch', 6, { min: -24, max: 24, zero: 24 }, [2, 0]],
  ['detune', 'Detune', 'Pitch', 8, bip, [2, 1]],
  ['bend', 'Wheel range', 'Pitch', 4, { min: 0, max: 12, help: 'How far the pitch wheel bends: semitones up and down' }, [2, 2]],
  ['p.env', 'Envelope', 'Pitch', 8, bip, [2, 3]],
  ['freq', 'Frequency', 'Filter', 7, amt, [3, 0]],
  ['f.vel', 'Velocity', 'Filter', 8, bip, [3, 1]],
  ['f.wheel', 'Mod wheel', 'Filter', 8, bip, [3, 2]],
  ['f.env', 'Envelope', 'Filter', 8, bip, [3, 3]],
  ['velcurve', 'Velocity curve', 'Amp', 4, o(VEL_CURVES, '1of2XFD, 2of2XFD...: this sound\'s part of a velocity crossfade between two, three or four sounds'), [4, 0]],
  ['overlap', 'Overlap', 'Amp', 7, h(amt, 'How long the sound rings on when its note is played again: 00 is shortest'), [4, 1]],
  ...mod(1, 8), ...mod(2, 9),
  ...env('penv', 'Pitch envelope', 5, 0, ['Level', 'Velocity > level']),
  ...env('fenv', 'Filter envelope', 6, 0, ['Level', 'Velocity > level']),
  ...env('aenv', 'Amp envelope', 7, 1, ['Level', null]),
  ['on', 'On', 'Sound', 1, { ...o(OFF_ON), control: 'switch' }, [0, 0]],
  ['gate', 'Gate time', 'Amp envelope', 7, { min: 1, max: 101, zero: -1, raw: true, format: (v) => (v === 101 ? 'HOLD' : pp3(v)), parse: (t) => (/^h/i.test(String(t).trim()) ? 101 : Number(t)), help: 'How long the envelope is held after a hit; HOLD: until the note is off' }, [7, 0]],
]));

// ---------------------------------------------------------------- global settings: a byte each
const channels = [[0, 'BAS'], ...Array.from({ length: 16 }, (_, i) => [i + 1, pp2(i + 1)])];
const cc = (max, extra = []) => ({ control: 'cc', options: [...Array.from({ length: max + 1 }, (_, v) => [v, pp3(v)]), ...extra] });
export const GLOBAL_ROWS = [
  { key: 'channel', label: 'Basic channel', group: 'MIDI', at: 0, spec: o(Array.from({ length: 16 }, (_, i) => [i, pp2(i + 1)])), op: [3, 0] },
  { key: 'rxprg', label: 'Receive program change', group: 'MIDI', at: 5, spec: o(OFF_ON, 'Program changes 0-63 on the basic channel load a kit'), op: [3, 1] },
  { key: 'txprg', label: 'Send program change', group: 'MIDI', at: 6, spec: o(OFF_ON, 'A kit chosen on the panel sends its number'), op: [3, 2] },
  { key: 'local', label: 'Local control', group: 'MIDI', at: 12, spec: o(OFF_ON, 'OFF: the triggers only send MIDI, they do not play the drums'), op: [3, 11] },
  { key: 'start', label: 'Send start and stop', group: 'MIDI', at: 13, spec: o(OFF_ON, 'MIDI Start on the unit: the triggers may send MIDI start and stop (Sequence, on a kit\'s Triggers tab)'), op: [3, 12] },
  ...['A', 'B', 'C', 'D'].map((x, i) => ({ key: `ctrl${x}`, label: `Controller ${x}`, group: 'Controllers', at: 1 + i, spec: h(cc(120), `The controller number for CNTRL ${x} in a drum's modulations`), op: [3, 3 + i] })),
  { key: 'auxcc', label: 'AUX pedal controller', group: 'Pedals', at: 8, spec: h(cc(120, [[121, 'Kit+'], [122, 'Kit-']]), 'The controller the AUX pedal sends; Kit+ and Kit-: it steps through the kits'), op: [3, 7] },
  { key: 'auxch', label: 'AUX pedal channel', group: 'Pedals', at: 9, spec: h(o(channels), 'BAS: the basic channel'), op: [3, 8] },
  { key: 'hatcc', label: 'Hat pedal controller', group: 'Pedals', at: 10, spec: cc(122), op: [3, 9] },
  { key: 'hatch', label: 'Hat pedal channel', group: 'Pedals', at: 11, spec: h(o(channels), 'BAS: the basic channel'), op: [3, 10] },
  { key: 'setup', label: 'Setup in use', group: 'Trigger setup', at: 7, spec: o(list('1', '2', '3', '4'), 'Which of the four trigger setups the unit works with'), op: [5, 7], mode: 4 },
];

// ---------------------------------------------------------------- a trigger setup: a byte each. signed: two's complement
// listens: while the display is on this value's page the unit measures the pads (reference manual, P6 and P7): the editor
// moves it on to another page, the gain's.
const below = (max) => ({ min: -max, max: 0, zero: max, raw: true });
const offBelow = (max, help) => ({ ...below(max), format: (v) => (v === -max ? 'OFF' : v === 0 ? '00' : `-${pp2(-v)}`), parse: (t) => (/off/i.test(t) ? -max : Number(t)), help });
const dB = (max, help) => ({ ...below(max), format: (v) => (v === 0 ? '00' : `-${pp2(-v)}`), help });
const RETRIG = { min: 0, max: 200, zero: -100, raw: true, signed: true, format: pp3, help: 'The least time between two hits' };
const THRESHOLD = 'Softer hits are not taken: nearer to 00 takes only the loud ones';
export const TRIG_ROWS = [
  ...Array.from({ length: TRIGGERS }, (_, t) => {
    const first = HATS.includes(t) ? 2 : 1, f = 5 + t, k = (x) => `t${t + 1}.${x}`, a = 5 * t, group = 'triggers';
    return [
      { key: k('gain'), label: 'Gain', group, at: a, spec: h(amt, 'How strongly the pad\'s signal is taken'), op: [f, first] },
      { key: k('curve'), label: 'Velocity curve', group, at: a + 1, spec: o(TRIG_CURVES), op: [f, first + 1] },
      ...(t < 14 ? [{ key: k('threshold'), label: 'Threshold', group, at: a + 2, spec: dB(80, THRESHOLD), op: [f, first + 2] }] : []),
      { key: k('retrig'), label: 'Retrigger', group, at: a + 4, spec: RETRIG, op: [f, first + 3] },
      ...(t < 14 ? [{ key: k('xtalk'), label: 'Crosstalk', group, at: a + 3, spec: offBelow(60, 'Rejects hits on the other pads: nearer to 00 rejects more. Works while Noise suppression is OFF'), op: [f, first + 4], listens: [f, first] }] : []),
    ];
  }).flat(),
  { key: 'hat.threshold', label: 'Hat threshold', group: 'pedals', at: 72, spec: dB(80, 'Where the hi-hat pedal counts as down (triggers 15 and 16)'), op: [19, 3] },
  { key: 'hat.pedal', label: 'Hat pedal', group: 'pedals', at: 73, spec: o(PEDALS, 'What is plugged into the hat pedal input'), op: [19, 5] },
  { key: 'aux.pedal', label: 'AUX pedal', group: 'pedals', at: 77, spec: o(PEDALS, 'What is plugged into the AUX pedal input'), op: [20, 9] },
  { key: 'aux.gain', label: 'AUX gain', group: 'pedals', at: 78, spec: h(amt, 'How loud the AUX pedal\'s note is'), op: [20, 11] },
  { key: 'noise', label: 'Noise suppression', group: 'pedals', at: 80, spec: offBelow(60, 'For all triggers, with a microphone or trigger in the Noise Suppression jack: nearer to 00 rejects more'), op: [5, 6], listens: [5, 1] },
];
