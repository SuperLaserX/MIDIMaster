// What the Yamaha S90 and the MOTIF-RACK share beside the Motif ES line: the places of a sound's common settings and some value texts.
import { choice } from './yamaha-motif-show.js';

const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], from = (n) => [...KEYS.slice(n), ...KEYS.slice(0, n)];
const TUNINGS = ['Equal temperament', ...KEYS.map((k) => `Pure major ${k}`), ...from(9).map((k) => `Pure minor ${k}`), 'Werckmeister', 'Kirnberger', 'Vallotti & Young', '1/4 shift', '1/4 tone', '1/8 tone', 'Indian'];
const FILTERS = ['LPF24D', 'LPF24A', 'LPF18', 'LPF18s', 'LPF12', 'LPF6', 'HPF24D', 'HPF12', 'BPF12D', 'BPF12s', 'BPF6', 'BPFw', 'BEF12', 'BEF6', 'Dual LPF', 'Dual HPF', 'Dual BPF', 'Dual BEF', 'LPF12 + HPF12', 'LPF12 + BPF6', 'HPF12 + BPF6', 'thru'];
export const S90_FORMATS = {
  tuning90: choice(TUNINGS), portaTime90: choice(['rate', 'time']), filter90: choice(FILTERS),
  source: { options: () => ['Pitch bend', 'Mod wheel', null, 'Aftertouch', 'Foot controller 2', 'Footswitch', 'Foot controller 1', 'Breath', 'Assign 1', 'Assign 2'].map((t, i) => [i, t]).filter(([, t]) => t) },
};

/** Offsets of a sound's own settings: 'hex offset': [label, group]. */
export const OFFSETS = { 39: ['Attack', 'Amplitude EG offset'], 27: ['Decay', 'Amplitude EG offset'], 28: ['Sustain', 'Amplitude EG offset'], '3a': ['Release', 'Amplitude EG offset'], 37: ['Cutoff', 'Filter offset'], 38: ['Resonance', 'Filter offset'], '2d': ['EG depth', 'Filter offset'], 29: ['EG attack', 'Filter offset'], '2a': ['EG decay', 'Filter offset'], '2b': ['EG release', 'Filter offset'] };
/** The common settings of a sound. */
export const COMMON = {
  13: ['Bank', 'Arpeggio'], 14: ['Type', 'Arpeggio'], 15: ['Switch', 'Arpeggio'], 16: ['Hold', 'Arpeggio'], 22: ['Tempo', 'Arpeggio'], '1c': ['Key mode', 'Arpeggio'], '1d': ['Velocity mode', 'Arpeggio'],
  18: ['Note limit low', 'Arpeggio limits'], 19: ['Note limit high', 'Arpeggio limits'], '1a': ['Velocity limit low', 'Arpeggio limits'], '1b': ['Velocity limit high', 'Arpeggio limits'],
  17: ['Unit multiply', 'Arpeggio play effects'], '1e': ['Velocity rate', 'Arpeggio play effects'], 20: ['Gate time rate', 'Arpeggio play effects'],
  24: ['Control slider function', 'Control sliders'], 25: ['Pan', 'Level'], 26: ['Chorus control', 'Control sliders'], '2e': ['Assign A', 'Control sliders'], '2f': ['Assign B', 'Control sliders'], 35: ['Assign 1', 'Control sliders'], 36: ['Assign 2', 'Control sliders'], ...OFFSETS,
  31: ['Low', 'Equalizer'], 32: ['Low mid', 'Equalizer'], 33: ['High mid', 'Equalizer'], 34: ['High', 'Equalizer'],
};
export const SOUND = { c: ['Main category', 'Category'], d: ['Sub category', 'Category'] };
