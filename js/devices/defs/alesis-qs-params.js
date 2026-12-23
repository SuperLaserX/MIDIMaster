// The Alesis QS line (QS6, QS7, QS8, QS6.1, QS6.2, QSR): where every parameter is and what its values are called. Places,
// ranges and texts are the units' own, read from their OS in an emulator (tools/alesis/emu, docs/devices/alesis-qs.md).
//
// A program is 350 bytes with its effect (65 bytes) after them; a mix is 138 bytes. Values are packed bit by bit, the lowest
// bit first. `op` is the address the unit's own edit message uses: [function, page, pot]; `zero` is what a stored 0 means
// (the stored value is the shown one + zero).

export const PROGRAM_SIZE = 350, EFFECT_SIZE = 65, DATA_SIZE = PROGRAM_SIZE + EFFECT_SIZE, MIX_SIZE = 138;
export const FX_AT = PROGRAM_SIZE * 8; // the effect's first bit
export const SOUND_BITS = 85 * 8, SOUND_AT = 80, DRUM_BITS = 64;
export const at = (byte, bit) => byte * 8 + bit;
export const getBits = (d, a, n) => { let v = 0; for (let i = 0; i < n; i++) v |= ((d[(a + i) >> 3] >> ((a + i) & 7)) & 1) << i; return v; };
export const setBits = (d, a, n, v) => { for (let i = 0; i < n; i++) { const x = a + i, m = 1 << (x & 7); d[x >> 3] = (v >> i) & 1 ? d[x >> 3] | m : d[x >> 3] & ~m; } };

