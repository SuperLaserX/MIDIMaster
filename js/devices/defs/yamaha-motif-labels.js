// The Yamaha Motif ES line: what each byte of an object is called and where the editor shows it. Addresses as in the unit's own parameter
// tables ("407000": hours 40, minutes 70, seconds 00; the element, part, key or zone number is added to the middle byte). Names follow the
// unit's screens, written out in full; ranges, defaults and value texts come from its OS (yamaha-motif-es-map.js).
// Entry: 'hex offset': [label, group, extra]. What has no entry is a fixed or unused byte of the format.

const each = (list, f) => Object.assign({}, ...list.map((x, i) => f(x, i)));
const hx = (n) => n.toString(16);

/** The quick settings that start every sound: name, category, arpeggio, knobs. */
const COMMON = {
  c: ['Main category', 'Category'], d: ['Sub category', 'Category'],
  14: ['Type', 'Arpeggio'], 16: ['Switch', 'Arpeggio'], 17: ['Hold', 'Arpeggio'], 28: ['Tempo', 'Arpeggio'], '1f': ['Change timing', 'Arpeggio'], '1d': ['Key mode', 'Arpeggio'], '1e': ['Velocity mode', 'Arpeggio'],
  19: ['Note limit low', 'Arpeggio limits'], '1a': ['Note limit high', 'Arpeggio limits'], '1b': ['Velocity limit low', 'Arpeggio limits'], '1c': ['Velocity limit high', 'Arpeggio limits'],
  18: ['Unit multiply', 'Arpeggio play effects'], 26: ['Swing', 'Arpeggio play effects'], 20: ['Quantize value', 'Arpeggio play effects'], 21: ['Quantize strength', 'Arpeggio play effects'], 22: ['Velocity rate', 'Arpeggio play effects'], 24: ['Gate time rate', 'Arpeggio play effects'],
  ...each([0, 1, 2, 3, 4], (i) => ({ [hx(0x2a + 2 * i)]: [`ARP ${i + 1}`, 'Arpeggio buttons'] })),
  34: ['Knob function', 'Knobs'], 35: ['Pan', 'Level'],
  49: ['Attack', 'Amplitude EG offset'], 37: ['Decay', 'Amplitude EG offset'], 38: ['Sustain', 'Amplitude EG offset'], '4a': ['Release', 'Amplitude EG offset'],
  47: ['Cutoff', 'Filter offset'], 48: ['Resonance', 'Filter offset'], '3d': ['EG depth', 'Filter offset'], 39: ['EG attack', 'Filter offset'], '3a': ['EG decay', 'Filter offset'], '3b': ['EG release', 'Filter offset'],
  '3e': ['Assign A', 'Knobs'], '3f': ['Assign B', 'Knobs'], 41: ['Low', 'Equalizer'], 42: ['Low mid', 'Equalizer'], 43: ['High mid', 'Equalizer'], 44: ['High', 'Equalizer'], 45: ['Assign 1', 'Knobs'], 46: ['Assign 2', 'Knobs'],
};
const CONTROL = (offset, label, group) => ({ [hx(offset)]: [label, group] });

/** A voice's 6 controller sets. */
const SETS = each([0, 1, 2, 3, 4, 5], (i) => ({ [hx(5 * i)]: [`Set ${i + 1} source`, 'Controller sets'], [hx(5 * i + 1)]: [`Set ${i + 1} destination`, 'Controller sets'], [hx(5 * i + 3)]: [`Set ${i + 1} depth`, 'Controller sets'] }));

/** An envelope: hold, attack, decay 1, decay 2, release times and the five levels. */
const eg = (group, times, levels, from) => ({ ...each(times, (n, i) => ({ [hx(from + i)]: [n, group] })), ...each(levels, (n, i) => ({ [hx(from + 5 + 2 * i)]: [n, group] })) });
const TIMES = ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'], LEVELS = ['Hold level', 'Attack level', 'Decay 1 level', 'Sustain level', 'Release level'];
const scale = (group, from, two) => ({ ...each([0, 1, 2, 3], (i) => ({ [hx(from + i)]: [`Break point ${i + 1}`, group], [hx(from + 4 + (two ? 2 : 1) * i)]: [`Offset ${i + 1}`, group] })) });

