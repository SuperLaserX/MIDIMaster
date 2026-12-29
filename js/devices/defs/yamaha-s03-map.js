// Yamaha S03: the blocks of its own SysEx (model 6C), tables 2-1 to 2-12 of its Data List (docs/devices/yamaha-s03.md).
// A row: [offset, value layout (yamaha-motif-format.js), least, most, start value, label, group, value text, more]; no label: not used or shown otherwise.
const M = 64, range = (n) => Array.from({ length: n }, (_, i) => i);
const name = (from, text) => [...text.padEnd(8)].map((c, i) => [from + i, 0, 32, 127, c.charCodeAt(0)]);
const offset = (at, label, group) => [at, 0, 0, 127, M, label, group, '64'], amount = (at, def, label, group, ...more) => [at, 0, 0, 127, def, label, group, ...more];
const sw = (at, def, label, group) => [at, 0, 0, 1, def, label, group, 'on'];

const system = [
  [0, 0, 0, 96, 1, 'Mod wheel sends', 'Controllers', 'sends'], [1, 0, 0, 96, 11, 'Foot controller sends', 'Controllers', 'sends'], [2, 0, 0, 97, 64, 'Footswitch sends', 'Controllers', 'foot'], [3, 0, 0, 1, 1, 'Controllers on a new voice', 'Controllers', 'reset'],
  sw(4, 1, 'Local control', 'MIDI'), [5, 0, 0, 16, 16, 'Receive channel', 'MIDI', 'omni', { help: 'For Voice mode; the parts of a Multi have their own.' }], [6, 0, 0, 15, 0, 'Transmit channel', 'MIDI', 'channel'],
  sw(7, 1, 'Receive program change', 'MIDI'), sw(8, 1, 'Receive bank select', 'MIDI'), sw(9, 1, 'Send program change', 'MIDI'), sw(10, 1, 'Send bank select', 'MIDI'),
  [11, 0, 61, 67, M, 'Octave', 'Keyboard', '64'], [12, 0, 53, 75, M, 'Transpose', 'Keyboard', '64'], [13, 0, 0, 5, 3, 'Velocity curve', 'Keyboard', 'curve'], [14, 0, 0, 127, 0, 'Fixed velocity', 'Keyboard', 'offOr'],
  sw(15, 0, 'Effect bypass', 'Voice mode'), [16, 0, 0, 95, 16, 'AC1 controller', 'Voice mode', 'cc'], [17, 0, 0, 7, 0, 'Thru port', 'MIDI', 'one'], [18, 4, 0, 0x7ff, 0x400, 'Master tune', 'Tuning', 'tuning'],
];

