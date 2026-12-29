// Polyend Synth: a patch as the editor's controls (polyend-patch-sound.js) with the unit's ten engines.
import * as X from './polyend-synth-protocol.js';
import { patchControls } from './polyend-patch-sound.js';

export const FULL_NAMES = { ACD: 'Acid', FAT: 'Supersaws', WAVS: 'Wavetable', VAP: 'Virtual analog', WTFM: 'Wavetable FM', PMD: 'Physical modelling', PHZ: 'Phase distortion', GRAIN: 'Granular', DWA: 'Sample player', DIRT: 'Shaped oscillator' };
const HELP = {
  Sync: { LFO: 'On: the speed is a part of the tempo', Oscillator: 'Oscillator 2 starts again with each cycle of oscillator 1' },
  Retrigger: 'When the LFO starts again', 'Note Track': 'How much the note moves the cutoff', Type: 'LP low-pass, HP high-pass, BP band-pass; 12 or 24 dB',
  'Shape 1': { VAP: 'From triangle to saw to square' }, 'Shape 2': { VAP: 'From triangle to saw to square' }, 'Mix Env Amt': 'How much an envelope moves the mix. It is on no page of the Synth.',
};
const ORDER = ['Patch', 'Oscillator', 'Sample', 'Exciter', 'Resonator', 'Filter', 'Feedback', 'Amp envelope', 'Exciter envelope', 'Filter envelope', 'Aux envelope', 'LFO', 'LFO 1', 'LFO 2', 'Modulation'];
export const {
  engineLabel, setWaves, setEngine, labelOf, effectParams, PARAMS, SECTIONS, LAYOUT, MACRO_NAMES, byController, init,
} = patchControls(X, { FULL_NAMES, HELP, order: ORDER, engineHelp: 'A new engine starts with its own start values. Live changes reach the Synth only when the same engine plays there.' });