const EFFECT = (name, group) => ({ 0: [`${name} type`, group], ...each(Array.from({ length: 16 }, (_, i) => i), (i) => ({ [hx(2 + 2 * i)]: [`Parameter ${i + 1}`, group, { fx: i }] })) });
const REVERB = { ...EFFECT('Reverb', 'Reverb'), 22: ['Return', 'Reverb'], 23: ['Pan', 'Reverb'] };
const CHORUS = { ...EFFECT('Chorus', 'Chorus'), 22: ['Return', 'Chorus'], 23: ['Pan', 'Chorus'], 24: ['To reverb', 'Chorus'] };

/** A part of a performance or of a mixing. Bytes 1f, 20 and 21 hold switches. */
const PART = {
  0: ['Bank', 'Voice', { bank: true }], 2: ['Program', 'Voice'], 3: ['Receive channel', 'Voice'], 4: ['Mono / poly', 'Voice'],
  '1f': ['Switches 1', 'Receive', { bits: [[0, 'Part', 'Voice'], [1, 'Arpeggio', 'Voice'], [2, 'Control change'], [3, 'Bank select'], [4, 'Program change'], [5, 'Aftertouch'], [6, 'Pitch bend']] }],
  20: ['Switches 2', 'Receive', { bits: [[0, 'Volume / expression'], [1, 'Pan'], [3, 'Sustain'], [5, 'Mod wheel']] }], 21: ['Switches 3', 'Receive', { bits: [[0, 'Foot controller 2'], [1, 'Footswitch'], [2, 'Foot controller 1'], [3, 'Breath'], [4, 'Assign 1'], [5, 'Assign 2'], [6, 'Ribbon']] }],
  5: ['Velocity limit low', 'Limits'], 6: ['Velocity limit high', 'Limits'], 7: ['Note limit low', 'Limits'], 8: ['Note limit high', 'Limits'],
  9: ['Pitch bend up', 'Play mode'], a: ['Pitch bend down', 'Play mode'], b: ['Velocity depth', 'Play mode'], c: ['Velocity offset', 'Play mode'], '1a': ['Portamento', 'Play mode'], '1b': ['Portamento time', 'Play mode'], '1c': ['Portamento mode', 'Play mode'],
  d: ['Volume', 'Output'], e: ['Pan', 'Output'], 24: ['Voice element pan', 'Output'], 12: ['Reverb send', 'Output'], 13: ['Chorus send', 'Output'], 15: ['Dry level', 'Output'], '1e': ['Output', 'Output'],
  16: ['Note shift', 'Tone'], 10: ['Detune', 'Tone'], 17: ['Cutoff', 'Filter offset'], 18: ['Resonance', 'Filter offset'], 23: ['Attack', 'Amplitude EG offset'], 25: ['Decay', 'Amplitude EG offset'], 22: ['Sustain', 'Amplitude EG offset'], 26: ['Release', 'Amplitude EG offset'],
  28: ['EG attack', 'Filter offset'], '2a': ['EG decay', 'Filter offset'], 27: ['EG sustain', 'Filter offset'], '2b': ['EG release', 'Filter offset'], '2c': ['EG depth', 'Filter offset'],
  '2e': ['Low frequency', 'Part EQ'], 30: ['Low gain', 'Part EQ'], 32: ['Mid frequency', 'Part EQ'], 34: ['Mid gain', 'Part EQ'], 35: ['Mid resonance', 'Part EQ'], 36: ['High frequency', 'Part EQ'], 38: ['High gain', 'Part EQ'],
};
/** An audio input: the A/D input, or one of the four mLAN inputs. */
const AUDIO = { 0: ['Mono / stereo', 'Input'], 1: ['Volume', 'Input'], 2: ['Pan', 'Input'], 3: ['Reverb send', 'Input'], 4: ['Chorus send', 'Input'], 6: ['Dry level', 'Input'], 7: ['Output', 'Input'] };
const BANDS = ['Low', 'Low mid', 'Mid', 'High mid', 'High'];
const MASTER_EQ = { 3: ['Low shape', 'Master EQ'], 13: ['High shape', 'Master EQ'], ...each([0, 1, 2, 3, 4], (i) => ({ [hx(4 * i + 1)]: [`${BANDS[i]} frequency`, 'Master EQ'], [hx(4 * i)]: [`${BANDS[i]} gain`, 'Master EQ'], [hx(4 * i + 2)]: [`${BANDS[i]} Q`, 'Master EQ'] })) };
const MASTER_EFFECT = { 22: ['Switch', 'Master effect'], ...EFFECT('Master effect', 'Master effect') };
const PART_COMMON = {
  14: COMMON[14], 16: COMMON[16], 17: COMMON[17], 28: COMMON[28], '1f': COMMON['1f'], '1d': COMMON['1d'], '1e': COMMON['1e'], 19: COMMON[19], '1a': COMMON['1a'], '1b': COMMON['1b'], '1c': COMMON['1c'], 18: COMMON[18], 26: COMMON[26], 20: COMMON[20], 21: COMMON[21], 22: COMMON[22], 24: COMMON[24],
  11: ['Output switch', 'Arpeggio'], 12: ['Transmit channel', 'Arpeggio'], ...each([0, 1, 2, 3, 4], (i) => ({ [hx(0x2a + 2 * i)]: COMMON[hx(0x2a + 2 * i)] })),
  ...Object.fromEntries(['34', '37', '38', '39', '3a', '3b', '3d', '3e', '3f', '41', '42', '43', '44', '45', '46', '47', '48', '49', '4a'].map((k) => [k, COMMON[k]])),
  52: ['Volume', 'Level'], 35: ['Pan', 'Level'], 55: ['Reverb send', 'Level'], 56: ['Chorus send', 'Level'], 54: ['Portamento', 'Level'], 53: ['Portamento time', 'Level'],
  58: ['Assign 1', 'Controllers'], 59: ['Assign 2', 'Controllers'], '5a': ['Breath', 'Controllers'], '5b': ['Foot controller 2', 'Controllers'], '5c': ['Foot controller 1', 'Controllers'], '5d': ['Ribbon mode', 'Controllers'], '5e': ['Ribbon', 'Controllers'],
  60: ['Insertion switches', 'Insertion effects', { bits: 'parts' }], 64: ['Plug-in effect part', 'Insertion effects'],
};
/** The master effect has 8 types; each has its own four knobs. */
export const MASTER_TYPES = [[0x02, 72, 'Control Delay'], [0x09, 16, 'V Distortion'], [0x0a, 80, 'Multi Band Comp'], [0x0d, 0, 'Lo-Fi'], [0x0e, 64, 'Isolator'], [0x0e, 80, 'Slice'], [0x0f, 112, 'Ring Modulator'], [0x0f, 120, 'Dynamic Filter']];

