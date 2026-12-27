// Roland FANTOM-6 / 7 / 8: what its memory has beyond the FANTOM-0's (roland-fantom-0-data.js). Addresses: Roland's MIDI
// Implementation 1.00. Names, value texts, ranges and first values: the parameter table of the unit's own program (version 3.02),
// which is not encrypted; tools/roland/fantom/fan6.mjs compares this file with both. docs/devices/roland-fantom-6.md.
// A row: [offset, nibbles, stored - shown, name, text, lowest, highest, first value].

import { FANTOM_0 } from './roland-fantom-0-data.js';

const text = (struct, name) => FANTOM_0[struct][1].find((r) => r[3] === name)[4];
const PEDAL = text('System Control', 'Pedal 1 Assign');
const SWITCH = text('System Control', 'S1 Sw Assign');
const CV = ['NOTE', ...Array.from({ length: 96 }, (_, i) => i).filter((n) => n && n !== 32).map((n) => `CC${String(n).padStart(2, '0')}`), 'BEND', 'AFT', 'VELO'].join('|');
const ZONE = '1|2|3|4|5|6|7|8|9|10|11|12|13|14|15|16|OFF';
const SOURCE = 'SYS|SCENE'; const OCTAVE = 'C0|C1|C2|C3|C4'; const SW = 'OFF|ON'; const AMOUNT = 'OFF|PRESET|USER';

/** The block of the FANTOM-0 without the rows at `gone` and with these rows in place of, or beside, its own. */
function changed(struct, rows, gone = []) {
  const [size, old] = FANTOM_0[struct];
  const now = new Map(old.filter((r) => !gone.includes(r[0])).map((r) => [r[0], r]));
  for (const r of rows) now.set(r[0], r);
  return [size, [...now.values()].sort((a, b) => a[0] - b[0])];
}
const pedal3 = (o) => [[o, 1, 0, 'Pedal 3 Assign', PEDAL, 0, 114, 97], [o + 1, 1, 0, 'Pedal 3 Range Min', null, 0, 127, 0], [o + 2, 1, 0, 'Pedal 3 Range Max', null, 0, 127, 127]];
const s3 = (o) => [[o, 1, 0, 'S3 Sw Assign', SWITCH, 0, 127, 0], [o + 1, 1, 0, 'S3 Sw Mode', 'MOMENTARY|LATCH', 0, 1, 0]];
const cv = (n, o) => [[o, 1, 0, `CV/Gate ${n} Assign Source`, SOURCE, 0, 1, 0], [o + 1, 1, 0, `CV/Gate ${n} Control Zone`, ZONE, 0, 16, 0], [o + 2, 1, 0, `CV ${n} Assign`, CV, 0, 97, 0], [o + 3, 1, 0, `CV ${n} Reference Note`, OCTAVE, 0, 4, 2],
  [o + 4, 1, 64, `CV ${n} Scale`, null, -63, 63, 0], [o + 5, 1, 64, `CV ${n} Fine Tune for 0V`, null, -50, 50, 0]];
const pair = (o, n, name, hi, first, t = null) => [1, 2].map((i) => [o + (i - 1) * n, n, 0, `Analog Filter ${name} ${i}`, t, 0, hi, first]);

