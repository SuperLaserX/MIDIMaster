// The synth patch of the Novation Circuit and Circuit Tracks (340 bytes), and the settings of the drums, the effects and the
// mixer, from the makers' reference guides (Circuit 1.1 and 1.3, Circuit Tracks 3). The two models have the same patch.

import { num, names, ONOFF, CENTER } from './cc-live.js';

export const PSIZE = 340, NAME = 16;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);

export const WAVES = ['Sine', 'Triangle', 'Sawtooth', ...range(9).map((i) => `Saw ${9 - i}:${i + 1} PW`), 'Pulse width', 'Square', 'Sine table', 'Analogue pulse', 'Analogue sync', 'Triangle-saw blend', 'Digital nasty 1', 'Digital nasty 2', 'Digital saw-square',
  ...range(6, 1).map((i) => `Digital vocal ${i}`), ...range(3, 1).map((i) => `Random collection ${i}`)];
export const LFO_WAVES = ['Sine', 'Triangle', 'Sawtooth', 'Square', 'Random S/H', 'Time S/H', 'Piano envelope', ...range(7, 1).map((i) => `Sequence ${i}`), ...range(8, 1).map((i) => `Alternative ${i}`),
  'Chromatic', 'Chromatic 16', 'Major', 'Major 7', 'Minor 7', 'Min arp 1', 'Min arp 2', 'Diminished', 'Dec minor', 'Minor 3rd', 'Pedal', '4ths', '4ths x12', '1625 maj', '1625 min', '2511'];
const CUTTERS = ['Diode', 'Valve', 'Clipper', 'Cross-over', 'Rectifier', 'Bit reducer', 'Rate reducer'];
export const SOURCES = ['Direct', 'Modulation wheel', 'After touch', 'Expression', 'Velocity', 'Keyboard', 'LFO 1 +', 'LFO 1 +/-', 'LFO 2 +', 'LFO 2 +/-', 'Env amp', 'Env filter', 'Env 3'];
export const DESTS = ['Osc 1 & 2 pitch', 'Osc 1 pitch', 'Osc 2 pitch', 'Osc 1 v-sync', 'Osc 2 v-sync', 'Osc 1 pulse width / index', 'Osc 2 pulse width / index', 'Osc 1 level', 'Osc 2 level', 'Noise level', 'Ring modulation 1*2 level', 'Filter drive amount',
  'Filter frequency', 'Filter resonance', 'LFO 1 rate', 'LFO 2 rate', 'Amp envelope decay', 'Filter envelope decay'];
export const SYNC_HELP = 'The guides give no names for these rates';
const SYNC = { options: num(36), help: SYNC_HELP };
const MID = { ...CENTER, min: 0, max: 127 }, dB = { ...CENTER, min: 52, max: 82, unit: 'dB' }, SEMI = { ...CENTER, min: 52, max: 76, unit: 'st' };

const osc = (n, b, c) => [
  [b, 'osc', `Oscillator ${n}`, 'Wave', { cc: c[0], options: names(...WAVES), def: 2 }],
  [b + 1, 'osc', `Oscillator ${n}`, 'Wave interpolate', { cc: c[1], def: 127 }],
  [b + 2, 'osc', `Oscillator ${n}`, 'Pulse width / index', { cc: c[2], ...MID }],
  [b + 3, 'osc', `Oscillator ${n}`, 'Virtual sync depth', { cc: c[3] }],
  [b + 4, 'osc', `Oscillator ${n}`, 'Density', { cc: c[4] }],
  [b + 5, 'osc', `Oscillator ${n}`, 'Density detune', { cc: c[5] }],
  [b + 6, 'osc', `Oscillator ${n}`, 'Semitones', { cc: c[6], ...MID, unit: 'st' }],
  [b + 7, 'osc', `Oscillator ${n}`, 'Cents', { cc: c[7], ...MID, unit: 'ct' }],
  [b + 8, 'osc', `Oscillator ${n}`, 'Pitchbend', { cc: c[8], ...SEMI, def: 76 }],
];
const env = (group, b, first, def, at) => [first, 'Attack', 'Decay', 'Sustain', 'Release'].map((label, i) => [b + i, 'env', group, label, { ...at(i), ...(label === 'Velocity' ? MID : {}), def: def[i] }]);
const lfo = (n, b, first, bit, fade) => [
  [b, 'lfo', `LFO ${n}`, 'Waveform', { nrpn: [0, first], options: names(...LFO_WAVES) }],
  [b + 1, 'lfo', `LFO ${n}`, 'Phase offset', { nrpn: [0, first + 1], max: 119, format: (v) => `${3 * v}°`, parse: (t) => { const m = /\d+/.exec(t); return m ? Math.round(Number(m[0]) / 3) : null; } }],
  [b + 2, 'lfo', `LFO ${n}`, 'Slew rate', { nrpn: [0, first + 2] }],
  [b + 3, 'lfo', `LFO ${n}`, 'Delay', { nrpn: [0, first + 4] }],
  [b + 4, 'lfo', `LFO ${n}`, 'Delay sync', { nrpn: [0, first + 5], ...SYNC }],
  [b + 5, 'lfo', `LFO ${n}`, 'Rate', { nrpn: [0, first + 6], def: 68 }],
  [b + 6, 'lfo', `LFO ${n}`, 'Rate sync', { nrpn: [0, first + 7], ...SYNC }],
  ...['One shot', 'Key sync', 'Common sync', 'Delay trigger'].map((label, i) => [b + 7, 'lfo', `LFO ${n}`, label, { flag: bit + 2 * i, shift: i, bits: 1, ...ONOFF }]),
  [b + 7, 'lfo', `LFO ${n}`, 'Fade mode', { fade, shift: 4, bits: 2, options: names('Fade in', 'Fade out', 'Gate in', 'Gate out') }],
];
// NRPN of the matrix, slot by slot: source 1, source 2, depth, destination. One number is left out in each slot, from slot 15 on another one
const matrix = (i) => { const n = 211 + 5 * i, x = i < 14 ? [0, 1, 3, 4] : [0, 2, 3, 4]; return x.map((k) => [(n + k) >> 7, (n + k) & 127]); };

