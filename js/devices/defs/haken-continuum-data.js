// Haken Audio EaganMatrix: the names of its choices, from HakenMidi.h and the EaganMatrix User's Guide (firmware 10.61 to 10.81).
const list = (names, from = 0) => names.map((t, i) => [i + from, t]);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUV'.split('');
/** The 44 formulas: A to V and A' to V'. The number of a formula is its place + 1. */
export const FORMULA = [...LETTERS, ...LETTERS.map((l) => `${l}'`)];
export const YESNO = list(['Off', 'On']);
export const macroNames = ['i', 'ii', 'iii', 'iv', 'v', 'vi', ...Array.from({ length: 84 }, (_, i) => `m${i + 7}`)];

// ---------------------------------------------------------------- the matrix
export const POINT = [[0, 'Nothing'], ...FORMULA.map((t, i) => [i + 1, t]), [45, 'W'], [46, 'X'], [47, 'Y'], [48, 'Z'], [49, 'Fraction'], ...Array.from({ length: 9 }, (_, i) => [50 + i, String(i + 1)]), [59, 'Square of the row'], [60, 'Cube of the row']];
export const ROW_NAMES = ['Noise', 'Osc / filter 1', 'Osc / filter 2', 'Osc / filter 3', 'Osc / filter 4', 'Osc / filter 5', 'Bank A', 'Bank B', 'Bank C', 'Audio in L', 'Audio in R', 'Submix L', 'Submix R', 'Direct 1', 'Direct 2', 'Direct, minus', 'Multiply'];
export const ROWS_1 = [['Audio in L', 'Audio in R'], ['Tap 1', 'Tap 2'], ['Audio in, mono', 'Taps 1 + 2']], ROWS_2 = [['Submix L', 'Submix R'], ['Tap 3', 'Tap 4'], ['Submix, mono', 'Taps 3 + 4'], ['Audio in L', 'Audio in R'], ['Audio in, mono', 'Taps 3 + 4']];
export const MASTER_COLUMN = list(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'Recirculator mix', 'Pre level', 'Threshold / drive', 'Attack', 'Ratio / makeup', 'Compressor / tanh mix', 'Post level', 'EQ tilt', 'EQ frequency', 'EQ mix', 'Convolution 1 index', 'Convolution 1 mix', 'Convolution 2 index', 'Convolution 2 mix']);

