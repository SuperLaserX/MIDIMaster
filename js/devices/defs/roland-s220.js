// Roland S-220 (1987, OS 1.04): the S-10 in a rack with more settings: two sets of points a sample, MULTI and MONO modes,
// pressure, key ranges and separate outputs. Read from its ROM and checked by running it; the messages, the sample dump and
// the demo unit are in roland-s10-common.js; docs/devices/roland-s220.md.
//
//   00 bb 38-3B   the four settings of a sample that the S-10 does not have   00 08 00-34   performance, 53 values
//   00 09 0n      the banks in place n (RQ1 size 1)   00 10 01, 03-06   arpeggio, assign modes, play mode, status line
//   sample dump: the S-10's three blocks, then 01 08 28 (216 values: 100 bytes and more of its performance memory)
import { makeDef, initPerf, points2, setPoints2, reach, amount, onOff, point, NOTES, COUNT, NOT, PLAY, PERF_PARAMS } from './roland-s10-common.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), plus = (v) => (v > 0 ? `+${v}` : String(v));
const { KEYS, GATES } = NOTES;
const bits = (at, bit, mask = 1) => ({ get: (d) => (d[at] >> bit) & mask, set: (d, v) => { d[at] = (d[at] & ~(mask << bit)) | ((v & mask) << bit); } });