const list = (...t) => t.map((x, i) => [i, x]);
const pp2 = (v) => String(v).padStart(2, '0');
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2} ${String(n).padStart(3, '0')}`;
export const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteText(n)]);

// ---------------------------------------------------------------- value lists, as the display writes them
export const OFF_ON = list('OFF', 'ON');
export const PANS = list('<3', '<2', '<1', '<>', '1>', '2>', '3>');
export const OUTPUTS = list('L/R', 'AUX', 'OFF');
/** The models without aux outputs write ON, and OFF for both others. */
export const OUTPUTS_ON = list('ON', 'OFF (AUX)', 'OFF');
export const BUSES = list('1', '2', '3', '4');
export const SHAPES = list('SINE', 'TRIANGLE', 'SQUARE', 'UP SAW', 'DOWN SAW', 'RANDOM+-', 'NOISE', 'RANDOM+');
export const LFO_TRIGS = list('MONO', 'POLY', 'KEYMONO', 'KEYPOLY');
export const ENV_TRIGS = list('NORMAL', 'FREERUN', 'RESET', 'RES-FRE');
export const VEL_CURVES = list('LINEAR', '1of2XFD', '2of2XFD', '1of3XFD', '2of3XFD', '3of3XFD', '1of4XFD', '2of4XFD', '3of4XFD', '4of4XFD', 'INVERTD', 'MAXIMUM', 'MINIMUM');
export const MOD_SOURCES = list('NOTE #', 'VELOCITY', 'REL VEL', 'AFT TCH', 'POLYPRES', 'MOD WHL', 'PITCH WH', 'MIDI VOL', 'SUST PED', 'PEDAL 1', 'PEDAL 2', 'PLFO', 'FLFO', 'ALFO', 'PENV', 'FENV', 'AENV', 'RANDOM', 'TRIGRATE', 'CNTRL A', 'CNTRL B', 'CNTRL C', 'CNTRL D', 'TRACKGEN', 'STEPTRAK');
export const MOD_DESTS = list('PITCH', 'FILTER', 'AMPLITUDE', 'EFFECT SND', 'PLFO SPEED', 'PLFO AMP', 'PLFO DELAY', 'PENV DELAY', 'PENV ATTCK', 'PENV DECAY', 'PENV SUSDC', 'PENV RELES', 'PENV AMP', 'FLFO SPEED', 'FLFO AMP', 'FLFO DELAY', 'FENV DELAY', 'FENV ATTCK', 'FENV DECAY', 'FENV SUSDC', 'FENV RELES', 'FENV AMP', 'ALFO SPEED', 'ALFO AMP', 'ALFO DELAY', 'AENV DELAY', 'AENV ATTCK', 'AENV DECAY', 'AENV SUSDC', 'AENV RELES', 'AENV AMP', 'PORTA RATE');
const hold = (v) => (v === 100 ? 'HOLD' : pp2(v));
const holdParse = (t) => (/^h/i.test(String(t).trim()) ? 100 : Number(t));

// ---------------------------------------------------------------- one sound (its bits counted from the sound's own first)
// [key, label, group, bit, bits, spec, op]
const amt = { min: 0, max: 99 }, bip = { min: -99, max: 99, zero: 99 }, pt = { min: 0, max: 100 };
const holds = { min: 0, max: 100, format: hold, parse: holdParse };
const o = (options, help) => ({ options, help });
const S = (byte, bit) => at(byte, bit) - SOUND_AT; // addresses are written as sound 1 has them
const lfo = (key, group, a, f, dest) => [
  [`${key}.shape`, 'Shape', group, a[0], 3, o(SHAPES), [f, 0, 0]],
  [`${key}.speed`, 'Speed', group, a[1], 7, amt, [f, 0, 1]],
  [`${key}.delay`, 'Delay', group, a[2], 7, amt, [f, 0, 2]],
  [`${key}.trig`, 'Trigger', group, a[3], 2, o(LFO_TRIGS, 'MONO, POLY: one LFO for all notes, or one each. KEYMONO, KEYPOLY: started again by each note'), [f, 0, 3]],
  [`${key}.level`, 'Level', group, a[4], 7, { ...amt, help: `The LFO's own level, before the ${dest} depth` }, [f, 1, 0]],
  [`${key}.wheel`, 'Mod wheel > level', group, a[5], 8, bip, [f, 1, 1]],
  [`${key}.touch`, 'Aftertouch > level', group, a[6], 8, bip, [f, 1, 2]],
];
const env = (key, group, a, f, release, vel) => [
  [`${key}.delay`, 'Delay', group, a[4], 7, holds, [f, 1, 0]],
  [`${key}.attack`, 'Attack', group, a[0], 7, amt, [f, 0, 0]],
  [`${key}.decay`, 'Decay', group, a[1], 7, amt, [f, 0, 1]],
  [`${key}.sustain`, 'Sustain', group, a[2], 7, amt, [f, 0, 2]],
  [`${key}.susdecay`, 'Sustain decay', group, a[5], 7, { ...amt, help: 'How fast the sustain level falls while the note is held (99: it stays)' }, [f, 1, 1]],
  [`${key}.release`, 'Release', group, a[3], 7, release, [f, 0, 3]],
  [`${key}.level`, 'Level', group, a[9], 7, amt, [f, 2, 2]],
  ...(vel != null ? [[`${key}.vel`, 'Velocity > level', group, vel, 8, bip, [f, 2, 3]]] : []),
  [`${key}.trig`, 'Trigger', group, a[6], 2, o(ENV_TRIGS, 'FREERUN runs to its end after the key is up; RESET starts from zero each time; RES-FRE does both'), [f, 1, 3]],
  [`${key}.track`, 'Time track', group, a[7], 1, o(OFF_ON, 'Higher notes run faster'), [f, 2, 0]],
  [`${key}.pedal`, 'Sustain pedal', group, a[8], 1, o(OFF_ON), [f, 2, 1]],
];
const MOD_AT = [S(32, 2), S(34, 5), S(37, 0), S(39, 3), S(41, 6), S(44, 1)];
export const SOUND_ROWS = [
  ['vol', 'Volume', 'Level', S(11, 6), 7, amt, [1, 0, 0]],
  ['pan', 'Pan', 'Level', S(12, 5), 3, o(PANS), [1, 0, 1]],
  ['out', 'Output', 'Level', S(13, 0), 2, o(OUTPUTS, 'OFF: heard through the effects only'), [1, 0, 2]],
  ['fxlevel', 'Effect level', 'Level', S(13, 2), 7, amt, [2, 0, 0]],
  ['fxbus', 'Effect send', 'Level', S(14, 1), 2, o(BUSES, 'Which of the four sends of the Effect tab'), [2, 0, 1]],
  ['semi', 'Semitone', 'Pitch', S(14, 3), 6, { min: -24, max: 24, zero: 24 }, [3, 0, 0]],
  ['detune', 'Detune', 'Pitch', S(15, 1), 8, bip, [3, 0, 2]],
  ['dettype', 'Detune type', 'Pitch', S(16, 1), 1, o(list('NOR', 'EQU'), 'NOR: in cents, the same for every note. EQU: the same beating over the whole keyboard'), [3, 0, 3]],
  ['bend', 'Bend range', 'Pitch', S(16, 2), 4, { min: 0, max: 12, help: 'Semitones up and down' }, [3, 1, 0]],
  ['p.touch', 'Aftertouch', 'Pitch', S(16, 6), 8, bip, [3, 1, 1]],
  ['p.lfo', 'LFO', 'Pitch', S(17, 6), 8, bip, [3, 1, 2]],
  ['p.env', 'Envelope', 'Pitch', S(18, 6), 8, bip, [3, 1, 3]],
  ['porta', 'Portamento', 'Pitch', S(19, 6), 2, o(list('EXPON', 'LNEAR', '1-SPD')), [3, 2, 0]],
  ['rate', 'Portamento rate', 'Pitch', S(20, 0), 7, amt, [3, 2, 2]],
  ['keymode', 'Key mode', 'Pitch', S(20, 7), 2, o(list('MONO', 'POLY', '1-PITCH', '1-PMONO')), [3, 2, 3]],
  ['freq', 'Frequency', 'Filter', S(21, 1), 7, amt, [4, 0, 0]],
  ['f.track', 'Keyboard track', 'Filter', S(22, 0), 1, o(OFF_ON), [4, 0, 1]],
  ['f.vel', 'Velocity', 'Filter', S(22, 1), 8, bip, [4, 0, 3]],
  ['f.wheel', 'Mod wheel', 'Filter', S(23, 1), 8, bip, [4, 1, 0]],
  ['f.touch', 'Aftertouch', 'Filter', S(24, 1), 8, bip, [4, 1, 1]],
  ['f.lfo', 'LFO', 'Filter', S(25, 1), 8, bip, [4, 1, 2]],
  ['f.env', 'Envelope', 'Filter', S(26, 1), 8, bip, [4, 1, 3]],
  ['velcurve', 'Velocity curve', 'Amp and range', S(27, 1), 4, o(VEL_CURVES, '1of2XFD, 2of2XFD...: this sound\'s part of a velocity crossfade between two, three or four sounds'), [5, 0, 0]],
  ['a.touch', 'Aftertouch', 'Amp and range', S(27, 5), 8, bip, [5, 0, 1]],
  ['a.lfo', 'Amp LFO', 'Amp and range', S(28, 5), 8, bip, [5, 0, 2]],
  ['lo', 'Low limit', 'Amp and range', S(29, 5), 7, { options: NOTES }, [6, 0, 0]],
  ['hi', 'High limit', 'Amp and range', S(30, 4), 7, { options: NOTES }, [6, 0, 1]],
  ['overlap', 'Overlap', 'Amp and range', S(31, 3), 7, { ...amt, help: 'How many of the same note may sound over each other' }, [6, 0, 2]],
  ...MOD_AT.flatMap((a, i) => [
    [`m${i + 1}.src`, 'Source', 'Modulation', a, 5, o(MOD_SOURCES), [7, i, 0]],
    [`m${i + 1}.dst`, 'Destination', 'Modulation', a + 5, 5, o(MOD_DESTS), [7, i, 1]],
    [`m${i + 1}.level`, 'Level', 'Modulation', a + 10, 8, bip, [7, i, 2]],
    [`m${i + 1}.gate`, i < 3 ? 'Gated' : 'Quantized', 'Modulation', a + 18, 1, o(OFF_ON, i < 3 ? 'The modulation works only while the note is held' : 'The modulation moves in steps'), [7, i, 3]],
  ]),
  ...lfo('plfo', 'Pitch LFO', [S(46, 4), S(46, 7), S(47, 6), S(48, 5), S(48, 7), S(49, 6), S(50, 6)], 9, 'pitch'),
  ...lfo('flfo', 'Filter LFO', [S(51, 6), S(52, 1), S(53, 0), S(53, 7), S(54, 1), S(55, 0), S(56, 0)], 10, 'filter'),
  ...lfo('alfo', 'Amp LFO', [S(57, 0), S(57, 3), S(58, 2), S(59, 1), S(59, 3), S(60, 2), S(61, 2)], 11, 'amp'),
  ...env('penv', 'Pitch envelope', [S(62, 2), S(63, 1), S(64, 0), S(64, 7), S(65, 6), S(66, 5), S(67, 4), S(67, 6), S(67, 7), S(68, 0)], 12, holds, S(68, 7)),
  ...env('fenv', 'Filter envelope', [S(69, 7), S(70, 6), S(71, 5), S(72, 4), S(73, 3), S(74, 2), S(75, 1), S(75, 3), S(75, 4), S(75, 5)], 13, amt, S(76, 4)),
  ...env('aenv', 'Amp envelope', [S(77, 4), S(78, 3), S(79, 2), S(80, 1), S(81, 0), S(81, 7), S(82, 6), S(83, 0), S(83, 1), S(83, 2)], 14, amt, null),
  ['tg.in', 'Input', 'Track generator', S(84, 1), 5, o(MOD_SOURCES.slice(0, 23)), [15, 0, 0]],
  ...Array.from({ length: 11 }, (_, i) => [`tg.p${i}`, `Point ${i}`, 'Track generator', S(84, 6) + 7 * i, 7, pt, [15, (i + 1) >> 2, (i + 1) & 3]]),
];

