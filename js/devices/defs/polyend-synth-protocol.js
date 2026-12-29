// Polyend Synth, OS 2.0.1: how the unit writes a value, how it turns controllers into values and back, and its .patch files.
// Everything here is compared with the unit's own program (tools/polyend/check_synth.mjs). docs/devices/polyend-synth.md.
// The patches themselves: polyend-patch-codec.js.
import { patchCodec } from './polyend-patch-codec.js';
import { ENGINES, EFFECTS, LISTS } from './polyend-synth-data.js';

function startMoves(at) {
  const colour = at('Position 1', 'Shape 1', 'Fatness', 'Shape', 'Position', 'Loop Start', 'Timbre', 'PW'), second = at('Shape 2', 'Position 2', 'Brightness', 'Warp', 'Grain Size', 'Loop Width', 'PW LFO', 'Position');
  return [[[colour, 0.5]], [[second, 0.5]], [[at('FM', 'Warp 1', 'Osc1 XMod', 'Noise', 'Noise Mix', 'Density', 'Pan Spread', 'Space'), 0.3]],
    [[at('Cutoff', 'Brightness'), 1]], [[at('Resonance', 'Damping'), 1]], [[at('Env Amount', 'Form'), 1]], [[at('Volume'), 0.5]], []];
}
const X = patchCodec({
  ENGINES, EFFECTS, LISTS, VALUES: 74, TAIL: [0x60, 1], startMoves, startNames: ['Timbre', 'Motion', 'Experiment', 'Brightness', 'Damping', 'Form'], firstSample: { WAVS: 'WAVS/BasicDigital.wav' },
  FIXED_MACROS: { 6: 'Velocity', 7: 'Aftertouch/Pressure' }, // the unit names these two itself and keeps them unipolar
  engineFor: (id, n) => (id === 7 && n === 33 ? 10 : id), // the drum-like DIRT patches that came before 2.0.1 carry the number of PHZ
});
export { ENGINES, EFFECTS, LISTS };
export const {
  VALUES, FIXED_MACROS, POSITIONS, SAMPLES, MACROS, ENTRIES, PATH, NAME, MACRO_NAME, AMOUNT, PATHS_AT, MACROS_AT, NAME_AT, PATCH_BYTES, isEffect, engineOf, valueOf, setValue, nameOf, setName, samplePath, setSamplePath, macroName, setMacroName, isBipolar, setBipolar, NO_TARGET, OPEN, targetOf, amountOf, setTarget, macroEntries, setMacroEntries, specOf, fromKnob, toKnob, ccOf, fromCc, fromUnit, stepFor, inRange, showValue, readValue, writePatch, readPatch, clean, initPatch, macroFromCc,
} = X;