const SYSTEM = {
  0: ['Volume', 'General'], 1: ['Note shift', 'General'], 2: ['Tune', 'General'], 11: ['Breath curve', 'General'], '1f': ['Power on mode', 'General'], '1e': ['Auto load', 'General'], 6: ['Controller reset', 'General'],
  8: ['Octave', 'Keyboard'], 7: ['Transpose', 'Keyboard'], 12: ['Velocity curve', 'Keyboard'], 13: ['Fixed velocity', 'Keyboard'],
  '1b': ['Master effect', 'Effects on'], '1c': ['Insertion effects', 'Effects on', { bits: [[0, 'Insertion'], [1, 'Plug-in insertion']] }], '1a': ['System effects', 'Effects on', { bits: [[0, 'Reverb'], [1, 'Chorus']] }],
  25: ['Audio input', 'Inputs and outputs'], e: ['L&R gain', 'Inputs and outputs'], f: ['Assignable L&R gain', 'Inputs and outputs'], 10: ['Output gain', 'Inputs and outputs', { bits: [0, 1, 2, 3, 4, 5, 6].map((i) => [i, `Gain ${2 * i + 1}&${2 * i + 2}`]) }],
  a: ['Basic receive channel', 'MIDI'], b: ['Keyboard transmit channel', 'MIDI'], 15: ['Bank select', 'MIDI'], 16: ['Program change', 'MIDI'], 17: ['Control change mode', 'MIDI'], 9: ['Local control', 'MIDI'], 19: ['MIDI connection', 'MIDI'], 18: ['Thru port', 'MIDI'], 20: ['Bulk dump interval', 'MIDI'],
  34: ['Output switch', 'Voice mode arpeggio'], 35: ['Transmit channel', 'Voice mode arpeggio'], 32: ['Arpeggio switch', 'Controllers'], 33: ['Arpeggio hold', 'Controllers'],
  '2d': ['Assign A', 'Controllers'], '2a': ['Assign A moves', 'Controllers'], '2e': ['Assign B', 'Controllers'], '2b': ['Assign B moves', 'Controllers'], 31: ['Footswitch', 'Controllers'], '3b': ['Sustain pedal', 'Controllers'],
  36: ['Assign 1', 'Voice mode controllers'], 37: ['Assign 2', 'Voice mode controllers'], 38: ['Breath', 'Voice mode controllers'], '3a': ['Foot controller 1', 'Voice mode controllers'], 39: ['Foot controller 2', 'Voice mode controllers'], 30: ['Ribbon', 'Voice mode controllers'], '2f': ['Ribbon mode', 'Voice mode controllers'],
};
export const LABELS = {
  // ---------------------------------------------------------------- normal voice
  407000: COMMON,
  400000: {
    1: ['Volume', 'Level'], b: ['Reverb send', 'Level'], c: ['Chorus send', 'Level'], 3: ['Mono / poly', 'Play mode'], 2: ['Key assign', 'Play mode'], 4: ['Micro tuning', 'Play mode'], f: ['Tuning root', 'Play mode'], 5: ['Pitch bend up', 'Play mode'], 6: ['Pitch bend down', 'Play mode'],
    8: ['Switch', 'Portamento'], 9: ['Time', 'Portamento'], 7: ['Mode', 'Portamento'], a: ['Time mode', 'Portamento'], 10: ['Legato slope', 'Portamento'],
  },
  400040: { 0: ['Insertion connection', 'Insertion effects'] },
  400100: REVERB, 400200: CHORUS, 400300: EFFECT('Insertion A', 'Insertion A'), 400400: EFFECT('Insertion B', 'Insertion B'), 400500: SETS,
  400600: {
    1: ['Wave', 'Common LFO'], 2: ['Speed', 'Common LFO'], 4: ['Tempo sync', 'Common LFO'], 3: ['Tempo speed', 'Common LFO'], 9: ['Key on reset', 'Common LFO'], 25: ['Random speed', 'Common LFO'],
    5: ['Delay', 'Common LFO'], 6: ['Fade in', 'Common LFO'], 7: ['Hold', 'Common LFO'], 8: ['Fade out', 'Common LFO'], 0: ['Phase', 'Common LFO'],
    a: ['Box 1 destination', 'LFO destinations'], b: ['Box 1 depth', 'LFO destinations'], d: ['Box 2 destination', 'LFO destinations'], e: ['Box 2 depth', 'LFO destinations'], 10: ['Box 3 destination', 'LFO destinations'], 11: ['Box 3 depth', 'LFO destinations'],
    13: ['Steps', 'LFO user wave'], 14: ['Slope', 'LFO user wave'], ...each(Array.from({ length: 16 }, (_, i) => i), (i) => ({ [hx(0x15 + i)]: [`Step ${i + 1}`, 'LFO user wave steps'] })),
  },
  410000: {
    0: ['Element', 'Oscillator'], 1: ['Wave bank', 'Oscillator'], 2: ['User wave high', 'Oscillator'], 3: ['Wave', 'Oscillator'], 16: ['Insertion', 'Oscillator'], 11: ['Key on delay', 'Oscillator'], 12: ['Delay tempo sync', 'Oscillator'], '1c': ['Delay tempo', 'Oscillator'],
    c: ['Note limit low', 'Limits'], d: ['Note limit high', 'Limits'], e: ['Velocity limit low', 'Limits'], f: ['Velocity limit high', 'Limits'], 10: ['Velocity cross fade', 'Limits'],
    8: ['Pan', 'Amplitude'], a: ['Alternate pan', 'Amplitude'], 9: ['Random pan', 'Amplitude'], b: ['Scaling pan', 'Amplitude'],
    '1d': ['Half damper', 'Oscillator'], 18: ['Controller sets', 'Oscillator', { bits: 'set' }], '1a': ['Common LFO boxes', 'Oscillator', { bits: 'box' }],
  },
  410020: {
    0: ['Level', 'Amplitude'], 1: ['Velocity level', 'Amplitude velocity'], 2: ['Velocity curve', 'Amplitude velocity'], e: ['Velocity to EG time', 'Amplitude velocity'], d: ['EG time segment', 'Amplitude velocity'],
    4: ['Attack time', 'Amplitude EG'], 5: ['Decay 1 time', 'Amplitude EG'], 6: ['Decay 2 time', 'Amplitude EG'], 7: ['Release time', 'Amplitude EG'], '1e': ['Half damper time', 'Amplitude EG'], 8: ['Initial level', 'Amplitude EG'], 9: ['Attack level', 'Amplitude EG'], a: ['Decay 1 level', 'Amplitude EG'], b: ['Sustain level', 'Amplitude EG'],
    f: ['Level key follow', 'Amplitude key follow'], '1c': ['EG time key follow', 'Amplitude key follow'], '1d': ['EG time center key', 'Amplitude key follow'], ...scale('Amplitude scaling', 0x10, true),
  },
  420000: {
    0: ['Coarse', 'Pitch'], 1: ['Fine', 'Pitch'], '1d': ['Fine scaling', 'Pitch'], 4: ['Random', 'Pitch'],
    2: ['Velocity pitch', 'Pitch velocity'], 16: ['Velocity to EG time', 'Pitch velocity'], 15: ['EG time segment', 'Pitch velocity'], 17: ['Velocity to EG depth', 'Pitch velocity'], 18: ['Velocity curve', 'Pitch velocity'],
    ...eg('Pitch EG', TIMES, LEVELS, 5), 14: ['EG depth', 'Pitch EG'],
    19: ['Pitch key follow', 'Pitch key follow'], '1a': ['Pitch center key', 'Pitch key follow'], '1b': ['EG time key follow', 'Pitch key follow'], '1c': ['EG time center key', 'Pitch key follow'],
  },
  430000: {
    0: ['Type', 'Filter'], 1: ['Cutoff', 'Filter'], 5: ['Resonance', 'Filter'], a: ['Distance', 'Filter'], c: ['Gain', 'Filter'], 7: ['HPF cutoff', 'Filter'], '2f': ['HPF key follow', 'Filter'],
    3: ['Velocity cutoff', 'Filter velocity'], 6: ['Velocity resonance', 'Filter velocity'], '1f': ['Velocity to EG time', 'Filter velocity'], '1e': ['EG time segment', 'Filter velocity'], 20: ['Velocity to EG depth', 'Filter velocity'], 21: ['Velocity curve', 'Filter velocity'],
    ...eg('Filter EG', TIMES, LEVELS, 0xe), '1d': ['EG depth', 'Filter EG'],
    22: ['Cutoff key follow', 'Filter key follow'], 30: ['EG time key follow', 'Filter key follow'], 31: ['EG time center key', 'Filter key follow'], ...scale('Filter scaling', 0x23, true),
  },
  440000: { 0: ['Type', 'Element EQ'], 1: ['Q', 'Element EQ'], 2: ['Low frequency', 'Element EQ'], 4: ['Low gain', 'Element EQ'], 5: ['High frequency', 'Element EQ'], 7: ['High gain', 'Element EQ'] },
  440040: { 0: ['Wave', 'Element LFO'], 3: ['Speed', 'Element LFO'], 1: ['Key on reset', 'Element LFO'], 2: ['Key on delay', 'Element LFO'], 7: ['Fade in time', 'Element LFO'], 4: ['Amplitude modulation', 'Element LFO'], 5: ['Pitch modulation', 'Element LFO'], 6: ['Filter modulation', 'Element LFO'] },
  440050: { 0: ['Common LFO phase offset', 'Common LFO amount'], 1: ['Box 1 ratio', 'Common LFO amount'], 2: ['Box 2 ratio', 'Common LFO amount'], 3: ['Box 3 ratio', 'Common LFO amount'] },
  // ---------------------------------------------------------------- drum voice
  467000: COMMON,
  460000: { 0: ['Volume', 'Level'], 4: ['Reverb send', 'Level'], 5: ['Chorus send', 'Level'], 2: ['Pitch bend up', 'Play mode'], 3: ['Pitch bend down', 'Play mode'] },
  460040: { 0: ['Insertion connection', 'Insertion effects'], 1: ['Insertion reverb send', 'Insertion effects'], 2: ['Insertion chorus send', 'Insertion effects'] },
  460100: REVERB, 460200: CHORUS, 460300: EFFECT('Insertion A', 'Insertion A'), 460400: EFFECT('Insertion B', 'Insertion B'), 460500: SETS,
  470000: {
    0: ['Key', 'Oscillator'], 1: ['Sound', 'Oscillator'], 6: ['Wave', 'Oscillator'], 8: ['Voice', 'Oscillator'],
    11: ['Insertion', 'Output'], e: ['Reverb send', 'Output'], f: ['Chorus send', 'Output'], 12: ['Output', 'Output'],
    4: ['Assign mode', 'Play mode'], 3: ['Receive note off', 'Play mode'], 5: ['Alternate group', 'Play mode'], b: ['Pan', 'Amplitude'], d: ['Alternate pan', 'Amplitude'], c: ['Random pan', 'Amplitude'],
  },
  470020: { 0: ['Level', 'Amplitude'], 1: ['Velocity level', 'Amplitude'], 3: ['Attack time', 'Amplitude EG'], 4: ['Decay 1 time', 'Amplitude EG'], 9: ['Decay 1 level', 'Amplitude EG'], 5: ['Decay 2 time', 'Amplitude EG'] },
  480000: { 0: ['Coarse', 'Pitch'], 1: ['Fine', 'Pitch'], 2: ['Velocity pitch', 'Pitch'] },
  490000: { 1: ['LPF cutoff', 'Filter'], 3: ['Velocity cutoff', 'Filter'], 4: ['LPF resonance', 'Filter'], 6: ['HPF cutoff', 'Filter'] },
  '4a0000': { 0: ['Type', 'Key EQ'], 1: ['Q', 'Key EQ'], 2: ['Low frequency', 'Key EQ'], 4: ['Low gain', 'Key EQ'], 5: ['High frequency', 'Key EQ'], 7: ['High gain', 'Key EQ'] },
  // ---------------------------------------------------------------- performance, mixing
  300300: EFFECT('Audio input insertion A', 'Audio input insertion A'), 300400: EFFECT('Audio input insertion B', 'Audio input insertion B'), 360300: EFFECT('Audio input insertion A', 'Audio input insertion A'), 360400: EFFECT('Audio input insertion B', 'Audio input insertion B'),
  300000: { c: COMMON.c, d: COMMON.d, ...PART_COMMON }, 301000: MASTER_EQ, 301100: MASTER_EFFECT, 300100: REVERB, 300200: CHORUS, 310000: PART, 316000: PART, 344000: AUDIO,
  360000: PART_COMMON, 361000: MASTER_EQ, 361100: MASTER_EFFECT, 360100: REVERB, 360200: CHORUS, 370000: PART, 376000: PART, 384000: AUDIO,
  // ---------------------------------------------------------------- master
  330000: { d: ['Mode', 'Memory'], e: ['Bank', 'Memory', { bank: true }], 10: ['Program', 'Memory'], 11: ['Zones', 'Memory'], 12: ['Knobs and sliders', 'Memory'] },
  320000: {
    0: ['Transmit', 'Zone', { zone: true }], 1: ['Octave', 'Zone'], 2: ['Transpose', 'Zone'], 3: ['Note limit low', 'Zone'], 4: ['Note limit high', 'Zone'],
    7: ['Volume', 'Sound'], 8: ['Pan', 'Sound'], 9: ['Bank MSB', 'Sound'], a: ['Bank LSB', 'Sound'], b: ['Program', 'Sound'], e: ['Slider controller', 'Sound'], f: ['Knob controller', 'Sound'],
    5: ['Switches 1', 'Transmit', { bits: [[0, 'Bank to the sounds'], [1, 'Program to the sounds'], [2, 'Ribbon']] }],
    c: ['Switches 2', 'Transmit', { bits: [[0, 'Volume'], [1, 'Pan'], [3, 'Bank to MIDI'], [4, 'Program to MIDI'], [6, 'Pitch bend'], [5, 'Aftertouch'], [2, 'Sustain']] }],
    d: ['Switches 3', 'Transmit', { bits: [[4, 'Mod wheel'], [2, 'Foot controller 1'], [0, 'Foot controller 2'], [1, 'Footswitch'], [6, 'Knob'], [5, 'Slider'], [3, 'Breath']] }],
  },
  // ---------------------------------------------------------------- system
  '000000': SYSTEM, '002000': MASTER_EQ, '002100': MASTER_EFFECT,
  '002200': each(MASTER_TYPES, (m, i) => each([0, 1, 2, 3], (k) => ({ [hx(4 * i + k)]: [`${m[2]} knob ${k + 1}`, 'Master effect knobs', { mefKnob: i }] }))),
};
/** The labels of a unit: those above with its changes, { block: { offset: entry, or null for a byte its pages do not have } }. */
export function changedLabels(change = {}) {
  const out = { ...LABELS };
  for (const [base, rows] of Object.entries(change)) out[base] = Object.fromEntries(Object.entries({ ...LABELS[base], ...rows }).filter(([, v]) => v));
  return out;
}
/** What an arpeggio button chooses, as offsets without an entry: a unit with no such buttons. */
export const NO_ARP_BUTTONS = Object.fromEntries([0, 1, 2, 3, 4].map((i) => [hx(0x2a + 2 * i), null]));