// ---------------------------------------------------------------- one drum of a drum sound (bits from the drum's first)
const DRUM_VOLUMES = [0, 9, ...Array.from({ length: 30 }, (_, i) => 12 + 3 * i)].map((v, i) => [i, pp2(v)]);
export const DRUM_FX = Array.from({ length: 64 }, (_, i) => [i, pp2((i * 403) >> 8)]); // the display's rounding: 54 is 85 and 61 is 96
const quarter = (v) => `${v < 0 ? '-' : '+'}${pp2(Math.floor(Math.abs(v) / 4))}.${pp2((Math.abs(v) % 4) * 25)}`;
export const drumDecay = (v) => (v < 100 ? pp2(v) : `Gat${pp2(DRUM_GATES[v - 100])}`);
export const DRUM_GATES = Array.from({ length: 21 }, (_, i) => Math.min(99, i * 5));
export const DRUM_ROWS = [
  ['vol', 'Volume', 11, 5, { options: DRUM_VOLUMES }, [1, 0, 0]],
  ['pan', 'Pan', 16, 3, o(PANS), [1, 0, 1]],
  ['out', 'Output', 19, 2, o(OUTPUTS), [1, 0, 2]],
  ['fxlevel', 'Effect level', 21, 6, { options: DRUM_FX }, [2, 0, 0]],
  ['fxbus', 'Effect send', 27, 2, o(BUSES), [2, 0, 1]],
  ['tune', 'Tune', 29, 7, { min: -48, max: 48, zero: 48, format: quarter, parse: (t) => Math.round(Number(t) * 4), help: 'In semitones, by quarters' }, [3, 0, 0]],
  ['velpitch', 'Velocity > pitch', 36, 3, { min: 0, max: 7 }, [3, 0, 1]],
  ['velfilt', 'Velocity > filter', 39, 2, { min: 0, max: 3 }, [4, 0, 0]],
  ['velcurve', 'Velocity curve', 41, 4, o(VEL_CURVES), [5, 0, 0]],
  ['note', 'Note', 45, 7, { options: NOTES }, [6, 0, 0]],
  ['range', 'Note range', 61, 2, { min: 0, max: 3, help: 'How many notes above and below also play it' }, [6, 0, 1]],
  ['decay', 'Decay', 52, 7, { options: Array.from({ length: 121 }, (_, v) => [v, drumDecay(v)]), help: '00-99, then gated: Gat00 to Gat99' }, [8, 0, 0]],
  ['mute', 'Mute group', 59, 2, o(list('OFF', '1', '2', '3')), [8, 0, 1]],
];