// ------------------------------------------------------------------ a sample's settings
const VSW = [0, 15, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115];
const G1 = 'First points', G2 = 'Second points';
const pt = (key, label, help) => ({ ...point(key, label, help), group: G1 });
const pt2 = (key, label, at, name, help) => ({ group: G2, key, label, offset: at, size: 1, min: 0, max: 131071, control: 'number', input: 'number', generator: false, help, get: (d) => points2(d)[name], set: (d, v) => { setPoints2(d, { ...points2(d), [name]: v }, name); }, dynamic: (d) => { const p = points2(d), r = reach(d, name, p); return name === 'end' ? { ...r, min: Math.max(r.min, p.start + 4) } : r; } });
const signed = (group, offset, key, label, help) => ({ group, key, label, offset, size: 1, min: 14, max: 114, format: (v) => plus(v - 64), help });
const env = (key, offset, label, help) => amount('Envelope', offset, key, label, help);
export const WAVE_PARAMS = [
  { group: 'Loop', key: 'type', label: 'Loop', offset: 0x0d, size: 1, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', get: (d) => (d[13] ^ (d[13] >> 1)) & 1, set: (d, v) => { const g = d[13] & 2; d[13] = g | ((g >> 1) ^ (v & 1)); }, help: 'OFF: the sample plays once. OFF silences the last 4 words of the bank, for good when it is changed here' },
  { group: 'Loop', key: 'scan', label: 'Scan mode', offset: 0x0c, size: 1, options: [[0, 'FWD'], [1, 'ALT'], [2, 'BWD']], help: 'Forward, alternating or backward' },
  { group: 'Loop', key: 'set', label: 'Address group', offset: 0x0d, size: 1, options: [[0, '1'], [1, '2']], get: (d) => (d[13] >> 1) & 1, set: (d, v) => { const on = (d[13] ^ (d[13] >> 1)) & 1; d[13] = (v & 1) << 1 | ((v & 1) ^ on); }, help: 'Which points play: the first or the second set' },
  { group: 'Loop', key: 'vsw', label: 'Address V-SW', offset: 0x3b, size: 1, options: VSW.map((v, i) => [i, i ? String(v) : 'OFF']), help: 'From this velocity the other set of points plays' },
  pt('start', 'Start 1', 'ST1: the word the sound starts at. With ABCD, a point cannot cross the middle of the sample over MIDI: do that on the unit'),
  pt('end', 'End 1', 'EN1: the last word of the sound and of its loop'), pt('loop', 'Loop length 1', 'LP1: counted back from End, at least 4 words'),
  signed(G1, 11, 'loopTune', 'Loop tune 1', 'The pitch while the sample loops'),
  { group: G2, key: 'start2', label: 'Start 2', offset: 0x3a, size: 1, options: [[0, 'As Start 1'], [1, '0']], generator: false, help: 'ST2: the second set starts where the first does, or at the start of the bank', get: (d) => d[0x3a], set: (d, v) => { d[0x3a] = v & 1; setPoints2(d, points2(d), 'loop'); } },
  pt2('autoEnd', 'End 2', 0x1d, 'end', 'EN2'), pt2('autoLoop', 'Loop length 2', 0x22, 'loop', 'LP2: counted back from End 2, at least 4 words'),
  signed(G2, 0x39, 'loopTune2', 'Loop tune 2', 'The pitch while the second loop plays'),
  { group: 'Pitch', key: 'key', label: 'Recording key', offset: 9, size: 1, options: KEYS, control: 'list', generator: false, help: 'The key that plays the sample at its own pitch' },
  signed('Pitch', 10, 'tune', 'Bank tune', '-50 to +50'),
  { group: 'Pitch', key: 'clock', label: 'Sample clock', offset: 0x38, size: 1, options: [[0, '30 KHz'], [1, '15 KHz']], generator: false, help: 'The rate it was sampled at. Another rate changes its pitch by an octave' },
  onOff('Pitch', 0x27, 'follow', 'Key follow', 'OFF: every key plays the same pitch'), onOff('Pitch', 0x28, 'bend', 'Pitch bend'), onOff('Pitch', 0x29, 'vibrato', 'Vibrato'),
  ...[1, 2, 3].flatMap((i) => [env(`rate${i}`, 0x29 + 2 * i, `Rate ${i}`, '127 is the fastest'), env(`level${i}`, 0x2a + 2 * i, `Level ${i}`)]), env('rate4', 0x31, 'Rate 4', 'After the key is let go'),
  amount('Velocity', 0x2a, 'velEnv', 'Env V-Sens', 'How much velocity changes the envelope'), amount('Velocity', 0x32, 'dyn', 'Dyn Sens', 'How much velocity changes the level'),
  amount('Auto bend', 0x33, 'abRate', 'Rate'), amount('Auto bend', 0x34, 'abDepth', 'Depth', 'The pitch slides to the note from this far'),
  ...[1, 2, 3].map((i) => ({ group: 'Split', key: `split${i}`, label: `Split ${i}`, offset: 0x34 + i, size: 1, options: KEYS, control: 'list', generator: false, help: ['The first key of the second bank in A/B, C/D, AB/CD and A/B/C/D', 'The first key of the third bank in A/B/C/D', 'The first key of the fourth bank in A/B/C/D'][i - 1] })),
];

// ------------------------------------------------------------------ performance: 53 values, then what is not at 00 08 xx
const COUNTED = 53, AT = { play: 53, arp: 54, poly: 55, mono: 56, mode: 57, line: 58 };
const from10 = (key, more = {}) => ({ ...PERF_PARAMS.find((p) => p.key === key), ...more }), num = (group, key, label, offset, help, more = {}) => ({ group, key, label, offset, size: 1, min: 0, max: 127, ...(help ? { help } : {}), ...more });
const pick = (group, key, label, offset, options, help, more = {}) => ({ group, key, label, offset, size: 1, options, ...(help ? { help } : {}), ...more });
const PARTS = range(4, (i) => i + 1), MODES = [[0, 'Normal'], [1, 'MULTI-1: A, B, C, D'], [2, 'MULTI-2: A, B, C, D'], [3, 'MULTI-3: A, B, C/D'], [4, 'MULTI-4: A/B, C/D'], [5, 'MULTI-5: AB, CD'], [6, 'MONO']];
const ASSIGN = [[0, 'Mode-1'], [1, 'Mode-2']];
export const S220_PERF_PARAMS = [
  pick('Sound', 'play', 'Plays', AT.play, [[NOT, 'As on the unit'], ...PLAY.map((t, i) => [i, `${i + 1} ${t}`])], 'The banks and how they play together: sent as a program change. It ends MULTI and MONO. The unit does not tell which is on', { control: 'list' }),
  pick('Sound', 'mode', 'Play mode', AT.mode, MODES, 'MULTI: up to 4 parts, each on its own MIDI channel. Voices: MULTI-1 4 each; MULTI-2 2, 2, 6, 6; MULTI-3 4, 4, 8; MULTI-4 and 5 8 each. Normal goes back to one structure'),
  pick('Sound', 'poly', 'Poly key assign', AT.poly, ASSIGN, 'How keys take voices'), pick('Sound', 'mono', 'MONO key assign', AT.mono, ASSIGN, 'How keys take voices in MONO'),
  from10('keyOffset', { group: 'Delay', help: 'Of the delayed sound, in semitones' }),
  from10('velMix', { group: 'Velocity', label: 'Mix threshold', help: 'The velocity from which the second sound comes in' }), num('Velocity', 'mixLevel', 'Mix level', 0x1b, 'The level of the second sound'),
  from10('velSwitch', { group: 'Velocity', label: 'Switch threshold' }),
  from10('detMode', { group: 'Detune', label: 'Range V-Sens', options: [[0, 'OFF'], [1, 'ON']], control: 'switch', help: 'Velocity sets the detune' }), from10('detune', { group: 'Detune' }), num('Detune', 'detPress', 'Press Sens', 0x1a, 'How much key pressure changes the detune'),
  from10('abendDest', { group: 'Detune', label: 'Auto bend goes to' }), from10('bendDest', { group: 'Detune', label: 'Bend goes to' }),
  from10('time', { group: 'Delay' }), from10('level', { group: 'Delay' }), num('Delay', 'delThresh', 'V-Sens threshold', 0x1c, 'The delayed sound needs this velocity'), onOff('Delay', 0x34, 'delRepeat', 'Repeat', 'Delay Mode Repeat'),
  from10('vibRate'), from10('mVib', { label: 'Manual depth', help: 'Depth with the modulation lever' }), num('Vibrato', 'vibPress', 'Press Sens', 0x19, 'Depth with key pressure'), from10('dVib', { label: 'Delay depth', help: 'Depth of the vibrato that comes in by itself' }), from10('dVibDelay', { label: 'Delay time', help: 'How long after a key it comes in' }),
  from10('bendMode', { group: 'Vibrato', label: 'Bend mode' }),
  pick('Arpeggio', 'arp', 'Arpeggio', AT.arp, [[0, 'OFF'], [1, 'ON']], '', { control: 'switch' }),
  from10('arpSync', { help: 'Set BOTH on the unit: MIDI cannot set it' }), ...['arpRate', 'arpMode'].map((k) => from10(k)), from10('arpRange', { options: [[0, '1 oct'], [1, '2 oct'], [2, '3 oct']] }), from10('repeat', { options: COUNT(15) }), from10('decay'),
  num('Levels', 'volPress', 'Volume press', 0x1d, 'How much key pressure changes the volume'), num('Levels', 'balPress', 'Balance press', 0x1e, 'How much key pressure changes the balance', { format: (v) => plus(v - 64) }),
  pick('Levels', 'vca', 'VCA control', 0x32, [[0, 'Normal'], [1, 'Auto Pan']]), pick('Levels', 'pan', 'Auto pan mode', 0x33, [[0, 'L --> R'], [1, 'L <-- R'], [2, 'L <-> R']]),
  ...[['Detune', 0], ['Delay', 1], ['Dual tone', 2], ['Velocity mix', 3]].map(([t, b]) => pick('Separate outputs', `sep${b}`, t, 0x31, [[0, 'OFF'], [1, 'ON']], 'The two sounds leave by different outputs. MULTI and MONO always do', { control: 'switch', ...bits(0x31, b) })),
  ...[['Highest key', 'kHi', 0x23], ['Lowest key', 'kLo', 0x24]].map(([l, k, o]) => pick('Key range', k, l, o, KEYS, 'Notes outside do not play', { control: 'list' })),
  ...PARTS.flatMap((n) => [
    pick(`Part ${n}`, `ch${n}`, 'Channel offset', 0x2c + n, range(16, (i) => [i, `+${i}`]), 'Added to the basic MIDI channel, in MULTI', { control: 'list' }),
    pick(`Part ${n}`, `hi${n}`, 'Highest key', 0x23 + 2 * n, KEYS, '', { control: 'list' }), pick(`Part ${n}`, `lo${n}`, 'Lowest key', 0x24 + 2 * n, KEYS, '', { control: 'list' }),
    num(`Part ${n}`, `press${n}`, 'Volume press', 0x1e + n, 'How much key pressure changes the volume of this part'),
  ]),
  from10('gateTime', { help: 'How long a note of the trigger input sounds' }), ...PARTS.map((n) => from10(`gate${n}`, { options: GATES() })),
  pick('Display', 'line', 'Status line', AT.line, [[0, 'S.Structur'], [1, 'Tmp. Block'], [2, 'Wave Bank'], [3, 'Output']], 'What the first line of the display shows'),
];
export function initPerf2() { // as after its own Initialize
  const d = new Uint8Array(59); d.set(initPerf().subarray(0, 25)); d.set([0, 64, 127, 0, 64, 64, 64, 64, 64, 64, ...Array(5).fill([0x67, 0x18]).flat(), 0, 1, 2, 3, 15, 0, 0, 0], 25);
  d[AT.play] = NOT; return d;
}
export const S220_PERF = { params: S220_PERF_PARAMS, size: 59, init: initPerf2, count: COUNTED, play: AT.play, mode: AT.mode, outs: { [AT.arp]: 1, [AT.poly]: 3, [AT.mono]: 4, [AT.mode]: 5, [AT.line]: 6 }, tells: true };

export default makeDef({
  id: 'roland-s220', model: 'S-220', keyboard: false, auto2: true, params: WAVE_PARAMS, perf: S220_PERF,
  more: {
    // Its program throws away what comes too soon after these: the common key range (up to 8 ms), the play mode.
    gapAfter: (b) => (b[0] === 0xf0 && b[4] === 0x12 && b[5] === 0 ? (b[6] === 8 && (b[7] === 0x23 || b[7] === 0x24) ? 20 : b[6] === 16 && b[7] === 5 ? 50 : 0) : 0),
    coverage: 'Edits every sound setting the S-220 takes over MIDI: its samples\' two sets of points, pitch, envelope and splits, the performance settings, MULTI and MONO. Reads and sends the samples of its four banks, WAV files too. Checked with its own program in an emulator, not on hardware.',
    unitSetup: [
      { name: 'EXCLUSIVE', value: 'ON', required: true, need: 'all editing: it is OFF as delivered.', where: 'MIDI pages: MIDI:COMMON, EXCLUSIVE', more: 'The editor finds the MIDI channel by itself.' },
      { name: 'PGM CHANGE', value: 'ON', need: 'Plays on the Performance page.', where: 'MIDI pages: MIDI:COMMON, PGM CHANGE', more: 'OFF as delivered. A program change selects banks and how they play together, not a stored sound.' },
    ],
    midiNotes: ['Notes, velocity, pressure, pitch bend, modulation, hold. Controller 7 is the volume, controller 8 the balance. Program change 1-123 selects the banks and how they play together.', 'The basic channel, what it receives, MIDI MODE, CH RANGE, CTRL CH and the master tune are set on the unit only.'],
  },
});
