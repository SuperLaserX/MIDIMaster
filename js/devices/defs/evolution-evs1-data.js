// Evolution EVS-1: its waves, its 28 algorithms and the numbers its envelopes run by (docs/devices/evolution-evs1.md).
// The unit writes no names on its three digits. What each byte does, and which oscillator feeds which, is read from OS 1.4
// (its algorithm records and the sound chip's programs in them); the wave names are the printed ones of 1990.

export const WAVES = ['Sine', 'Triangle', 'Square', 'Square smoothed', 'Square with resonance', 'Sawtooth', 'Sawtooth with resonance', 'Bassy',
  'Brass', 'Wind 2', 'Vocal aah', 'Vocal ooh', 'Smooth text', 'Chimes', 'Glass', 'Marimba attack', 'Piano rough', 'Piano B', 'Church organ',
  'Wind sustain', 'Bass sustain', 'Bowed', 'Smooth string', 'Noise 3', 'Noise 4', 'Hard clip', 'Soft clip', 'Smooth brass 1', 'Smooth brass 2',
  'Smooth bass', 'Whistle', 'Smooth sawtooth'];

/** The preset sounds, 20 to 97: the unit sends names only with whole sounds. */
export const PRESET_NAMES = ['Reedy', 'SynthHorns', 'SawString', 'BloozyBox', 'Swishy', 'WireGuitar', 'Low Bass', 'SynthEdge', 'Afro', 'SoftChimes',
  'MetalBrass', 'Brassoo', 'WarmStrng2', 'Keyboardo', 'Analogue 3', 'SynHarpsi', 'BoomBass', 'MetalKeys', 'SweepSynth', 'BellOrgan', 'PanFlute',
  'BrassPad', 'Pythagorus', 'Bass n Pno', 'PipePuipe', 'Sunbrero', 'Bass', 'SynthModWh', 'Chapel', 'MalletBrth', 'BassyBrass', 'Trumpet',
  'Bach to me', 'Prunklett', 'Hefern', 'Clavrozog', 'Elec Bass', 'Greenbar', 'VocalStrng', 'Cajoladox', 'Chattring', 'KindaBell', 'OrchString',
  'ShowOff', 'StabAnalog', 'Shorty', 'ZingBass', 'Pixie', 'HeySpike', 'WarmStrng3', 'SynBrass3', 'Marimba', 'League 1', 'Funshious', 'Wibble',
  'Swamp', 'HouseBass', 'Pretty', 'Ostende', 'HarpSitar', 'Plinkety', 'EinStein', 'DistGuitar', 'Dissonant', 'Harpsichod', 'Chime Pno', 'Pad Bass',
  'TightBass', 'Guitar', 'Swellbells', 'Analogue', 'SoftPad', 'CoolSound', 'Falling', 'Orbital', 'Orchestral', 'Synth1992', 'ChorStrPad'];

/** What an envelope adds each tick (1/256 of a level step), by rate; a tick is 14.3 ms. */
export const RATE_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 13, 16, 18, 21, 24, 28, 32, 36, 41, 46, 52, 59, 66, 74, 83, 92, 103, 114, 126, 139, 153,
  169, 185, 203, 223, 244, 266, 290, 316, 343, 372, 404, 437, 473, 511, 551, 594, 640, 689, 740, 794, 852, 913, 977, 1045, 1117, 1193, 1273, 1357,
  1445, 1538, 1636, 1739, 1847, 1961, 2080, 2205, 2336, 2472, 2616, 2766, 2923, 3087, 3258, 3437, 3624, 3819, 4023, 4235, 4456, 4686, 4926, 5176,
  5435, 5705, 5986, 6278, 6582, 6897, 7224, 7564, 7916, 8282, 8661, 9054, 9462, 9884, 10321, 10774, 11242, 11727, 12229, 12748, 13284, 13839,
  14412, 15005, 15617, 16248, 16901, 17574, 18269, 18986, 19725, 20488, 21274, 22085, 22920, 23781, 24667, 25580, 26521, 27489, 28485, 29510,
  30565, 31650, 32767];
export const TICK = 0.0143;

