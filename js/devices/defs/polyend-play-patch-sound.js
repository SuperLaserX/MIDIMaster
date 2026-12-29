// Polyend Play+: a patch of its synthesizers as the editor's controls (polyend-patch-sound.js), with the pages of the unit's own screen as groups.
import X from './polyend-play-patch.js';
import { patchControls } from './polyend-patch-sound.js';

const DRUMS = ['Kick', 'Tom', 'Snare', 'Hihat', 'Cymbal', 'Percussion'];
export const FULL_NAMES = { ACD: 'Acid', FAT: 'Supersaws', VAP: 'Virtual analog', WTFM: 'Wavetable FM', PERC: 'Drum kit', DIRT: 'Shaped oscillator' };
const HELP = {
  Sync: { LFO: 'On: the speed is a part of the tempo', Oscillator: 'Oscillator 2 starts again with each cycle of oscillator 1' }, Retrigger: 'When the LFO starts again', 'Note Track': 'How much the note moves the cutoff',
  Type: 'LP low-pass, HP high-pass, BP band-pass; 12 or 24 dB', 'Shape 1': { VAP: 'From triangle to saw to square' }, 'Shape 2': { VAP: 'From triangle to saw to square' },
  'Mix Env Amt': 'How much an envelope moves the mix. It is on no page of the unit.', 'Body/Snap Mix': '-1: only the body; 1: only the snap', 'Tone/Noise Mix': '-1: only the tone; 1: only the noise', 'Impact/Body Mix': '-1: only the impact; 1: only the body',
};
const ORDER = (kit) => ['Patch', 'Oscillator', 'Shaper', 'Filter', 'Amp envelope', 'Filter envelope', 'Envelope 1', 'Envelope 2', 'LFO', 'LFO 1', 'LFO 2', 'Modulation', 'Voice', ...kit,
  ...DRUMS.map((n) => `Mixer: ${n}`), 'FX'];
/** The controls of a codec. The groups of the six drums hold their keys, as the unit writes them: Kick (C4). */
export function playControls(codec) {
  const kit = [...new Set(codec.ENGINES.find((e) => e.name === 'PERC').specs.map((s) => s.group))], keys = DRUMS.map((n) => kit.find((g) => g?.startsWith(`${n} (`)));
  return patchControls(codec, { FULL_NAMES, HELP, order: ORDER(keys), engineHelp: 'A new engine starts with its own start values' });
}
export const { engineLabel, PARAMS, SECTIONS, LAYOUT, MACRO_NAMES } = playControls(X);
