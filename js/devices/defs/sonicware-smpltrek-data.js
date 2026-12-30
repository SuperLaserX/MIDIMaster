// Sonicware SmplTrek: its effects as its EFFECTS screens name them: [name, [parameter 1 to 4]]. A parameter is [name] with 0 to 127,
// [name, 'centre'] with -63 to 63, or [name, [[lowest value, text], ...]]; null: this type has no such parameter. Read from the screens of
// its system 3.2 in an emulator, for every controller value. docs/devices/sonicware-smpltrek.md.
const SYNC = [[0, 'OFF'], [10, '1/1'], [20, '1/2'], [30, '1/4.'], [40, '1/4'], [50, '1/8.'], [60, '1/2T'], [70, '1/8'], [80, '1/16.'], [90, '1/4T'], [100, '1/16'], [110, '1/32']];

export const INSERT = [
  ['CHORUS', [['RATE'], ['DEPTH'], ['MIX'], null]],
  ['FLANGER', [['RATE'], ['DEPTH'], ['FEEDBK'], ['MIX']]],
  ['PHASER', [['RATE'], ['STAGE', [[0, '4'], [63, '8']]], ['MIX'], ['INVERT', [[0, 'OFF'], [64, 'ON']]]]],
  ['DELAY', [['TIME'], ['FEEDBK'], ['BPM SYN', SYNC], ['BALANCE']]],
  ['ANLG DLY', [['TIME'], ['FEEDBK'], ['BPM SYN', SYNC], ['MIX']]],
  ['VIBRATO', [['RATE'], ['DEPTH'], ['BPM SYN', SYNC], null]],
  ['AUTO WAH', [['FILTER TYPE', [[0, 'LPF'], [32, 'HPF'], [64, 'BPF'], [96, 'BRF']]], ['SENS'], ['DEPTH'], ['Q']]],
  ['TREMOLO', [['RATE'], ['DEPTH'], ['BPM SYN', SYNC], null]],
  ['RING MOD', [['MOD TYP', [[0, 'SINE'], [21, 'SQUARE'], [42, 'TRIANGLE'], [63, 'SAW'], [84, 'REV.SAW'], [105, 'RANDOM']]], ['RATE'], ['DEPTH'], ['MIX']]],
  ['CRUSHER', [['SAMPLE RATE'], ['CUTOFF'], ['BALANCE'], null]],
  ['AUTO PAN', [['MOD TYP', [[0, 'SINE'], [16, 'SQUARE'], [32, 'TRIANGLE'], [48, 'SAW'], [64, 'REV.SAW'], [80, 'RANDOM'], [96, 'LOG'], [112, 'REV.LOG']]], ['RATE'], ['BPM SYN', SYNC], ['DEPTH']]],
  ['ISOLATOR', [['FREQ'], ['BALANCE'], null, null]],
  ['TILT EQ', [['FREQ'], ['BALANCE'], null, null]],
  ['STMP COMP', [['SENS'], ['ATTACK'], ['LEVEL'], null]],
  ['RACK COMP', [['ATTACK'], ['RELEASE'], ['RATIO'], ['COMP']]],
  ['CLEAN AMP', [['GAIN'], ['TONE'], ['LEVEL'], null]],
  ['CRNCH AMP', [['GAIN'], ['TONE'], ['LEVEL'], null]],
  ['ROCK AMP', [['GAIN'], ['TONE'], ['LEVEL'], null]],
  ['METAL AMP', [['GAIN'], ['TONE'], ['LEVEL'], null]],
  ['BASS AMP', [['GAIN'], ['TONE'], ['LEVEL'], null]],
];
export const SEND = [
  ['SEND DLY', [['TIME'], ['BPM SYNC', SYNC], ['FEEDBACK'], ['MIX']]],
  ['PINGPONG', [['TIME'], ['BPM SYNC', SYNC], ['FEEDBACK'], ['MIX']]],
  ['RVS DLY', [['TIME'], ['BPM SYNC', SYNC], ['FEEDBACK'], ['MIX']]],
  ['TAPE ECHO', [['TIME'], ['BPM SYNC', SYNC], ['FEEDBACK'], ['MIX']]],
  ['ROOM', [['MIX'], null, null, null]],
  ['PLATE', [['MIX'], null, null, null]],
  ['HALL', [['MIX'], null, null, null]],
  ['ARENA', [['MIX'], null, null, null]],
  ['TUNNEL', [['MIX'], null, null, null]],
  ['INFINITY', [['MIX'], null, null, null]],
  ['SC COMP', [['THRESHOLD'], ['RATIO'], ['ATTACK'], ['RELEASE']]],
];
export const MASTER = [
  ['VINYL', [['FLUTTER'], ['BAND WIDTH'], ['NOISE'], ['PRE GAIN']]],
  ['CASSETTE', [['FLUTTER'], ['CUTOFF'], ['NOISE'], ['PRE GAIN']]],
  ['M.B.COMP', [['BAND1'], ['BAND2'], ['BAND3'], ['LEVEL']]],
  ['EQ&LIMIT', [['BAND1', 'centre'], ['BAND2', 'centre'], ['BAND3', 'centre'], ['LIMITER']]],
  ['MAXIMIZER', [['THRESHOLD'], null, null, null]],
];