// ------------------------------------------------------------------ normal voices
/** Four break points and their offsets. */
const scaling = (flag, bp, ofs, group) => [
  [flag, 0, 0, 1, 0, 'Scaling by', group, 'scaling', { flag: true }], ...[24, 48, 96, 108].map((v, i) => [bp + i, 0, 0, 127, v, `Break point ${i + 1}`, group, 'note', { point: flag }]), ...range(4).map((i) => [ofs + 2 * i, 1, 0, 255, 0, `Offset ${i + 1}`, group, null, { point: flag, twos: true }]),
];
const seven = (at, label, group) => [at, 0, 57, 71, M, label, group, '64'], fifteen = (at, label, group) => [at, 0, 0, 15, 0, label, group], rate = (at, def, label, group, max = 127) => [at, 0, 0, max, def, label, group];
const pitchLevel = (at, label) => [at, 1, 8192 - 2400, 8192 + 2400, 8192, label, 'Pitch EG', 'cents'], filterLevel = (at, label) => [at, 1, 8192 - 2047, 8192 + 2047, 8192, label, 'Filter EG', 'around'];
const element = [
  [0, 1, 0, 255, 127, 'Level', 'Element'], [2, 1, 0, 452, 29, 'Wave', 'Element', null, { wave: true }], amount(4, M, 'Pan', 'Element', 'panScale'),
  ...scaling(5, 6, 0xa, 'Level scaling'),
  [0x12, 0, 0, 127, 0, 'Note limit low', 'Limits', 'note', { always: true }], [0x13, 0, 0, 127, 127, 'Note limit high', 'Limits', 'note', { always: true }], [0x14, 0, 1, 127, 1, 'Velocity limit low', 'Limits', null, { always: true }], [0x15, 0, 1, 127, 127, 'Velocity limit high', 'Limits', null, { always: true }],
  [0x16, 0, 1, 127, M, 'Note shift', 'Pitch', '64', { always: true }], [0x17, 0, 1, 127, M, 'Detune', 'Pitch', '64'], [0x18, 0, 0, 5, 0, 'Pitch scaling', 'Pitch', 'pitchScale', { always: true }], [0x19, 0, 0, 127, 60, 'Pitch scaling center', 'Pitch', 'note', { always: true }],
  [0x1a, 0, 0, 2, 1, 'Wave', 'LFO', 'lfoWave'], sw(0x1b, 1, 'Restart with each key', 'LFO'), rate(0x1c, 31, 'Speed', 'LFO', 63), amount(0x1d, 0, 'Pitch delay', 'LFO'), amount(0x1e, 0, 'Pitch fade-in', 'LFO'), amount(0x1f, 0, 'Pitch depth', 'LFO'), amount(0x20, 0, 'Filter depth', 'LFO'), amount(0x21, 0, 'Amplitude depth', 'LFO'),
  seven(0x22, 'Velocity to level', 'Pitch EG'), seven(0x23, 'Velocity to rates', 'Pitch EG'), seven(0x24, 'Rate scaling', 'Pitch EG'), [0x25, 0, 0, 127, 60, 'Rate scaling center', 'Pitch EG', 'note'],
  rate(0x26, 0, 'Attack rate', 'Pitch EG', 63), rate(0x27, 0, 'Decay 1 rate', 'Pitch EG', 63), rate(0x28, 0, 'Decay 2 rate', 'Pitch EG', 63), rate(0x29, 0, 'Release rate', 'Pitch EG', 63),
  pitchLevel(0x2a, 'Initial level'), pitchLevel(0x2c, 'Attack level'), pitchLevel(0x2e, 'Decay 1 level'), pitchLevel(0x30, 'Sustain level'), pitchLevel(0x32, 'Release level'),
  [0x34, 1, 0, 2047, 2047, 'Cutoff', 'Filter'], rate(0x36, 6, 'Resonance', 'Filter', 63), ...scaling(0x37, 0x38, 0x3c, 'Filter scaling'), fifteen(0x44, 'Scaling sensitivity', 'Filter scaling'), fifteen(0x45, 'Velocity to cutoff', 'Filter'),
  rate(0x46, 0, 'Hold rate', 'Filter EG'), rate(0x47, 0, 'Attack rate', 'Filter EG'), rate(0x48, 0, 'Decay 1 rate', 'Filter EG'), rate(0x49, 0, 'Decay 2 rate', 'Filter EG'), rate(0x4a, 0, 'Release rate', 'Filter EG'),
  filterLevel(0x4b, 'Initial level'), filterLevel(0x4d, 'Attack level'), filterLevel(0x4f, 'Decay 1 level'), filterLevel(0x51, 'Sustain level'), filterLevel(0x53, 'Release level'),
  fifteen(0x55, 'Rate scaling', 'Filter EG'), fifteen(0x56, 'Velocity to levels', 'Filter EG'), fifteen(0x57, 'Velocity to resonance', 'Filter'), seven(0x58, 'Velocity to attack rate', 'Filter EG'), seven(0x59, 'Velocity to other rates', 'Filter EG'),
  fifteen(0x5a, 'Key on delay', 'Element'), rate(0x5b, 127, 'Attack rate', 'Amplitude EG'), rate(0x5c, 0, 'Decay 1 rate', 'Amplitude EG'), rate(0x5d, 0, 'Decay 2 rate', 'Amplitude EG'), [0x5e, 0, 0, 127, 0], rate(0x5f, 0x50, 'Release rate', 'Amplitude EG'),
  ...[[0x60, 'Initial level'], [0x62, 'Decay 1 level'], [0x64, 'Sustain level']].map(([at, l]) => [at, 1, 0, 255, 0, l, 'Amplitude EG', null, { down: 255 }]),
  fifteen(0x66, 'Scaling sensitivity', 'Level scaling'), fifteen(0x67, 'Rate scaling', 'Amplitude EG'), fifteen(0x68, 'Velocity to level', 'Amplitude EG'), fifteen(0x69, 'Velocity to attack rate', 'Amplitude EG'),
];
/** Numbers of tables in the unit's memory: no list of them is published. */
const TABLES = [['Level scaling', 0x60], ['Pan scaling', 5], ['Tuning curve', 0xffff], ['Cutoff scaling', 0xffff], ['Cutoff velocity curve', 1], ['Filter EG rate scaling', 7], ['Filter EG depth velocity curve', 1], ['Resonance velocity curve', 2], ['Filter EG rate velocity', 3], ['Level scaling of the amplitude EG', 0x60], ['Amplitude EG rate scaling', 7], ['Amplitude EG level velocity', 1], ['Amplitude EG rate velocity', 1]];
const option = TABLES.map(([label, def], i) => [4 * i, 4, 0, 0xffff, def, label, 'Table numbers', null, { number: true }]);
const EQ2 = [0x1c, 0x40, 0x2e, 0x40, 0, 0x7f];
const common = [
  [0, 1, 0, 255, 0, 'Level', 'Voice', null, { down: 127 }], [2, 0, 0, 15, 1, 'Elements', 'Voice', null, { elements: true }], ...name(3, 'Init Vce'), [11, 0, 0, 16, 0, 'Category', 'Voice', 'category'],
];
const common2 = [
  [0, 1, 0, 0x3fff, 0x4d << 7, 'Variation type', 'Variation effect', null, { type: true }], ...EQ2.map((v, i) => [2 + 2 * i, 1, 0, 0x3fff, v, `Parameter ${i < 5 ? i + 1 : 10}`, 'Variation effect', null, { fx: i < 5 ? i : 9 }]),
  offset(0xe, 'Mod wheel to the effect', 'Variation effect'), offset(0xf, 'AC1 to the effect', 'Variation effect'), amount(0x10, 0, 'Chorus to reverb', 'Reverb and chorus'), [0x11, 0, 0, 1, 1, 'Mode', 'Voice', 'mono'], amount(0x12, 127, 'Volume', 'Voice'), amount(0x13, M, 'Velocity depth', 'Voice'), amount(0x14, M, 'Velocity offset', 'Voice'),
  amount(0x15, 0, 'Chorus send', 'Reverb and chorus'), amount(0x16, 40, 'Reverb send', 'Reverb and chorus'), offset(0x17, 'Filter', 'Mod wheel'), amount(0x18, 10, 'Pitch modulation', 'Mod wheel'), amount(0x19, 0, 'Filter modulation', 'Mod wheel'), amount(0x1a, 0, 'Amplitude modulation', 'Mod wheel'),
  [0x1b, 0, 40, 88, 66, 'Pitch bend range', 'Pitch', '64'], offset(0x1c, 'Filter', 'AC1'), amount(0x1d, 0, 'Filter modulation', 'AC1'), amount(0x1e, 0, 'Amplitude modulation', 'AC1'), sw(0x1f, 0, 'Portamento', 'Pitch'), amount(0x20, 0, 'Portamento time', 'Pitch'),
];