// ---------------------------------------------------------------- the mix: 16 channels of 8 bytes from byte 10
export const MIX_NAME_AT = 5, MIX_CH_AT = 80, MIX_CH_BITS = 64, PROG_NAME_AT = 8;
const PROG = 'PROG';
export const MIX_ROWS = [
  ['on', 'On', 'Program', 11, 1, o(OFF_ON), [0, 0, 3]],
  ['vol', 'Volume', 'Level', 12, 7, amt, [1, 0, 0]],
  ['pan', 'Pan', 'Level', 19, 3, o([...PANS, [7, PROG]], 'PROG: as in the program'), [1, 0, 1]],
  ['out', 'Output', 'Level', 22, 2, o([...OUTPUTS, [3, PROG]], 'PROG: as in the program'), [1, 0, 2]],
  ['fxlevel', 'Effect level', 'Level', 24, 7, { min: 0, max: 100, format: (v) => (v === 100 ? PROG : pp2(v)), parse: (t) => (/^p/i.test(String(t).trim()) ? 100 : Number(t)), help: 'At the top, PROG: as in the program' }, [2, 0, 0]],
  ['fxbus', 'Effect send', 'Level', 31, 3, o([...BUSES, [4, PROG]], 'PROG: as in the program'), [2, 0, 1]],
  ['oct', 'Octave', 'Pitch', 34, 3, { min: -2, max: 2, zero: 2 }, [3, 0, 0]],
  ['semi', 'Semitone', 'Pitch', 37, 5, { min: -12, max: 12, zero: 12 }, [3, 0, 2]],
  ['lo', 'Low limit', 'Range', 42, 7, { options: NOTES }, [4, 0, 0]],
  ['hi', 'High limit', 'Range', 49, 7, { options: NOTES }, [4, 0, 1]],
  ['midiin', 'MIDI in', 'MIDI', 56, 1, o(OFF_ON, 'It plays from MIDI on its channel'), [4, 1, 0]],
  ['midiout', 'MIDI out', 'MIDI', 57, 1, o(OFF_ON, 'The unit sends its own playing on this channel too'), [4, 1, 2]],
  ['group', 'Group', 'MIDI', 58, 1, o(OFF_ON, 'It also plays from the mix group channel of the Global page'), [4, 1, 3]],
  ['wheels', 'Wheels', 'MIDI', 59, 1, o(OFF_ON), [4, 2, 0]],
  ['touch', 'Aftertouch', 'MIDI', 60, 1, o(OFF_ON), [4, 2, 1]],
  ['pedal', 'Sustain pedal', 'MIDI', 61, 1, o(OFF_ON), [4, 2, 2]],
  ['ctrl', 'Controllers', 'MIDI', 62, 1, o(OFF_ON), [4, 2, 3]],
];

// ---------------------------------------------------------------- the effect: five configurations, each with its own places
export const CONFIG_AT = at(8, 6); // three bits
export const CONFIGS = list('1 REVERB', '2 REVRBS', 'LEZLIE+REVERB', '1 REVERB + EQ', 'OVERDRIVE+LZLY');
const TYPES6 = list('MN CHORUS', 'ST CHORUS', 'MN FLANGE', 'ST FLANGE', 'DETUNER', 'RESONATOR');
const TYPES3 = list('MN CHORUS', 'MN FLANGE', 'RESONATOR');
const DELAYS = list('MONO DELAY', 'STER DELAY', 'PING-PONG');
const REVERBS = list('PLATE 1', 'PLATE 2', 'ROOM', 'HALL', 'LARGE', 'GATE', 'REVERSE');
const CHORUS_SHAPES = list('SINE', 'SQUARE'), FLANGE_SHAPES = list('NORMAL', 'INVERT');
const LOW_HZ = list('030Hz', '060Hz', '090Hz', '120Hz', '150Hz', '180Hz'), HIGH_HZ = list('03kHz', '04kHz', '05kHz', '06kHz', '07kHz', '08kHz', '09kHz', '10kHz');
const MOD_IN = list('AFT TCH', 'MOD WHL', 'PITCH WH', 'MIDI VOL', 'SUST PED', 'PEDAL 1', 'PEDAL 2', 'CNTRL A', 'CNTRL B', 'CNTRL C', 'CNTRL D');
const DST_TAIL = ['REV DECAY', 'REV LoDcy', 'REV HiDcy', 'REV DIFFS', 'REV LEVEL'];
const send = (n) => [`P${n} SPEED`, `P${n} DEPTH`, `P${n} LEVEL`, `D${n} IN BAL`, `D${n} TIME`, `D${n} FEEDBK`, `D${n} LEVEL`, `R${n} BALNCE`, `R${n} INPUT`];
const DST4 = ['D4 TIME', 'D4 FEEDBK', 'D4 LEVEL', 'R4 BALNCE', 'R4 INPUT'];
const DST = [
  list(...send(1), ...send(2), ...send(3), ...DST4, ...DST_TAIL),
  list('D1 TIME', 'D1 FEEDBK', 'D1 LEVEL', 'P1 DEL IN', 'P1 SPEED', 'P1 DEPTH', 'P1 LEVEL', 'R1 ChrsIn', 'R1 DECAY', 'R1 LO DCY', 'R1 HI DCY', 'R1 DIFFUS', 'R1 LEVEL', 'P3 SPEED', 'P3 DEPTH', 'R3 ChrsIn', 'R3 DECAY', 'R3 LO DCY', 'R3 HI DCY', 'R3 DIFFUS', 'R3 LEVEL'),
  list('P1 SPEED', 'P1 MOTOR', 'P1 LEVEL', 'D1 INPUT', ...send(1).slice(4), ...send(2), ...send(3), ...DST4, ...DST_TAIL),
  list(...send(1), ...send(2), ...send(3), ...DST4, ...DST_TAIL), // the unit offers sends 3 and 4 here too, though they do nothing
  list('OD THRESH', 'OD BRIGHT', 'OD BALNCE', 'OD LEVEL', 'P1 IN BAL', 'P1 SPEED', 'P1 DEPTH', 'P1 LEVEL', 'D1 IN BAL', 'D1 TIME', 'D1 FEEDBK', 'D1 LEVEL', 'REV InBal', 'REV INPUT', ...DST_TAIL, 'LEZ InBal', 'LEZ LEVEL', 'LEZ SPEED', 'LEZ MOTOR'),
];
/** The display of the QS6, QS7 and QS8 has room for a letter more. */
export const longWords = (options) => options.map(([v, t]) => [v, t.replace('FEEDBK', 'FEEDBAK').replace('BALNCE', 'BALANCE').replace('DIFFS', 'DIFFUS')]);
const balance = (v) => (v < 0 ? `<${pp2(-v)}` : v > 0 ? `${pp2(v)}>` : '<0>');
const balanceParse = (t) => { const m = /(<?)\s*(-?\d+)/.exec(String(t)); return m ? (m[1] && Number(m[2]) > 0 ? -Number(m[2]) : Number(m[2])) : NaN; };
const bal = (help) => ({ ...bip, format: balance, parse: balanceParse, help });
const ms10 = (max) => ({ min: 0, max, format: (v) => `${v * 10} ms`, parse: (t) => Math.round(parseFloat(t) / 10) });
const ms1 = { min: 0, max: 9, format: (v) => `+${v} ms`, parse: (t) => parseFloat(String(t).replace('+', '')) };
const NOPAGE = 'The unit has no page for it';
const horn = { min: -6, max: 6, signed: true, format: (v) => `${v < 0 ? '-' : '+'}${Math.abs(v)} dB` };
// Speed 0 / 1 of the rotating speaker sits in a 7-bit field
const row = (key, label, group, byte, bit, bits, spec, op, when) => ({ key, label, group, bit: at(byte, bit), bits, spec, op, when });
const val = (byte, bit, n) => (d) => getBits(d, FX_AT + at(byte, bit), n);