/** [byte, section, group, label, where and what] */
export const ROWS = [
  [32, 'voice', 'Voice', 'Polyphony mode', { cc: 3, options: names('Mono', 'Mono AG', 'Poly'), def: 2 }],
  [33, 'voice', 'Voice', 'Portamento rate', { cc: 5 }],
  [34, 'voice', 'Voice', 'Pre-glide', { cc: 9, ...SEMI }],
  [35, 'voice', 'Voice', 'Keyboard octave', { cc: 13, options: range(12, 58).map((v) => [v, v > 64 ? `+${v - 64}` : String(v - 64)]), def: 64 }],
  [16, 'voice', 'Sorting', 'Category', { options: num(15), help: 'The guides give no names. Sent with the whole patch' }],
  [17, 'voice', 'Sorting', 'Genre', { options: num(10), help: 'The guides give no names. Sent with the whole patch' }],
  ...osc(1, 36, [19, 20, 21, 22, 24, 25, 26, 27, 28]), ...osc(2, 45, [29, 30, 31, 33, 35, 36, 37, 39, 40]),
  [54, 'mix', 'Mixer', 'Osc 1 level', { cc: 51, def: 127, control: 'fader' }], [55, 'mix', 'Mixer', 'Osc 2 level', { cc: 52, control: 'fader' }], [56, 'mix', 'Mixer', 'Ring mod level', { cc: 54, control: 'fader' }],
  [57, 'mix', 'Mixer', 'Noise level', { cc: 56, control: 'fader' }], [58, 'mix', 'Mixer', 'Pre FX level', { cc: 58, ...dB }], [59, 'mix', 'Mixer', 'Post FX level', { cc: 59, ...dB }],
  [60, 'mix', 'Filter', 'Routing', { cc: 60, options: names('Normal', 'Osc 1 bypasses the filter', 'Osc 1 + osc 2 bypass the filter') }],
  [61, 'mix', 'Filter', 'Drive', { cc: 63 }], [62, 'mix', 'Filter', 'Drive type', { cc: 65, options: names(...CUTTERS) }],
  [63, 'mix', 'Filter', 'Type', { cc: 68, options: names('Low pass 12 dB', 'Low pass 24 dB', 'Band pass 6/6 dB', 'Band pass 12/12 dB', 'High pass 12 dB', 'High pass 24 dB'), def: 1 }],
  [64, 'mix', 'Filter', 'Frequency', { cc: 74, def: 127 }], [65, 'mix', 'Filter', 'Tracking', { cc: 69, def: 127 }], [66, 'mix', 'Filter', 'Resonance', { cc: 71 }], [67, 'mix', 'Filter', 'Q normalize', { cc: 78, def: 64 }],
  [68, 'mix', 'Filter', 'Envelope 2 to frequency', { cc: 79, ...MID }],
  ...env('Envelope 1 (amp)', 69, 'Velocity', [64, 2, 90, 127, 40], (i) => ({ cc: [108, 73, 75, 70, 72][i] })),
  ...env('Envelope 2 (filter)', 74, 'Velocity', [64, 2, 75, 35, 45], (i) => ({ nrpn: [0, i] })),
  ...env('Envelope 3', 79, 'Delay', [0, 10, 70, 64, 40], (i) => ({ nrpn: [0, 14 + i] })),
  ...lfo(1, 84, 70, 12, 0), ...lfo(2, 92, 79, 22, 4),
  [100, 'fx', 'Distortion', 'Level', { cc: 91 }], [116, 'fx', 'Distortion', 'Type', { nrpn: [1, 0], options: names(...CUTTERS) }], [117, 'fx', 'Distortion', 'Compensation', { nrpn: [1, 1], def: 100 }],
  [102, 'fx', 'Chorus and phaser', 'Level', { cc: 93 }], [118, 'fx', 'Chorus and phaser', 'Type', { nrpn: [1, 24], options: names('Phaser', 'Chorus'), def: 1 }], [119, 'fx', 'Chorus and phaser', 'Rate', { nrpn: [1, 25], def: 20 }],
  [120, 'fx', 'Chorus and phaser', 'Rate sync', { nrpn: [1, 26], ...SYNC }], [121, 'fx', 'Chorus and phaser', 'Feedback', { nrpn: [1, 27], ...MID, def: 74 }], [122, 'fx', 'Chorus and phaser', 'Mod depth', { nrpn: [1, 28], def: 64 }], [123, 'fx', 'Chorus and phaser', 'Delay', { nrpn: [1, 29], def: 64 }],
  [105, 'fx', 'Equalizer', 'Bass frequency', { nrpn: [0, 104], def: 64 }], [106, 'fx', 'Equalizer', 'Bass level', { nrpn: [0, 105], ...MID }], [107, 'fx', 'Equalizer', 'Mid frequency', { nrpn: [0, 106], def: 64 }], [108, 'fx', 'Equalizer', 'Mid level', { nrpn: [0, 107], ...MID }],
  [109, 'fx', 'Equalizer', 'Treble frequency', { nrpn: [0, 108], def: 125 }], [110, 'fx', 'Equalizer', 'Treble level', { nrpn: [0, 109], ...MID }],
  ...range(20).flatMap((i) => {
    const w = matrix(i), b = 124 + 4 * i, g = 'Mod matrix', row = String(i + 1);
    return [[b, 'mod', g, `${row}: source 1`, { nrpn: w[0], options: names(...SOURCES), row }], [b + 1, 'mod', g, `${row}: source 2`, { nrpn: w[1], options: names(...SOURCES), row }], [b + 2, 'mod', g, `${row}: depth`, { nrpn: w[2], ...MID, row }], [b + 3, 'mod', g, `${row}: destination`, { nrpn: w[3], options: names(...DESTS), row }]];
  }),
  ...range(8).flatMap((k) => {
    const b = 204 + 17 * k, g = `Macro ${k + 1}`;
    return [[b, 'macro', g, 'Position', { cc: 80 + k }], ...range(4).flatMap((j) => {
      const at = b + 1 + 4 * j, n = 16 * k + 4 * j, L = 'ABCD'[j], row = L;
      return [[at, 'macro', g, `${L}: destination`, { nrpn: [3, n], options: num(71), row, help: 'The guides give the numbers 0 to 70, but no names' }], [at + 1, 'macro', g, `${L}: start position`, { nrpn: [3, n + 1], row }], [at + 2, 'macro', g, `${L}: end position`, { nrpn: [3, n + 2], def: 127, row }], [at + 3, 'macro', g, `${L}: depth`, { nrpn: [3, n + 3], ...MID, row }]];
    })];
  }),
];
/** Bytes that the guides call reserved: kept as they are. */
export const RESERVED = [...range(14, 18), 101, 103, 104, ...range(5, 111)];