// ------------------------------------------------------------------ drum voices
const drumCommon = [...name(0, 'Init Kit'), [8, 0, 0, 16, 0, 'Category', 'Drum voice', 'category'], [9, 0, 0, 19, 0, 'Sounds of', 'Drum voice', 'kit', { kit: true }]];
const drumKey = [
  offset(0, 'Pitch coarse', 'Key'), offset(1, 'Pitch fine', 'Key'), amount(2, 100, 'Level', 'Key'), amount(3, 0, 'Alternate group', 'Key', 'offOr'), amount(4, M, 'Pan', 'Key', 'panRandom'), amount(5, 127, 'Reverb send', 'Key'), amount(6, 127, 'Chorus send', 'Key'), [7, 0, 0, 127, 127],
  [8, 0, 0, 1, 0, 'Key assign', 'Key', 'assign'], sw(9, 0, 'Receive note off', 'Key'), sw(10, 1, 'Receive note on', 'Key'), amount(11, 127, 'Cutoff', 'Key'), amount(12, 16, 'Resonance', 'Key'), amount(13, 127, 'EG attack rate', 'Key'), amount(14, M, 'EG decay 1 rate', 'Key'), amount(15, M, 'EG decay 2 rate', 'Key'),
];

// ------------------------------------------------------------------ multis: the edit buffer takes blocks only, so its changes go as XG messages
const HALL = [18, 10, 8, 13, 49, 0, 0, 0, 0, 0], CHORUS = [6, 54, 77, 106, 0, 28, 64, 46, 64, 64], DELAY = [3333, 1667, 5000, 5000, 74, 100, 10, 0, 0, 32], param = (slot, at, i, def, type = 0) => [at, type, 0, type ? 0x3fff : 127, def, `Parameter ${i + 1}`, slot, null, { fx: i }];
const level = (at, def, label, group) => [at, 0, 0, 127, def, label, group, 'level96'], pan = (at, group) => [at, 0, 1, 127, M, 'Pan', group, 'pan'];
const type = (def, slot) => [0, 1, 0, 0x3fff, def, `${slot} type`, slot, null, { type: true }];
const reverb = [type(1 << 7, 'Reverb'), ...HALL.map((v, i) => param('Reverb', 2 + i, i, v)), level(12, M, 'Return', 'Reverb'), pan(13, 'Reverb'), ...[0, 4, 50, 8, 64, 0].map((v, i) => param('Reverb', 14 + i, 10 + i, v))];
const chorus = [type(65 << 7, 'Chorus'), ...CHORUS.map((v, i) => param('Chorus', 2 + i, i, v)), level(12, M, 'Return', 'Chorus'), pan(13, 'Chorus'), level(14, 0, 'To reverb', 'Chorus'), ...[46, 64, 10, 0, 0, 0].map((v, i) => param('Chorus', 15 + i, 10 + i, v))];
const variation = [
  type(5 << 7, 'Variation'), ...DELAY.map((v, i) => param('Variation', 2 + 2 * i, i, v, 1)), level(0x16, M, 'Return', 'Variation'), pan(0x17, 'Variation'), level(0x18, 0, 'To reverb', 'Variation'), level(0x19, 0, 'To chorus', 'Variation'),
  [0x1a, 0, 0, 1, 0, 'Connection', 'Variation', 'connection', { connection: true }], [0x1b, 0, 0, 127, 127, 'Part', 'Variation', 'fxPart'], offset(0x1c, 'Mod wheel depth', 'Variation'), [0x1d, 0, 0, 127, M], [0x1e, 0, 0, 127, M], offset(0x1f, 'AC1 depth', 'Variation'), [0x20, 0, 0, 127, M],
  ...[0, 60, 28, 64, 46, 64].map((v, i) => param('Variation', 0x21 + i, 10 + i, v)),
];
const part = [
  [0, 1, 0, 0x3fff, 0, 'Bank', 'Voice', null, { bank: true }], amount(2, 0, 'Program', 'Voice', null, { program: true }), [3, 0, 0, 127, 0, 'Receive channel', 'Voice', 'receive'], [4, 0, 0, 1, 1, 'Mode', 'Voice', 'mono'], [5, 0, 0, 3, 0, 'Part mode', 'Voice', 'partMode', { mode: true }],
  [6, 0, 40, 88, M, 'Note shift', 'Pitch', '64'], [7, 3, 0, 255, 128, 'Detune', 'Pitch', 'detune'], amount(9, 100, 'Volume', 'Output'), amount(10, M, 'Velocity depth', 'Velocity and range'), amount(11, M, 'Velocity offset', 'Velocity and range'), amount(12, M, 'Pan', 'Output', 'panRandom'),
  amount(13, 0, 'Note limit low', 'Velocity and range', 'note'), amount(14, 127, 'Note limit high', 'Velocity and range', 'note'), amount(15, 0, 'Chorus send', 'Output'), amount(16, 40, 'Reverb send', 'Output'), amount(17, 0, 'Variation send', 'Output'),
  offset(18, 'Rate', 'Vibrato'), offset(19, 'Depth', 'Vibrato'), offset(20, 'Delay', 'Vibrato'), offset(21, 'Cutoff', 'Filter and EG'), offset(22, 'Resonance', 'Filter and EG'), offset(23, 'EG attack time', 'Filter and EG'), offset(24, 'EG decay time', 'Filter and EG'), offset(25, 'EG release time', 'Filter and EG'),
  [26, 0, 0, 127, M, 'Filter', 'Mod wheel', 'cents150'], amount(27, 10, 'Pitch modulation', 'Mod wheel'), amount(28, 0, 'Filter modulation', 'Mod wheel'), amount(29, 0, 'Amplitude modulation', 'Mod wheel'), [30, 0, 40, 88, 66, 'Pitch bend range', 'Pitch', '64'],
  [31, 0, 0, 95, 16, 'Controller', 'AC1', 'cc'], [32, 0, 0, 127, M, 'Filter', 'AC1', 'cents150'], amount(33, 0, 'Filter modulation', 'AC1'), amount(34, 0, 'Amplitude modulation', 'AC1'), sw(35, 0, 'Portamento', 'Pitch'), amount(36, 0, 'Portamento time', 'Pitch'),
  offset(37, 'Initial level', 'Pitch EG'), offset(38, 'Attack time', 'Pitch EG'), offset(39, 'Release level', 'Pitch EG'), offset(40, 'Release time', 'Pitch EG'), [41, 0, 1, 127, 1, 'Velocity limit low', 'Velocity and range'], [42, 0, 1, 127, 127, 'Velocity limit high', 'Velocity and range'],
];
const multi = [...name(0, 'Init Mlt'), [8, 0, 0, 16, 0, 'Category', 'Multi', 'category'], amount(9, 127, 'Volume', 'Multi'), [10, 0, 40, 88, M, 'Transpose', 'Multi', '64']];

