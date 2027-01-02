// Boss SL-2: the blocks of a pattern and of the system settings, from the address map of BOSS TONE STUDIO for SL-2 (docs/devices/boss-sl2.md).
// A row: [offset in its block, bytes, lowest, highest, first value, name, list or format, card, when]. A list with * in the document has
// its texts from other Boss units: TONE STUDIO gives only numbers for it.

const HZ = '20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz|12.5kHz';
const NOTES = 'BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16';
export const LISTS = [
  'OFF|ON', 'OFF|PITCH|FLANGER|PHASER|SWEEP|FILTER|RING', '8|12|16|24', 'THRU|BAND1|BAND2|BAND3|BAND4|BAND5|BAND6',
  `${Array.from({ length: 30 }, (_, i) => `P${i + 1}`).join('|')}|${Array.from({ length: 20 }, (_, i) => `H${i + 1}`).join('|')}|USER`,
  '1:1|1.2:1|1.4:1|1.6:1|1.8:1|2:1|2.3:1|2.6:1|3:1|3.5:1|4:1|5:1|6:1|8:1|10:1|12:1|20:1|INF:1', 'Mode 0|Mode 1|Mode 2|Mode 3',
  '100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz', '4STAGE|8STAGE|12STAGE|BiPHASE',
  `{0~100}|${NOTES}`, `OFF|{0~100}|${NOTES}`, 'FLAT|55Hz|110Hz|165Hz|200Hz|280Hz|340Hz|400Hz|500Hz|630Hz|800Hz', 'MONO|STEREO', 'STEREO|PAN L/R',
  HZ, '0.5|1|2|4|8|16', `FLAT|${HZ}`, `${HZ}|FLAT`, 'Beat 0|Beat 1',
  'FIXED|EFX/DIR|RANDOM|PING-PONG|AUTO|3D CROSS|3D ROTATION', 'MOMENTARY / TAP|TAP TEMPO|MOMENTARY', 'DUTY|ATTACK|TEMPO|BALANCE|OUTPUT LEVEL', '1|2|3|4|5|6|7|8|9|10|ALL',
];
const [ONOFF, FXTYPE, STEPS, BAND, PATTERN, RATIO, DIVIDE, CUTOFF, PHASER, RATE, STEPRATE, LOCUT, OUTMODE, MIXMODE, FREQ, Q, LOWCUT, HIGHCUT, BEAT, OUTPUT, CTL, EXP, CHANNEL] = LISTS.map((_, i) => i);
export const FMTS = [['', '+', '', -50, 1], ['', '+', ' dB', -20, 1], ['', '+', '', -12, 1]];
/** The lists by name. */
export const L = { ONOFF, FXTYPE, STEPS, BAND, PATTERN, RATIO, DIVIDE, CUTOFF, PHASER, RATE, STEPRATE, LOCUT, OUTMODE, MIXMODE, FREQ, Q, LOWCUT, HIGHCUT, BEAT, OUTPUT, CTL, EXP, CHANNEL };
const PLUS50 = 'f0', DB = 'f1', SEMI = 'f2', level = (at, name, def, card) => [at, 1, 0, 100, def, name, null, card], on = (card, def = 0) => [0, 1, 0, 1, def, 'On', ONOFF, card];
/** A list of 1 byte. */
const pick = (at, name, list, def, card) => [at, 1, 0, LISTS[list].split('|').reduce((n, t) => n + (/^\{0~100\}$/.test(t) ? 101 : 1), 0) - 1, def, name, list, card];

export const STEP_LANES = [[4, 'length', 50], [28, 'level', 100], [52, 'band', 0, BAND], [76, 'effect', 50], [100, 'pitch', 12, SEMI]];
const slicer = (card) => [
  [1, 1, 0, 1, 1, 'On', ONOFF, card], pick(0, 'Pattern', PATTERN, 50, card), pick(2, 'Effect type', FXTYPE, 0, card), pick(3, 'Number of steps', STEPS, 2, card),
  ...STEP_LANES.flatMap(([at, lane, def, spec = null]) => Array.from({ length: 24 }, (_, i) => [at + i, 1, 0, spec === BAND ? 6 : spec === SEMI ? 24 : 100, def, `Step ${i + 1} ${lane}`, spec, `${card} steps`])),
];
const phaser = (c) => [on(c), pick(1, 'Type', PHASER, 0, c), pick(2, 'Rate', RATE, 70, c), level(3, 'Depth', 50, c), level(4, 'Resonance', 0, c), level(5, 'Manual', 55, c), pick(6, 'Step rate', STEPRATE, 0, c), [7, 1, 0, 23, 0, 'Start phase', null, c], level(8, 'Effect level', 100, c), level(9, 'Direct mix', 0, c)];
const flanger = (c) => [on(c), pick(1, 'Rate', RATE, 25, c), level(2, 'Depth', 50, c), level(3, 'Resonance', 80, c), level(4, 'Manual', 75, c), pick(5, 'Step rate', STEPRATE, 0, c), [6, 1, 0, 23, 0, 'Start phase', null, c], level(7, 'Separation', 0, c), pick(8, 'Low cut', LOCUT, 0, c), level(9, 'Effect level', 100, c), level(10, 'Direct mix', 0, c)];
const tremolo = (c) => [on(c), level(1, 'Wave shape', 100, c), pick(2, 'Rate', RATE, 85, c), [3, 1, 0, 23, 0, 'Start phase', null, c], level(4, 'Depth', 50, c), level(5, 'Level', 50, c)];
const overtone = (c) => [on(c), level(1, 'Lower level', 50, c), level(2, 'Upper level', 50, c), level(3, 'Unison level', 50, c), level(4, 'Direct level', 100, c), level(5, 'Detune', 35, c), [6, 1, 0, 100, 50, 'Low', PLUS50, c], [7, 1, 0, 100, 50, 'High', PLUS50, c], pick(8, 'Output mode', OUTMODE, 1, c)];
const db = (at, name, c) => [at, 1, 0, 40, 20, name, DB, c];