// ------------------------------------------------------------------ algorithms
// params: up to ten, in the order of the sound's bytes and of the destination numbers: [kind, label]
//   P pitch, W width (set like a pitch), L level, V wave, F filter cutoff
// ops: [id, label, column, row] (row 0 at the bottom); links: [from, to, how]; outs: what is heard
const P = (n) => ['P', `Osc ${n} pitch`], L = (n) => ['L', `Osc ${n} level`], V = (n) => ['V', `Osc ${n} wave`], W = (n) => ['W', `Osc ${n} width`];
const FOUR = [P(1), P(2), P(3), P(4), L(1), L(2), L(3), L(4)];
const op = (n, col, row) => [n, String(n), col, row];
const SHAPES = {
  stack: (a, b, c) => ({ ops: [op(1, 0, 0), op(2, 0, 1), op(3, 0, 2), op(4, 0, 3)], links: [[4, 3, a], [3, 2, b], [2, 1, c]], outs: [1] }),
  fork: (a, c) => ({ ops: [op(1, 0.5, 0), op(2, 0.5, 1), op(3, 0, 2), op(4, 1, 2)], links: [[3, 2, a], [4, 2, a], [2, 1, c]], outs: [1] }),
  pairs: (a, b) => ({ ops: [op(1, 0, 0), op(2, 0, 1), op(3, 1, 0), op(4, 1, 1)], links: [[4, 3, a], [2, 1, b]], outs: [1, 3] }),
  branch: (a, b) => ({ ops: [op(1, 0, 0), op(2, 1, 0), op(3, 2, 0), op(4, 1.5, 1)], links: [[4, 3, a], [4, 2, b]], outs: [1, 2, 3] }),
  row: (n) => ({ ops: Array.from({ length: n }, (_, i) => op(i + 1, i, 0)), links: [], outs: Array.from({ length: n }, (_, i) => i + 1) }),
};
const four = (name, shape) => ({ name, params: FOUR, ...shape });
const THREE = [P(1), P(2), P(3), L(1), L(2), L(3), V(1), V(2), V(3)];
const pair3 = (how) => ({ ops: [op(1, 0, 0), op(2, 0, 1), op(3, 1, 0)], links: [[2, 1, how]], outs: [1, 3] });
const shaped = (how) => ({
  params: [P(1), P(2), L(1), L(2), ['L', 'Shaper output'], ['L', 'Shaper input'], ['V', 'Shaper wave']],
  ops: [op(1, 0, 1), op(2, 0, 2), ['S', 'Shaper', 1.3, 0]], links: [[2, 1, how], [1, 'S', '']], outs: [1, 'S'],
});