const { 'VTW Tone Common': _a, 'VTW Tone Modify': _b, 'Model Tone Com': _c, ...common } = FANTOM_0; // not in this unit's document
export const FANTOM_6 = {
  ...common,
  'System Common': changed('System Common', [], [8]),
  'System Control': changed('System Control', [[10, 1, 0, 'Pedal 3 Polarity', 'STANDARD|REVERSE', 0, 1, 0], ...pedal3(18), ...s3(112), [120, 1, 0, 'S1-S3 Assign Source', SOURCE, 0, 1, 1], [126, 1, 0, 'Hi-Res Velocity Out', SW, 0, 1, 0],
    [127, 1, 0, 'Aftertouch Sens', null, 0, 127, 100], ...cv(1, 177), ...cv(2, 184), [191, 1, 0, 'Gate 2 Port Mode', 'GATE2|CV3', 0, 1, 0], [192, 1, 0, 'CV 3 Assign', CV, 0, 97, 0]], [125]),
  'Scene Common': changed('Scene Common', [[48, 1, 0, 'IFX1 Output Assign', 'MAIN|SUB1|SUB2|AFX', 0, 3, 0], [50, 1, 0, 'IFX2 Output Assign', 'MAIN|SUB1|SUB2|AFX', 0, 3, 0], [53, 1, 0, 'Chorus Output Assign', 'MAIN|SUB1|SUB2', 0, 2, 0],
    [54, 1, 0, 'Reverb Output Assign', 'MAIN|SUB1|SUB2', 0, 2, 0], [130, 4, 0, 'Selected Zone', null, 0, 65535, 0]]),
  'Scene Zone': changed('Scene Zone', [[37, 1, 0, 'Zone Output Assign', 'MAIN|IFX1|IFX2|SUB1|SUB2|AFX', 0, 5, 0]]),
  'Zone Control': changed('Zone Control', [[18, 1, 0, 'Control Pedal 3', SW, 0, 1, 1], [48, 1, 0, 'Control S3', SW, 0, 1, 1]]),
  'Scene Controller': changed('Scene Controller', [[0, 1, 0, 'Zone1-8/Zone9-16 Select', '1-8|9-16', 0, 1, 0], ...pedal3(10), ...s3(104), [119, 1, 0, 'Arpeggio Key Trigger', SW, 0, 1, 0],
    [228, 1, 0, 'CV/Gate 1 Control Zone', ZONE, 0, 16, 0], [229, 1, 0, 'CV 1 Assign', CV, 0, 97, 0], [230, 1, 0, 'CV/Gate 2 Control Zone', ZONE, 0, 16, 0], [231, 1, 0, 'CV 2 Assign', CV, 0, 97, 0], [232, 1, 0, 'CV 3 Assign', CV, 0, 97, 0]]),
  'Analog Filter': [40, [[1, 1, 0, 'Analog Filter Amp Sw', SW, 0, 1, 0], [2, 1, 0, 'Analog Filter Drive Sw', SW, 0, 1, 0], [3, 1, 0, 'Analog Filter Type', 'OFF|LPF1|LPF2|LPF3|HPF|BPF', 0, 5, 0],
    ...pair(4, 4, 'Cutoff', 1023, 1023), ...pair(12, 4, 'Resonance', 1023, 0), ...pair(20, 1, 'Drive Depth', 127, 0), ...pair(22, 1, 'Level', 127, 100), ...pair(24, 1, 'Pan', 127, 64, 'L64~63R'),
    ...pair(26, 1, 'Send Level', 127, 45), ...pair(28, 1, 'Chorus Send', 127, 0), ...pair(30, 1, 'Reverb Send', 127, 0), ...pair(32, 1, 'Return Sw', 1, 1, SW), [34, 1, 0, 'Analog Filter Noise Suppressor Sw', SW, 0, 1, 1]]],
  'V-Piano Tone Common': [24, [[16, 1, 0, 'Level', null, 0, 127, 100], [20, 1, 0, 'Original Preset Number', null, 0, 31, 0], [21, 1, 0, 'Tuning Type', AMOUNT, 0, 2, 2], [22, 1, 0, 'Level Type', AMOUNT, 0, 2, 2], [23, 1, 0, 'Character Type', AMOUNT, 0, 2, 2]]],
  'Piano Designer Basic': [13, [[0, 1, 0, 'Instruments Number', null, 0, 18, 0], [1, 1, 0, 'Lid', null, 0, 6, 4], [2, 1, 0, 'String Resonance', null, 0, 10, 5], [3, 1, 0, 'Damper Resonance', null, 0, 10, 4], [4, 1, 64, 'Hammer Noise', null, -2, 2, 0],
    [5, 1, 0, 'Duplex Scale', null, 0, 10, 5], [6, 1, 0, 'Key Off Resonance', null, 0, 10, 5], [7, 1, 0, 'Cabinet Resonance', null, 0, 10, 4], [8, 1, 0, 'Sound Board Resonator', null, 0, 4, 0], [9, 1, 0, 'Damper Noise', null, 0, 10, 4],
    [10, 1, 0, 'Key Off Noise', 'OFF|1|2|3|4|5|6|7|8|9|10', 0, 10, 0]]],
};
/** The preset V-Piano tones in the order of the bank. */
export const VPIANO_TONES = 'Stage Grand|Deep Concert|Eastcoast Studio|Contemp Concerto|Symphony Hall|Bold Beauty|Aco Grand1|Aco Grand2|Aco Grand3|Aco Grand4|Aco Grand5|Aco Grand6|Aco Grand7|Aco Grand8|Aco Grand9|Aco Grand10';
/** Their Original Preset Numbers (from 0), from the program's own list; 31 has a name there, but no place in the bank. */
const ORIGINAL = [19, 20, 21, 22, 23, 24, 0, 1, 2, 3, 25, 26, 27, 28, 29, 30];
export const VPIANO_ORIGINALS = [...VPIANO_TONES.split('|').map((n, i) => [ORIGINAL[i], n]), [31, 'at Stage']];