/** The blocks of a pattern: [name in TONE STUDIO and its files, address in the pattern, bytes, section, rows]. */
export const PATTERN_BLOCKS = [
  ['COM', [0, 0, 0], 16, null, []], ['SLICER(1)', [0, 0x10, 0], 124, 'slicer1', slicer('Slicer 1')], ['SLICER(2)', [0, 0x20, 0], 124, 'slicer2', slicer('Slicer 2')],
  ['COMP', [0, 0x30, 0], 7, 'tone', [on('Compressor'), level(1, 'Sustain', 50, 'Compressor'), level(2, 'Attack', 50, 'Compressor'), level(3, 'Level', 60, 'Compressor'), [4, 1, 0, 100, 50, 'Tone', PLUS50, 'Compressor'], pick(5, 'Ratio', RATIO, 12, 'Compressor'), level(6, 'Direct mix', 0, 'Compressor')]],
  ['DIVIDER', [0, 0x40, 0], 2, 'mixer', [pick(0, 'Mode', DIVIDE, 1, 'Divider'), pick(1, 'Cutoff', CUTOFF, 9, 'Divider')]],
  ['PHASER(1)', [0, 0x50, 0], 10, 'mod', phaser('Phaser 1')], ['PHASER(2)', [0, 0x60, 0], 10, 'mod', phaser('Phaser 2')],
  ['FLANGER(1)', [0, 0x70, 0], 11, 'mod', flanger('Flanger 1')], ['FLANGER(2)', [1, 0, 0], 11, 'mod', flanger('Flanger 2')],
  ['TREMOLO(1)', [1, 0x10, 0], 6, 'trem', tremolo('Tremolo 1')], ['TREMOLO(2)', [1, 0x20, 0], 6, 'trem', tremolo('Tremolo 2')],
  ['OVERTONE(1)', [1, 0x30, 0], 9, 'trem', overtone('Overtone 1')], ['OVERTONE(2)', [1, 0x40, 0], 9, 'trem', overtone('Overtone 2')],
  ['MIXER', [1, 0x50, 0], 5, 'mixer', [pick(0, 'Mode', MIXMODE, 0, 'Mixer'), [1, 1, 0, 1, 1, 'A on', ONOFF, 'Mixer'], level(2, 'A level', 100, 'Mixer'), [3, 1, 0, 1, 0, 'B on', ONOFF, 'Mixer'], level(4, 'B level', 100, 'Mixer')]],
  ['NS', [1, 0x60, 0], 3, 'tone', [on('Noise suppressor'), level(1, 'Threshold', 30, 'Noise suppressor'), level(2, 'Release', 30, 'Noise suppressor')]],
  ['PEQ', [1, 0x70, 0], 12, 'tone', [on('EQ'), pick(10, 'Low cut', LOWCUT, 0, 'EQ'), db(1, 'Low gain', 'EQ'), pick(4, 'Low-mid frequency', FREQ, 14, 'EQ'), pick(5, 'Low-mid Q', Q, 1, 'EQ'), db(6, 'Low-mid gain', 'EQ'), pick(7, 'High-mid frequency', FREQ, 23, 'EQ'), pick(8, 'High-mid Q', Q, 1, 'EQ'), db(9, 'High-mid gain', 'EQ'), db(2, 'High gain', 'EQ'), pick(11, 'High cut', HIGHCUT, 29, 'EQ'), db(3, 'Level', 'EQ')]],
  ['BEAT', [2, 0, 0], 2, 'mixer', [[0, 2, 0, 1, 1, 'Beat', BEAT, 'Beat']]],
];

const PEDAL = 'Expression pedal', end = (at, name, fn, def) => [at, 1, 0, 127, def, name, null, PEDAL, [[7, fn]]];
export const SYSTEM_SIZE = 25;
export const SYSTEM = [
  [0, 4, 400, 3000, 1200, 'Tempo (BPM)', 'b', 'Play'], [4, 1, 0, 127, 63, 'Output level', null, 'Play'], [5, 1, 0, 6, 0, 'Output mode', OUTPUT, 'Play'],
  [6, 1, 0, 2, 0, 'Footswitch does', CTL, 'Pedals and MIDI'], [8, 1, 0, 10, 10, 'MIDI receive channel', CHANNEL, 'Pedals and MIDI'],
  [7, 1, 0, 4, 2, 'Pedal moves', EXP, PEDAL], ...['DUTY', 'ATTACK', null, 'BALANCE', 'OUTPUT LEVEL'].flatMap((t, fn) => (t ? [end([9, 11, 0, 13, 15][fn], 'Heel down', fn, 0), end([10, 12, 0, 14, 16][fn], 'Toe down', fn, 127)] : [[17, 4, 400, 3000, 400, 'Heel down', 'b', PEDAL, [[7, 2]]], [21, 4, 400, 3000, 3000, 'Toe down', 'b', PEDAL, [[7, 2]]]])),
];
export const TYPES = ['SINGLE', 'SINGLE', 'DUAL', 'DUAL', 'TREMOLO', 'HARMONIC', 'SFX', 'SFX'];