/** A chorus / flanger / detuner / resonator: a = where its type is; the speed and the rest follow as in send 1. */
function pitch(k, group, [tb, tt], tbits, x, s, { pages = true, resonator = false } = {}) {
  const t = val(tb, tt, tbits), types = tbits === 3 ? TYPES6 : TYPES3;
  const kind = (d) => (resonator ? 'r' : /RESON/.test(types[t(d)]?.[1]) ? 'r' : /DETUN/.test(types[t(d)]?.[1]) ? 'd' : /FLANGE/.test(types[t(d)]?.[1]) ? 'f' : 'c');
  const op = (p, pot) => [s, 0, p, pot], none = pages ? {} : { help: NOPAGE };
  const cf = (d) => kind(d) === 'c' || kind(d) === 'f';
  const r = [];
  if (!resonator) r.push({ ...row(`${k}.type`, 'Type', group, tb, tt, tbits, o(types), op(0, 0)), type: true });
  if (!resonator) {
    r.push(row(`${k}.speed`, 'Speed', group, ...x.speed, 7, { ...amt, ...none }, pages ? op(1, 1) : null, cf));
    r.push(row(`${k}.depth`, 'Depth', group, ...x.depth, 7, { ...amt, ...none }, pages ? op(1, 2) : null, cf));
    r.push(row(`${k}.feedback`, 'Feedback', group, ...x.feedback, 7, { ...amt, ...none }, pages ? op(1, 3) : null, cf));
    r.push({ ...row(`${k}.shape`, 'Shape', group, ...x.shape, 1, o(CHORUS_SHAPES), pages ? op(1, 0) : op(0, 2), (d) => kind(d) === 'c') });
    r.push({ ...row(`${k}.fshape`, 'Shape', group, ...x.shape, 1, o(FLANGE_SHAPES), pages ? op(1, 0) : op(0, 2), (d) => kind(d) === 'f') });
    if (tbits === 3) r.push(row(`${k}.detune`, 'Detune', group, ...x.speed, 8, bip, op(1, 0), (d) => kind(d) === 'd'));
  }
  r.push(row(`${k}.tune`, 'Tune', group, ...x.speed, 6, { min: 0, max: 60 }, resonator ? op(0, 0) : pages ? op(1, 0) : op(0, 2), (d) => kind(d) === 'r'));
  r.push(row(`${k}.decay`, 'Decay', group, ...x.depth, 7, { ...amt, ...(resonator ? {} : none) }, resonator ? op(0, 2) : pages ? op(1, 1) : null, (d) => kind(d) === 'r'));
  r.push(row(`${k}.out`, 'Output', group, ...x.out, 7, amt, x.outOp ?? [s, 5, 0, 0]));
  return r;
}
/** A mono / stereo / ping-pong delay (sends 1 and 2). */
function delay3(k, group, [tb, tt], x, s, input) {
  const t = val(tb, tt, 2), mono = (d) => t(d) === 0, ping = (d) => t(d) === 2, ster = (d) => t(d) === 1, op = (p, pot) => [s, 4, p, pot];
  return [
    { ...row(`${k}.type`, 'Type', group, tb, tt, 2, o(DELAYS), op(0, 0)), type: true },
    ...input,
    row(`${k}.ms10`, 'Time, tens', group, ...x.t10, 7, ms10(79), op(1, 1), mono),
    row(`${k}.pms10`, 'Time, tens', group, ...x.t10, 6, ms10(39), op(1, 1), ping),
    row(`${k}.lms10`, 'Left time, tens', group, ...x.t10, 6, ms10(39), op(1, 1), ster),
    row(`${k}.ms1`, 'Time, ones', group, ...x.t1, 4, ms1, op(1, 2)),
    row(`${k}.rms10`, 'Right time, tens', group, ...x.r10, 6, ms10(39), op(2, 1), ster),
    row(`${k}.rms1`, 'Right time, ones', group, ...x.r1, 4, ms1, op(2, 2), ster),
    row(`${k}.feedback`, 'Feedback', group, ...x.fb, 7, amt, op(1, 3)),
    row(`${k}.rfeedback`, 'Right feedback', group, ...x.rfb, 7, amt, op(2, 3), ster),
    row(`${k}.out`, 'Output', group, ...x.out, 7, amt, x.outOp ?? [s, 5, 0, 1]),
  ];
}
const delay1 = (k, group, x, s, p = 0) => [
  ...(x.input ? [row(`${k}.in`, 'Input', group, ...x.input, 8, bal(x.inputHelp), [s, 4, p, 0])] : []),
  row(`${k}.ms10`, 'Time, tens', group, ...x.t10, 7, ms10(x.max ?? 79), [s, 4, p, 1]),
  row(`${k}.ms1`, 'Time, ones', group, ...x.t1, 4, ms1, [s, 4, p, 2]),
  row(`${k}.feedback`, 'Feedback', group, ...x.fb, 7, amt, [s, 4, p, 3]),
  row(`${k}.out`, 'Output', group, ...x.out, 7, amt, x.outOp ?? [s, 5, 0, 1]),
];
const minus = { ...amt, format: (v) => (v ? `-${pp2(v)}` : '00'), parse: (t) => Math.abs(Number(t)) };
/** The reverb itself: 11 values in a row of places. */
const reverb = (k, group, x, s, outOp) => [
  row(`${k}.type`, 'Type', group, ...x.type, 3, o(REVERBS), [s, 3, 1, 0]),
  row(`${k}.pre10`, 'Predelay, tens', group, ...x.pre10, 5, ms10(29), [s, 3, 1, 1]),
  row(`${k}.pre1`, 'Predelay, ones', group, ...x.pre1, 4, ms1, [s, 3, 1, 2]),
  row(`${k}.premix`, 'Predelay mix', group, ...x.premix, 8, bal('<99: the input only. 99>: the predelay only'), [s, 3, 1, 3]),
  row(`${k}.filter`, 'Input filter', group, ...x.filter, 7, amt, [s, 3, 2, 0]),
  row(`${k}.decay`, 'Decay', group, ...x.decay, 7, amt, [s, 3, 2, 1]),
  row(`${k}.low`, 'Low decay', group, ...x.low, 7, { ...minus, help: 'How much sooner the lows fade' }, [s, 3, 2, 2]),
  row(`${k}.high`, 'High decay', group, ...x.high, 7, { ...minus, help: 'How much sooner the highs fade' }, [s, 3, 2, 3]),
  row(`${k}.density`, 'Density', group, ...x.density, 7, amt, [s, 3, 3, 0]),
  row(`${k}.diffusion`, 'Diffusion', group, ...x.diffusion, 7, amt, [s, 3, 3, 2]),
  row(`${k}.out`, 'Output', group, ...x.out, 7, amt, outOp),
];
const mods = (a, c, n) => [0, 1].flatMap((i) => [
  row(`mod${i + 1}.src`, `Source ${i + 1}`, 'Effect modulation', 0, a[3 * i], 4, o(MOD_IN), [0, 1, i, 0]),
  row(`mod${i + 1}.dst`, `Destination ${i + 1}`, 'Effect modulation', 0, a[3 * i + 1], n, o(DST[c]), [0, 1, i, 1]),
  row(`mod${i + 1}.level`, `Level ${i + 1}`, 'Effect modulation', 0, a[3 * i + 2], 8, bip, [0, 1, i, 2]),
]);
const MODS = [at(58, 6), at(59, 2), at(60, 0), at(61, 0), at(61, 4), at(62, 2)];
const toReverb = (n, a, first = 'the send\'s own pitch or delay') => [
  row(`r${n}.in1`, 'Input 1', `Send ${n} to reverb`, ...a.in1, 1, o(list('PITCHout', 'DELAYout')), [n - 1, 3, 0, 0]),
  row(`r${n}.in2`, 'Input 2', `Send ${n} to reverb`, ...a.in2, 2, o(list('SEND IN', 'PITCHout', 'DELAY IN')), [n - 1, 3, 0, 1]),
  row(`r${n}.bal`, 'Balance', `Send ${n} to reverb`, ...a.bal, 8, bal(`<99: input 1 only (${first}). 99>: input 2 only`), [n - 1, 3, 0, 2]),
  row(`r${n}.level`, 'Level', `Send ${n} to reverb`, ...a.level, 7, amt, [n - 1, 3, 0, 3]),
];
const dIn = (k, group, byte, bit, op, first = 'the send', second = 'the pitch effect') => row(`${k}.in`, 'Input', group, byte, bit, 8, bal(`<99: ${first} only. 99>: ${second} only`), op);
const PITCH1 = { speed: [9, 5], shape: [10, 4], depth: [10, 5], feedback: [11, 4], out: [12, 3] };
const DELAY1 = { t10: [14, 4], t1: [15, 3], r10: [15, 7], r1: [16, 5], fb: [17, 1], rfb: [18, 0], out: [18, 7] };
const REV1 = { type: [19, 6], pre10: [22, 4], pre1: [23, 1], premix: [23, 5], filter: [24, 5], decay: [25, 4], diffusion: [26, 3], density: [27, 2], low: [28, 1], high: [29, 0], out: [29, 7] };
const send1 = () => [
  ...pitch('p1', 'Send 1 pitch', [9, 2], 3, PITCH1, 0),
  ...delay3('d1', 'Send 1 delay', [13, 2], DELAY1, 0, [dIn('d1', 'Send 1 delay', 13, 4, [0, 4, 1, 0])]),
];
const toRev1 = () => toReverb(1, { in1: [20, 2], in2: [20, 3], bal: [20, 5], level: [21, 5] });
const send2 = () => [
  ...pitch('p2', 'Send 2 pitch', [30, 6], 3, { speed: [31, 1], shape: [32, 0], depth: [32, 1], feedback: [33, 0], out: [33, 7] }, 1),
  ...delay3('d2', 'Send 2 delay', [34, 6], { t10: [36, 0], t1: [36, 7], r10: [37, 3], r1: [38, 1], fb: [38, 5], rfb: [39, 4], out: [40, 3] }, 1, [dIn('d2', 'Send 2 delay', 35, 0, [1, 4, 1, 0])]),
  ...toReverb(2, { in1: [41, 2], in2: [41, 3], bal: [41, 5], level: [42, 5] }),
];
const send34 = (resonator) => [
  ...pitch('p3', 'Send 3 pitch', [43, 4], 2, { speed: [43, 6], shape: [44, 5], depth: [44, 6], feedback: [45, 5], out: [46, 4] }, 2, { pages: false, resonator }),
  ...delay1('d3', 'Send 3 delay', { input: [47, 3], inputHelp: '<99: the send only. 99>: the pitch effect only', t10: [48, 3], t1: [49, 2], fb: [49, 6], out: [50, 5] }, 2),
  ...toReverb(3, { in1: [51, 4], in2: [51, 5], bal: [51, 7], level: [52, 7] }),
  ...delay1('d4', 'Send 4 delay', { t10: [53, 6], t1: [54, 5], fb: [55, 1], out: [56, 0], outOp: [3, 5, 0, 0] }, 3),
  row('r4.bal', 'Balance', 'Send 4 to reverb', 56, 7, 8, bal('<99: the send only. 99>: the delay only'), [3, 3, 0, 0]),
  row('r4.level', 'Level', 'Send 4 to reverb', 57, 7, 7, amt, [3, 3, 0, 2]),
];
const eq = (p) => [
  row('eq.lo', 'Low frequency', 'EQ', 43, 6, 3, o(LOW_HZ), [0, 6, p, 0]),
  row('eq.logain', 'Low gain', 'EQ', 44, 6, 4, { min: 0, max: 12, format: (v) => `+${v} dB` }, [0, 6, p, 1]),
  row('eq.hi', 'High frequency', 'EQ', 45, 5, 3, o(HIGH_HZ), [0, 6, p, 2]),
  row('eq.higain', 'High gain', 'EQ', 46, 4, 4, { min: 0, max: 9, format: (v) => `+${v} dB` }, [0, 6, p, 3]),
];
const SENDS = ['SEND 1', 'SEND 2', 'SEND 3', 'SEND 4'];
export const FX_ROWS = [
  [...send1(), ...toRev1(), ...reverb('rev', 'Reverb', REV1, 0, [0, 5, 0, 2]), ...send2(), ...send34(false), ...mods(MODS, 0, 6)],
  [
    ...delay1('d1', 'Send 1 delay', { t10: [9, 2], t1: [10, 1], fb: [10, 5], out: [11, 4], max: 119, outOp: [0, 5, 0, 0] }, 0),
    { ...row('p1.type', 'Type', 'Send 1 pitch', 13, 2, 1, o(list('MN CHORUS', 'ST CHORUS')), [0, 0, 0, 0]), type: true },
    row('p1.in', 'Input from delay', 'Send 1 pitch', 12, 3, 7, amt, [0, 0, 0, 2]),
    row('p1.speed', 'Speed', 'Send 1 pitch', 13, 3, 7, amt, [0, 0, 1, 1]),
    row('p1.shape', 'Shape', 'Send 1 pitch', 14, 2, 1, o(CHORUS_SHAPES), [0, 0, 1, 0]),
    row('p1.depth', 'Depth', 'Send 1 pitch', 14, 3, 7, amt, [0, 0, 1, 2]),
    row('p1.out', 'Output', 'Send 1 pitch', 15, 2, 7, amt, [0, 5, 0, 1]),
    row('rev.in1', 'Input from chorus', 'Reverb 1', 16, 5, 7, amt, [0, 3, 0, 0]),
    row('rev.in2', 'Input from send 2', 'Reverb 1', 25, 6, 7, amt, [1, 3, 0, 0]),
    ...reverb('rev', 'Reverb 1', { type: [16, 1], pre10: [17, 4], pre1: [18, 1], premix: [18, 5], filter: [19, 5], decay: [20, 4], diffusion: [21, 3], density: [22, 2], low: [23, 1], high: [24, 0], out: [24, 7] }, 0, [0, 5, 0, 2]),
    row('p3.speed', 'Speed', 'Send 3 chorus', 26, 5, 7, amt, [2, 0, 0, 1]),
    row('p3.shape', 'Shape', 'Send 3 chorus', 27, 4, 1, o(CHORUS_SHAPES), [2, 0, 0, 0]),
    row('p3.depth', 'Depth', 'Send 3 chorus', 27, 5, 7, amt, [2, 0, 0, 2]),
    row('rev3.in1', 'Input from chorus', 'Reverb 2', 29, 0, 7, amt, [2, 3, 0, 0]),
    row('rev3.in2', 'Input from send 4', 'Reverb 2', 38, 1, 7, amt, [3, 3, 0, 0]),
    ...reverb('rev3', 'Reverb 2', { type: [28, 4], pre10: [29, 7], pre1: [30, 4], premix: [31, 0], filter: [32, 0], decay: [32, 7], diffusion: [33, 6], density: [34, 5], low: [35, 4], high: [36, 3], out: [37, 2] }, 2, [2, 5, 0, 0]),
    ...mods([at(39, 0), at(39, 4), at(40, 2), at(41, 2), at(41, 6), at(42, 4)], 1, 5),
  ],
  [
    row('lez.motor', 'Motor', 'Send 1 rotary speaker', 10, 4, 1, o(OFF_ON), [0, 0, 0, 0]),
    row('lez.speed', 'Speed', 'Send 1 rotary speaker', 9, 5, 7, o(list('SLOW', 'FAST')), [0, 0, 0, 1]),
    row('lez.horn', 'Horn level', 'Send 1 rotary speaker', 10, 5, 7, horn, [0, 0, 0, 2]),
    row('lez.out', 'Output', 'Send 1 rotary speaker', 12, 3, 7, amt, [0, 5, 0, 0]),
    ...delay1('d1', 'Send 1 delay', { input: [13, 4], inputHelp: '<99: the send only. 99>: the rotary speaker only', t10: [14, 4], t1: [15, 3], fb: [17, 1], out: [18, 7] }, 0),
    ...toRev1(), ...reverb('rev', 'Reverb', REV1, 0, [0, 5, 0, 2]), ...send2(), ...send34(true), ...mods(MODS, 2, 6),
  ],
  [...send1(), ...toRev1(), ...reverb('rev', 'Reverb', REV1, 0, [0, 5, 0, 2]), ...send2(), ...eq(0), ...mods(MODS, 3, 6)],
  [
    row('od.type', 'Type', 'Overdrive', 44, 5, 1, o(list('SOFT', 'HARD')), [0, 6, 0, 0]),
    row('od.thresh', 'Threshold', 'Overdrive', 49, 6, 7, amt, [0, 6, 0, 2]),
    row('od.bright', 'Brightness', 'Overdrive', 48, 3, 7, amt, [0, 6, 1, 0]),
    row('od.bal', 'Mix', 'Overdrive', 47, 3, 8, bal('<99: clean only. 99>: overdriven only'), [0, 6, 1, 2]),
    row('od.out', 'Output', 'Overdrive', 31, 1, 7, amt, [0, 5, 0, 0]),
    ...pitch('p1', 'Pitch effect', [9, 2], 2, { ...PITCH1, outOp: [0, 5, 0, 2] }, 0, { pages: true }),
    row('p1.in2', 'Input 2', 'Pitch effect', 20, 3, 2, o(list(...SENDS)), [0, 0, 0, 1]),
    row('p1.bal', 'Input', 'Pitch effect', 35, 0, 8, bal('<99: the overdrive only. 99>: input 2 only'), [0, 0, 0, 2]),
    ...delay3('d1', 'Delay', [13, 2], { ...DELAY1, outOp: [0, 5, 0, 3] }, 0, [
      row('d1.in2', 'Input 2', 'Delay', 36, 0, 3, o(list(...SENDS, 'OVERDRIV', 'PITCH IN')), [0, 4, 0, 1]),
      dIn('d1', 'Delay', 13, 4, [0, 4, 0, 2], 'the pitch effect', 'input 2'),
    ]),
    row('r1.in1', 'Input 1', 'Reverb', 20, 2, 1, o(list('PITCHout', 'DELAYout')), [0, 3, 0, 0]),
    row('r1.in2', 'Input 2', 'Reverb', 30, 6, 3, o(list(...SENDS, 'OVERDRIV', 'DELAY IN')), [0, 3, 0, 1]),
    row('r1.bal', 'Input', 'Reverb', 20, 5, 8, bal('<99: input 1 only. 99>: input 2 only'), [0, 3, 0, 2]),
    row('r1.level', 'Input level', 'Reverb', 21, 5, 7, amt, [0, 3, 0, 3]),
    ...reverb('rev', 'Reverb', REV1, 0, [0, 5, 1, 0]),
    row('lez.in1', 'Input 1', 'Rotary speaker', 41, 3, 1, o(list('REVERB', 'DELAY')), [0, 0, 2, 0]),
    row('lez.in2', 'Input 2', 'Rotary speaker', 40, 3, 4, o(list(...SENDS, 'OVERDRIV', 'PITCH IN', 'PITCHout', 'DELAY IN', 'REVRB IN')), [0, 0, 2, 1]),
    row('lez.bal', 'Input', 'Rotary speaker', 41, 5, 8, bal('<99: input 1 only. 99>: input 2 only'), [0, 0, 2, 2]),
    row('lez.motor', 'Motor', 'Rotary speaker', 41, 2, 1, o(OFF_ON), [0, 0, 3, 0]),
    row('lez.speed', 'Speed', 'Rotary speaker', 38, 5, 1, o(list('SLOW', 'FAST')), [0, 0, 3, 1]),
    row('lez.horn', 'Horn level', 'Rotary speaker', 39, 4, 7, horn, [0, 0, 3, 2]),
    row('lez.out', 'Output', 'Rotary speaker', 32, 1, 7, amt, [0, 5, 1, 2]),
    ...eq(2), ...mods(MODS, 4, 5),
  ],
];
