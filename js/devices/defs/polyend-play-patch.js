// Polyend Play+ 1.3.0: the .patch files of its three synthesizers (six engines). The codec is that of the Synth (polyend-patch-codec.js); compared
// with the unit's own program (tools/polyend/check_play_patch.mjs). docs/devices/polyend-play.md.
//
// After the macros the unit writes field 9, an arpeggiator and 64 empty steps that it never reads. Fields 2 to 5 of its files are what
// happened to be in its memory; it never reads those either.
import { patchCodec } from './polyend-patch-codec.js';
import { ENGINES, LISTS } from './polyend-play-patch-data.js';

const STEP = [0x12, 0x12, 0x12, 0x10, ...Array(16).fill(0)], ARP = [0x0a, 8, 0x12, 4, 8, 3, 0x10, 1, 0x1a, 0], SIZE = 64 * STEP.length;
const NINE = [...ARP, 0x12, (SIZE & 127) | 128, SIZE >> 7, ...Array.from({ length: 64 }, () => STEP).flat()];
/** What the macros of a new patch move: by the names that the unit gives them. */
function startMoves(at, e) {
  const like = (n, i) => e.specs.find((s) => s.name.startsWith(n) && (!i || s.group?.startsWith(i)))?.name, group = e.specs.find((s) => s.group?.startsWith('Percussion ('))?.group;
  if (e.name === 'PERC') return [[[at(['Model', group]), 0.5]], [[at('Wave Mod'), 0.5]], [[at('Tone'), 0.5]], [[at('Transient Timbre'), 0.5]], [[at(like('EQ High')), 0.5]], [[at('Decay Shape'), 0.5]], [], []];
  const first = at('Shape 1', 'Shape', 'Fatness', 'Square Mix', 'Ratio 1'), of = { Attack: [[at(['Attack', 'Amp envelope']), 0.5]], 'Decay/Release': [[at(['Decay', 'Amp envelope']), 0.5], [at(['Release', 'Amp envelope']), 0.5]], 'Oscillator Mix': [[at('Square Mix'), 0.5]], Experiment: [[at('Noise Mix'), 0.5]], 'Filter Cutoff': [[at('Cutoff'), 1]], 'Filter Resonance': [[at('Resonance'), 1]], 'Filter Env Amount': [[at('Env Amt'), 1]] };
  return Array.from({ length: 8 }, (_, k) => (k === 6 ? [[at('Volume'), 0.5]] : k === 7 ? [] : of[e.macros[k]] ?? [[k === 2 || k === 0 ? first : at('Warp', 'Mix', 'LFO Amt'), 0.5]]));
}
/** The codec for the engines of one unit: the Tracker Mini and the Tracker+ have five of the six (polyend-tracker-patch.js). */
export const playCodec = (engines) => patchCodec({
  ENGINES: engines, LISTS, VALUES: 84, TAIL: [0x4a, (NINE.length & 127) | 128, NINE.length >> 7, ...NINE], oneRange: true, startMoves, startNames: ['Timbre', 'Movement', 'Oscillator'],
  FIXED_MACROS: { 6: 'Velocity', 7: 'Pressure' }, // the unit names these two itself
});
export default playCodec(ENGINES);
