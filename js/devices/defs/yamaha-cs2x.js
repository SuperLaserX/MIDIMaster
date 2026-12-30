// Yamaha CS2x Control Synthesizer, from its Data List and owner's manual. docs/devices/yamaha-cs1x.md.
import * as D from './yamaha-cs2x-data.js';
import { CS2X_XG } from './yamaha-cs1x-xg.js';
import { csEditor } from './yamaha-cs1x-common.js';

const { def, _test } = csEditor({
  id: 'yamaha-cs2x', name: 'CS2x', model: 0x63, X: CS2X_XG, D, eq: true, arpeggios: 40, curves: 6, maxCc: 97, foot: [16, 11], identity: [0x4f, 3],
  knobs: ['Attack', 'Decay', 'Release', 'Assign 1', 'HPF cutoff', 'LPF cutoff', 'Resonance', 'Assign 2'], knobCc: [73, 80, 72, 17, 81, 74, 71, 18], modes: [[1, 'Multi (XG)'], [3, 'Performance'], [0, 'TG300B (not edited here)']],
  banks: [{ id: 65, label: 'User 1', high: 0 }, { id: 67, label: 'User 2', high: 8 }, { id: 64, label: 'Preset 1', names: D.PRESETS[0] }, { id: 66, label: 'Preset 2', names: D.PRESETS[1] }],
  coverage: 'Edits the CS2x live: performances of up to four layers with their equalizers, effects, arpeggiator, knobs and scenes, the system settings, and in Multi mode the 16 parts, the effects and two drum setups. Reads and stores the 256 user performances. Made from the Yamaha documents, not checked on a unit.',
});
export default def;
export { _test };