// ---------------------------------------------------------------- oscillators, filters, shape generators
const CASCADE = list(['1', '2', '3', '4']);
/** type: [name, the columns, the choices of its option] */
export const SOURCE = {
  0: ['Oscillator DSF', ['Phase', 'Frequency', 'Spectrum']], 1: ['Oscillator DSF, integrated', ['Phase', 'Frequency', 'Spectrum']], 18: ['Oscillator PWM', ['Triangle', 'Frequency', 'Width'], list(['Linear', 'Exponential'])], 2: ['Oscillator Jenny', ['-', 'Bandwidth ×', 'Frequency ×'], list(['Sharp decay', 'Smooth decay', 'Hann decay', 'No decay'])],
  3: ['Phase generator', ['Phase', 'Frequency', 'Spread'], list(['Sum of 7', 'Ramp up', 'Ramp down', 'Triangle'])], 4: ['Noise from seed', ['Seed', '-', 'Trigger']],
  5: ['Low pass', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 12: ['Low pass, 1 pole', ['In', 'Cutoff', '-'], CASCADE], 19: ['Low pass ladder', ['In', 'Cutoff', 'Resonance'], list(['Transistor', 'Diode'])], 10: ['Low shelf', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 6: ['High pass', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 13: ['High pass, 1 pole', ['In', 'Cutoff', '-'], CASCADE], 11: ['High shelf', ['In', 'Cutoff', 'Bandwidth'], CASCADE],
  7: ['Band pass', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 8: ['Band reject', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 9: ['All pass', ['In', 'Cutoff', 'Bandwidth'], CASCADE], 14: ['Multiplier', ['In 1', 'In 2', 'Delay of in 2']], 15: ['Tanh', ['In', 'Drive', 'Makeup']], 16: ['Bit crush', ['In', 'In 2', 'Crush']], 17: ['Pitch shifter of the delay', ['Pitch ×', 'Source frequency', 'Grain frequency']],
};
export const SOURCE_TYPES = [0, 1, 18, 2, 3, 4, 5, 12, 19, 10, 6, 13, 11, 7, 8, 9, 14, 15, 16, 17].map((v) => [v, SOURCE[v][0]]), isOscillator = (t) => t < 5 || t === 18, isFilter = (t) => (t > 4 && t < 14) || t === 19;
export const SHAPE_MODE = list(['Continuous', 'One cycle', 'Phase from the column', 'Dual']);
export const DELAY_TIME = list(['50 ms', '100 ms', '200 ms', '400 ms', '800 ms', '1.6 s', '3.2 s']), ROW_TYPE_1 = list(['Audio in L, R', 'Tap 1, Tap 2', 'Mono: audio in, taps 1 + 2']), ROW_TYPE_2 = list(['Submix L, R', 'Tap 3, Tap 4', 'Mono: submix, taps 3 + 4', 'Audio in L, R', 'Mono: audio in, taps 3 + 4']);

// ---------------------------------------------------------------- banks
export const MODE_PROPERTY = ['Not used', 'Spread', 'Spread, squared', 'Bandwidth', 'Even / odd', 'Center', 'Bandwidth spread', 'Bandwidth spread, squared', 'Amplitude spread', 'Peak 1 frequency', 'Peak 2 frequency', 'Peak 3 frequency', 'Peak 1 bandwidth', 'Peak 2 bandwidth', 'Peak 3 bandwidth', 'Peak 1 amplitude', 'Peak 2 amplitude', 'Peak 3 amplitude'];
export const KINETIC_PROPERTY = ['Not used', 'Anchor', 'Spring', 'Mass', 'Gravity', 'Height', 'Viscosity', 'Elasticity', 'Padding', 'Slipping friction', 'Quit-slipping friction'];
const DELAY = ['In', 'Time', 'Tap 1', 'Tap 2', 'Tap 3', 'Tap 4', '-', '-'], AMP_BAND = list(['Amplitude', 'Bandwidth']);
/** type: {name, columns (null: chosen by a property), mode 1 and 2: [column, choices]} */
export const BANK = {
  0: { name: 'BiqBank (modes)', columns: ['In', 'Frequency', 3, 4, 5, 6, 7, 8], properties: 'modes', cm1: ['Amplitude spread', list(['dB per partial', 'dB per octave'])], cm2: ['Level', list(['Full scale', '24 dB headroom'])], limit: true, size: true },
  1: { name: 'BiqGraph (modes, graphs)', columns: ['In', 'Frequency', 'Spread', 'Bandwidth', 'Bandwidth spread', 'Graph 1', 'Graph 2', '-'], cm1: ['Graph 2 sets', AMP_BAND], cm2: ['Graph 1 sets', list(['Amplitude', 'Frequency'])], limit: true, size: true },
  2: { name: 'BiqMouth (vowels)', columns: ['In', 'Mouth shape', 'Spread', 'Offset', 'Bandwidth spread', 'Center', 'Amplitude spread', '-'], limit: true },
  3: { name: 'SineBank (sines)', columns: ['Phase', 'Frequency', 3, 4, 5, 6, 7, 8], properties: 'modes', cm1: ['Amplitude spread', list(['dB per partial', 'dB per octave'])], size: true },
  4: { name: 'SineSpray (sine grains)', columns: ['Amplitude', 'Frequency', 'Truncation', '-', '-', '-', 'Phase', 'Sine frequency'] },
  5: { name: 'WaveBank (5 waves)', columns: ['Amplitude', 'Frequency 1', 'Frequency 2', 'Frequency 3', 'Frequency 4', 'Frequency 5', 'Duty', 'Duty offset'], cm1: ['Column 8', list(['Duty offset', 'Even / odd weight'])], wave: true },
  6: { name: 'HarMan (grains)', columns: ['Amplitude', 'Frequency', 'Truncation', '-', '-', '-', 'Index', 'Dilation'], set: true },
  7: { name: 'ModMan (modes)', columns: ['In', 'Frequency', 'Spread', 'Bandwidth', 'Bandwidth spread', 'Center', 'Interpolation', 'Dilation'], cm1: ['Column 5', list(['Bandwidth spread', 'Bandwidth spread, squared'])], cm2: ['Column 3', list(['Spread', 'Spread, squared', 'Amplitude spread'])], set: true, limit: true, size: true },
  9: { name: 'Kinetic (mass, spring)', columns: ['In', 'Bow speed', 'Static friction', 'Frequency', 5, 6, 7, 8], properties: 'kinetic' },
  10: { name: 'Additive', columns: ['Modulation', 'Frequency', 'Spread', 'Bandwidth', 'Index 2', 'Amplitude spread', 'Center', 'Index'], cm1: ['Column 3', list(['Spread', 'Spread, squared'])], cm2: ['Column 5', list(['Index 2', 'Frequency deviation', 'Number of partials', 'Noise threshold'])], additive: true },
  8: { name: 'CVC (control voltages)', columns: ['W 1', 'X 1', 'Y 1', 'Z 1', 'W 2', 'X 2', 'Y 2', 'Z 2'] },
};
export const BANK_C = { 0: { name: 'Delay of each voice', columns: DELAY }, 1: { name: 'Delay of all voices', columns: DELAY }, 2: { name: 'Micro delay', columns: ['In 1', 'Time 1', 'In 2', 'Time 2', 'In 3', 'Time 3', 'In 4', 'Time 4'] }, 3: { name: 'Formula delay', columns: ['In 1', 'Time 1', 'In 2', 'Time 2', 'In 3', 'Time 3 and 4', 'In 4', '-'] }, 4: BANK[4], 5: BANK[5], 6: BANK[6], 8: BANK[8] };
export const SPECTRAL_SET = list(['Live, from the delay', 'Bell', 'Drum', 'Kalimba, hard', 'Kalimba, soft', 'Marimba, hard', 'Marimba, soft', 'mBiraski', 'Metal', 'Sprong', 'Noise 1', 'Noise 2', 'String tap 1', 'String tap 2', 'String tap 3', 'Viola legato', 'Viola marcato', 'Pizzicato, loud', 'Pizzicato, snap', 'Pizzicato, soft', 'Spiccato, loud', 'Spiccato, soft', 'Alto flute', 'Alto sax', 'Brass', 'Clarinet 1', 'Clarinet 2', 'Flute 1', 'Flute 2', 'Oboe 1', 'Oboe 2', 'Ukulele 1', 'Ukulele 2', 'Ukulele 3', 'Toy piano 1, strike', 'Toy piano 1, release', 'Toy piano 2, strike', 'Crystal']);
export const ADDITIVE_SET = list(['Mahling phrase', 'Analyses 1-10', 'Analyses 11-20', 'Analyses 21-30', 'Analyses 31-40']);
export const WAVE = list(['Sawtooth', 'Square', 'Triangle', 'LeCaine']), LIMIT = [...list(['0', '1', '2', '3', '4', '5', '6', '7']), [8, 'Decay times']], MODES = [...list(['8', '16', '24', '32', '40', '48']), [6, 'Follows the pitch']];

// ---------------------------------------------------------------- output
export const RECIRCULATOR = list(['Short reverb', 'Modulated delay', 'Swept echo', 'Analog echo', 'Digital echo, low pass', 'Digital echo, high pass', 'Long reverb']);
export const RECIRC_NAMES = [['Diffuse', 'Damping', 'Darkness', 'Decay', 'Pre-delay', 'High pass'], ['Depth', 'Rate', 'Feedback', 'Time'], ['Noise', 'Offset', 'Feedback', 'Time'], ['Depth', 'Rate', 'Feedback', 'Time'], ['Low pass', 'Offset', 'Feedback', 'Time'], ['High pass', 'Offset', 'Feedback', 'Time'], ['Diffuse', 'Damping', 'Darkness', 'Decay', 'Pre-delay', 'High pass']];
export const IMPULSE = list(['Waterphone 1', 'Waterphone 2', 'Autoharp 1', 'Autoharp 2', 'Guitar, dark', 'Finger snap', 'Wood', 'Metal, bright', 'Fiber', 'Leather', 'Metal, damped', 'Nylon', 'Cloth', 'Eowave Gong snapshot', 'LVDL Pyramid snapshot', 'LVDL Gong snapshot', 'LVDL Onde snapshot', 'White', 'Grey']);

// ---------------------------------------------------------------- formulas
export const OPERATOR = list(['W + X + Y + Z', 'W × (X + Y + Z)', '(W + X + Y) × Z', '(W + X) × (Y + Z)', '(W × X) + (Y × Z)']);
export const W_SOURCE = list(['Constant', 'Gate', 'Shape generator 1', 'Shape generator 2', 'Shape generator 3', 'Shape generator 4', 'Shape generator 5', 'Shape generator 1b', 'Shape generator 2b', 'Shape generator 3b', 'Shape generator 4b', 'Shape generator 5b', 'Formula delay', 'Level of a matrix row']);
export const SHAPE = [...list(['Ramp up', 'Ramp down', 'Pulse', 'Pulse at the end', 'Triangle', 'Hann', 'Gentle S up', 'Steep S up', 'Gentle S down', 'Steep S down', 'Square', 'Sine', 'Sample and hold: matrix row']), ...FORMULA.map((t, i) => [13 + i, `Sample and hold: ${t}`])], TAP = list(['Tap 1', 'Tap 2', 'Tap 3', 'Tap 4']), PHASE = [...list(['Off', '90°', '180°', '270°']), ...FORMULA.map((t, i) => [4 + i, `Formula ${t}`])];
export const TIMES = list(['× 0.001', '× 0.01', '× 0.1', '× 1', '× 10', '× 100', '× 1000']), W_SCALE = list(['Off', 'Control', 'Control × 127', '1 / fingers', 'Voice number', 'Only voice 1', '1 / polyphony']);
const CURVES = ['Linear', 'Gentle S', 'Squared', 'Square root', 'Two steps', 'Three steps', 'Main graph', 'Offset graph 1', 'Offset graph 2', 'Steep S'];
export const YZ_CURVE = list(CURVES), X_CURVE = list(['Octaves', 'kHz', ...CURVES]), MACRO_PICK = [[0, 'Off'], ...macroNames.map((t, i) => [i + 1, t])], MACRO_INDEX = macroNames.map((t, i) => [i, t]);
const FOLLOW = ['Continuous', 'Start only', 'Speed', 'From the start'];
export const X_MODE = list([...FOLLOW, ...FOLLOW.map((t) => `${t}, no trim`)]), Y_MODE = list(FOLLOW), Z_MODE = list([...FOLLOW.slice(0, 3), 'Release F', 'Release P']);
export const STEP = list(['Multiply', 'Absolute, multiply', 'Invert, multiply', 'Divide', 'Add', 'Subtract', 'Power', 'Logarithm', 'Modulo', 'Quantize', 'Not more than', 'Not less than', 'Crossing']);
export const STEP_VALUE = [...list(['0', '0.25', '0.5', '1', '1.5', '2', '3', '4', '5', '10']), ...FORMULA.map((t, i) => [10 + i, `Formula ${t}`]), ...macroNames.slice(0, 72).map((t, i) => [54 + i, `Control ${t}`]), [126, 'MIDI clock']];
export const DOMAIN = list(['The whole formula', 'W', 'X', 'Y', 'Z']), LOOKUP = list(['Off', 'Main graph', 'Offset graph 1', 'Offset graph 2', 'Main graph, 48 steps', 'Offset graph 1, 48 steps', 'Offset graph 2, 48 steps']);
export const BLEND = list(['Off', 'All second', 'A formula', 'A control', 'Notes on channel 1', 'Every other voice', 'Sustain pedal', 'Sostenuto pedal', 'Second sostenuto']);

// ---------------------------------------------------------------- playing
export const MONO = list(['Portamento, pressure', 'Legato, pressure', 'Retrigger, pressure', 'Legato, time', 'Retrigger, time', 'Retrigger low, time', 'Legato, time, highest pressure', 'Retrigger, time, highest pressure', 'Retrigger low, time, highest pressure']);
export const PRIORITY = list(['Least recently used', 'Same, repeats a pitch', 'Lowest channel', 'Highest note', '2 highest notes', '3 highest notes', '4 highest notes']), VELOCITY = list(['Always 127', 'From the attack', 'From formula V', 'No notes', 'Middle C only']);
export const SPLIT = list(['Off', 'Poly on both sides', 'One channel below', 'One channel above', 'Sound below, MIDI above', 'MIDI below, sound above', 'Touch area in the split']), ROUND_MODE = list(['Normal', 'At the release', 'Front to back', 'Back to front']), OCTAVE_PEDAL = list(['Switch', 'Toggle', 'Instant']);
const CTRL = { 1: 'Modulation', 2: 'Breath', 4: 'Foot', 7: 'Volume', 11: 'Expression', 74: 'Brightness' };
export const Y_CC = [[0, 'Not sent'], ...Array.from({ length: 119 }, (_, i) => [i + 1, `CC ${i + 1}${CTRL[i + 1] ? ` ${CTRL[i + 1]}` : ''}`]), [127, 'CC 74, no shelf']], Z_CC = [...Y_CC.slice(0, -1), [125, 'Channel pressure'], [126, 'MPE+'], [127, 'MPE']];
export const TUNING = [[0, 'Equal'], ...Array.from({ length: 50 }, (_, i) => [i + 1, `${i + 1} equal steps`]), ...['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((t, i) => [60 + i, `Just, ${t}`]), ...Array.from({ length: 8 }, (_, i) => [80 + i, `User ${i + 1}`])];
const PEDALS = { 8: 'Octave', 9: 'Mono switch', 10: 'Fine tune', 12: 'Control i', 13: 'Control ii', 14: 'Control iii', 15: 'Control iv', 16: 'Control v', 17: 'Control vi', 18: 'Post level', 19: 'Audio in level', 20: 'R1', 21: 'R2', 22: 'R3', 23: 'R4', 24: 'Recirculator mix', 25: 'Round rate', 26: 'Pre level', 27: 'Attenuation', 28: 'Round at start', 31: 'Next preset', 64: 'Sustain', 65: 'Stretch', 66: 'Sostenuto', 69: 'Second sostenuto', 83: 'EQ tilt', 84: 'EQ frequency', 85: 'EQ mix', 90: 'Threshold / drive', 91: 'Attack', 92: 'Ratio / makeup', 93: 'Compressor / tanh mix', 95: 'R5', 96: 'R6' };
export const PEDAL = Array.from({ length: 120 }, (_, i) => [i, i ? (PEDALS[i] ? `${PEDALS[i]} (${i})` : `CC ${i}`) : 'Off']), CVC = list(['1', '2', '3', '4', '5', '6', '7', '8']);

export const UNITS = { 1: 'Continuum, full size', 2: 'Continuum, half size', 3: 'Continuum, full size', 4: 'Continuum, half size', 5: 'ContinuuMini', 6: 'Osmose', 7: 'Slim Continuum 21', 8: 'Slim Continuum 46', 9: 'Slim Continuum 70', 10: 'EaganMatrix Module', 11: 'EaganMatrix Micro' };
export const KINDS = [['ST', 'Strings'], ['WI', 'Winds'], ['VO', 'Vocal'], ['KY', 'Keyboard'], ['CL', 'Classic'], ['OT', 'Other'], ['PE', 'Percussion'], ['PT', 'Tuned percussion'], ['PR', 'Processor'], ['DO', 'Drone'], ['MD', 'MIDI'], ['CV', 'CVC'], ['UT', 'Utility']];