/** address: [how many, bytes, rows]. The Data List counts the chorus and variation blocks (53, 103) from 30 01 00: they are 21 and 39 bytes long. */
const ALL = {
  '000000': [1, 22, system], 300000: [1, 11, multi], 300100: [1, 20, reverb], 300120: [1, 21, chorus], 300140: [1, 39, variation], 310000: [16, 43, part],
  400000: [1, 12, common], 400010: [1, 33, common2], 410000: [4, 106, element], 420000: [4, 52, option], 460000: [1, 10, drumCommon], '470d00': [79, 16, drumKey],
};
export const S03_BLOCKS = Object.fromEntries(Object.entries(ALL).map(([k, [n, len, rows]]) => [k, [n, len, [...rows].sort((a, b) => a[0] - b[0])]]));
export const S03_LABELS = Object.fromEntries(Object.entries(S03_BLOCKS).map(([k, [, , rows]]) => [k, Object.fromEntries(rows.filter((r) => r[5]).map((r) => [r[0].toString(16), [r[5], r[6], { ...(r[7] ? { f: r[7] } : {}), ...r[8] }]]))]));

/** Where a setting of a Multi lies in XG: [address of the first byte] by block and offset; null: only in the Multi itself (name, category). */
const PART_XG = [1, 2, 3, 4, 5, 7, 8, 9, 0xa, 0xb, 0xc, 0xd, 0xe, 0xf, 0x10, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1e, 0x20, 0x21, 0x22, 0x23, 0x59, 0x5b, 0x5e, 0x5f, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6e];
export function xgPlace(block, off) {
  if (block.base === '310000') return [8, block.i, PART_XG[off]];
  if (block.base === '300000') return off === 9 ? [0, 0, 4] : off === 10 ? [0, 0, 6] : null;
  if (block.base === '300100') return [2, 1, off < 14 ? off : off + 2];
  if (block.base === '300120') return [2, 1, off < 15 ? 0x20 + off : 0x21 + off];
  if (block.base === '300140') return [2, 1, off < 0x21 ? 0x40 + off : 0x4f + off];
  return null;
}