export const ALGORITHMS = [
  four('FM 4 > 3 > 2 > 1', SHAPES.stack('FM', 'FM', 'FM')),
  four('FM 3 + 4 > 2 > 1', SHAPES.fork('FM', 'FM')),
  four('FM 4 > 3, 2 > 1', SHAPES.pairs('FM', 'FM')),
  four('FM 4 > 3 and 2, 1 alone', SHAPES.branch('FM', 'FM')),
  four('PM 4 > 3 > 2 > 1', SHAPES.stack('PM', 'PM', 'PM')),
  four('PM 3 + 4 > 2 > 1', SHAPES.fork('PM', 'PM')),
  four('PM 4 > 3, 2 > 1', SHAPES.pairs('PM', 'PM')),
  four('PM 4 > 3 and 2, 1 alone', SHAPES.branch('PM', 'PM')),
  four('PM 4 > 3 > 2, FM 2 > 1', SHAPES.stack('PM', 'PM', 'FM')),
  four('PM 3 + 4 > 2, FM 2 > 1', SHAPES.fork('PM', 'FM')),
  four('FM 4 > 3, PM 2 > 1', SHAPES.pairs('FM', 'PM')),
  four('PM 4 > 3, FM 4 > 2, 1 alone', SHAPES.branch('PM', 'FM')),
  { name: 'Three waves', params: THREE, ...SHAPES.row(3) },
  { name: 'Waves, FM 2 > 1, 3 alone', params: THREE, ...pair3('FM') },
  { name: 'Waves, PM 2 > 1, 3 alone', params: THREE, ...pair3('PM') },
  { name: 'Two sines, each through a shaper',
    params: [P(1), P(2), ['L', 'Shaper 1 output'], ['L', 'Shaper 2 output'], ['L', 'Shaper 1 input'], ['L', 'Shaper 2 input'], ['V', 'Shaper 1 wave'], ['V', 'Shaper 2 wave']],
    ops: [op(1, 0, 1), op(2, 1.5, 1), ['S', 'Shaper 1', 0, 0], ['T', 'Shaper 2', 1.5, 0]], links: [[1, 'S', ''], [2, 'T', '']], outs: ['S', 'T'] },
  { name: 'FM 2 > 1, plus 1 through a shaper', ...shaped('FM') },
  { name: 'PM 2 > 1, plus 1 through a shaper', ...shaped('PM') },
  { name: 'Wave ring modulated by a PM sine', params: [P(1), P(2), ['P', 'Ring pitch'], W(1), L(1), L(2), V(1)],
    ops: [op(1, 0, 0), ['R', 'Ring', 0, 1], op(2, 0, 2)], links: [[2, 'R', 'PM'], ['R', 1, 'RM']], outs: [1] },
  { name: 'Two ring modulated waves', params: [P(1), ['P', 'Ring 1 pitch'], P(2), ['P', 'Ring 2 pitch'], L(1), L(2), V(1), V(2)],
    ops: [op(1, 0, 0), op(2, 1.5, 0), ['R', 'Ring 1', 0, 1], ['Q', 'Ring 2', 1.5, 1]], links: [['R', 1, 'RM'], ['Q', 2, 'RM']], outs: [1, 2] },
  { name: 'Two waves with width', params: [P(1), W(1), P(2), W(2), L(1), L(2), V(1), V(2)], ...SHAPES.row(2) },
  four('Four sines', SHAPES.row(4)),
  { name: 'Two waves with feedback', params: [P(1), P(2), L(1), L(2), ['L', 'Osc 1 feedback'], ['L', 'Osc 2 feedback'], V(1), V(2)],
    ops: [op(1, 0, 0), op(2, 1.4, 0)], links: [[1, 1, 'PM'], [2, 2, 'PM']], outs: [1, 2] },
  { name: 'Two waves, each modulating the other', params: [P(1), P(2), L(1), L(2), ['L', 'Osc 1 to 2'], ['L', 'Osc 2 to 1'], V(1), V(2)],
    ops: [op(1, 0, 0), op(2, 1.6, 0)], links: [[1, 2, 'PM'], [2, 1, 'PM']], outs: [1, 2] },
  { name: 'Wave with feedback, wave with width', params: [P(1), P(2), W(2), L(1), L(2), ['L', 'Osc 1 feedback'], V(1), V(2)],
    ops: [op(1, 0, 0), op(2, 1.4, 0)], links: [[1, 1, 'PM']], outs: [1, 2] },
  { name: 'Vosim', params: [P(1), W(1), ['W', 'Osc 1 decay'], L(1)], ops: [[1, 'Vosim', 0, 0]], links: [], outs: [1] },
  { name: 'PM 2 > 1, plus filtered noise', params: [P(1), P(2), L(1), L(2), ['L', 'Noise level'], ['F', 'Filter cutoff']],
    ops: [op(1, 0, 0), op(2, 0, 1), ['F', 'Filter', 1.4, 0], ['N', 'Noise', 1.4, 1]], links: [[2, 1, 'PM'], ['N', 'F', '']], outs: [1, 'F'] },
  { name: 'PM 3 > 2 > 1, 4 with feedback > 1', params: [P(1), P(2), P(3), P(4), L(1), L(2), L(3), ['L', 'Osc 4 level and feedback']],
    ops: [op(1, 0.5, 0), op(2, 0, 1), op(3, 0, 2), op(4, 1.4, 1)], links: [[3, 2, 'PM'], [2, 1, 'PM'], [4, 1, 'PM'], [4, 4, '']], outs: [1] },
];