// ------------------------------------------------------------------ drums (channel 10), effects and mixer (channel 16)
const DRUM_CC = [[8, 12, 14, 15, 16, 17, 77], [18, 23, 34, 40, 42, 43, 78], [44, 45, 46, 47, 48, 49, 79], [50, 53, 55, 57, 61, 76, 80]];
export const drumRows = (ch) => DRUM_CC.flatMap((c, i) => [
  { label: 'Patch', options: range(64).map((v) => [v, String(v + 1)]), help: 'Its number on the unit, 1 to 64' }, { label: 'Level', control: 'fader', def: 100 }, { label: 'Pitch', ...MID }, { label: 'Decay', def: 64 }, { label: 'Distortion' }, { label: 'EQ', ...MID }, { label: 'Pan', ...MID },
].map((x, k) => ({ key: `d${i + 1}.${x.label.toLowerCase()}`, section: 'all', group: `Drum ${i + 1}`, cc: c[k], ch, ...x })));

const RATIOS = ['1:1', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '3:1', '1:3', '4:1', '1:4', '1:Off', 'Off:1'];
const SENDS = ['Synth 1', 'Synth 2', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4'];
export const projectRows = (tracks) => [
  ...['Synth 1', 'Synth 2'].map((label, i) => ({ key: `mix.level${i}`, group: 'Mixer', label: `${label} level`, cc: [12, 14][i], def: 100, control: 'fader' })),
  ...(tracks ? [0, 1].map((i) => ({ key: `mix.audio${i}`, group: 'Mixer', label: `Audio ${i + 1} level`, cc: [13, 15][i], def: 100, control: 'fader' })) : []),
  ...['Synth 1', 'Synth 2'].map((label, i) => ({ key: `mix.pan${i}`, group: 'Mixer', label: `${label} pan`, cc: [117, 118][i], ...MID })),
  ...(tracks ? [0, 1].map((i) => ({ key: `mix.audiopan${i}`, group: 'Mixer', label: `Audio ${i + 1} pan`, cc: [35, 36][i], ...MID })) : []),
  { key: 'rev.type', group: 'Reverb', label: 'Type', nrpn: [1, 18], options: names('Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall'), def: 2 },
  { key: 'rev.decay', group: 'Reverb', label: 'Decay', nrpn: [1, 19], def: 64 }, { key: 'rev.damping', group: 'Reverb', label: 'Damping', nrpn: [1, 20], def: 64 },
  ...SENDS.map((label, i) => ({ key: `rev.send${i}`, group: 'Reverb', label: `${label} send`, cc: [88, 89, 90, 106, 109, 110][i] })),
  ...(tracks ? [0, 1].map((i) => ({ key: `rev.audio${i}`, group: 'Reverb', label: `Audio ${i + 1} send`, cc: 31 + i })) : []),
  { key: 'dly.time', group: 'Delay', label: 'Time', nrpn: [1, 6], def: 64 }, { key: 'dly.sync', group: 'Delay', label: 'Time sync', nrpn: [1, 7], ...SYNC, def: 20 }, { key: 'dly.feedback', group: 'Delay', label: 'Feedback', nrpn: [1, 8], def: 64 },
  { key: 'dly.width', group: 'Delay', label: 'Width', nrpn: [1, 9], def: 127 }, { key: 'dly.ratio', group: 'Delay', label: 'Left-right ratio', nrpn: [1, 10], options: names(...RATIOS), def: 4 }, { key: 'dly.slew', group: 'Delay', label: 'Slew rate', nrpn: [1, 11], def: 5 },
  ...SENDS.map((label, i) => ({ key: `dly.send${i}`, group: 'Delay', label: `${label} send`, cc: 111 + i })),
  ...(tracks ? [0, 1].map((i) => ({ key: `dly.audio${i}`, group: 'Delay', label: `Audio ${i + 1} send`, cc: 33 + i })) : []),
  { key: 'flt.freq', group: 'Master filter', label: 'Frequency', cc: 74, def: 64, max: 127, format: (v) => (v === 64 ? 'Off' : v < 64 ? `Low pass ${v}` : `High pass ${v}`) }, { key: 'flt.reso', group: 'Master filter', label: 'Resonance', cc: 71, def: 30 },
  { key: 'fx.bypass', group: 'Master filter', label: 'FX bypass', nrpn: [1, 21], ...ONOFF, help: 'On: no reverb and no delay' },
  ...[0, 1].flatMap((i) => {
    const n = 55 + 10 * i, g = `Synth ${i + 1} sidechain`;
    return [{ key: `side${i}.source`, group: g, label: 'Source', nrpn: [2, n], options: names('Drum 1', 'Drum 2', 'Drum 3', 'Drum 4', 'Off'), def: 4 }, { key: `side${i}.attack`, group: g, label: 'Attack', nrpn: [2, n + 1] }, { key: `side${i}.hold`, group: g, label: 'Hold', nrpn: [2, n + 2], def: 50 },
      { key: `side${i}.decay`, group: g, label: 'Decay', nrpn: [2, n + 3], def: 70 }, { key: `side${i}.depth`, group: g, label: 'Depth', nrpn: [2, n + 4], ...(i ? { also: [1, 69] } : {}) }];
  }),
].map((r) => ({ section: 'all', ...r, ch: () => 15 }));
