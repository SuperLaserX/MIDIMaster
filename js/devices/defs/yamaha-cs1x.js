// Yamaha CS1x Control Synthesizer, from its Data List and owner's manual. docs/devices/yamaha-cs1x.md.
import * as D from './yamaha-cs1x-data.js';
import { CS1X_XG } from './yamaha-cs1x-xg.js';
import { csEditor } from './yamaha-cs1x-common.js';

const { def, _test } = csEditor({
  id: 'yamaha-cs1x', name: 'CS1x', model: 0x4b, X: CS1X_XG, D, eq: false, arpeggios: 32, arpNamed: 30, curves: 8, maxCc: 95, foot: [16, 11], identity: [0x10, 2],
  knobs: ['Attack', 'Release', 'Assign 1', 'Cutoff', 'Resonance', 'Assign 2'], knobCc: [74, 71, 73, 72, 17, 18], modes: [[1, 'Multi (XG)'], [3, 'Performance']],
  banks: [{ id: 65, label: 'User', high: 0 }, { id: 64, label: 'Preset', names: D.PRESETS[0] }],
  coverage: 'Edits the CS1x live: performances of up to four layers with their effects, arpeggiator, knobs and scenes, the system settings, and in Multi mode the 16 parts, the effects and two drum setups. Reads and stores the 128 user performances. Made from the Yamaha documents, not checked on a unit.',
});
export default def;
export { _test };
