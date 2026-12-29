// E-mu Proteus FX: the Proteus/1 with a second sound set, 512 presets and two effects. The family module does the work
// (emu-proteus-common.js). Its own part is from its owner's manual only (docs/devices/emu-proteusfx.md): never called full.
import { proteusDevice } from './emu-proteus-common.js';
import { MODELS } from './emu-proteus-models.js';
import { INSTRUMENTS } from './emu-proteus-fw.js';
import { layoutFor } from './emu-proteus-params.js';
import { PRESETS } from './emu-proteusfx-data.js';

export default proteusDevice({
  ...MODELS[1], id: 'emu-proteusfx', name: 'Proteus FX', fx: true, fromDocs: true, layout: layoutFor(512, INSTRUMENTS, [0, 2]), presets: PRESETS,
  saw: 'Sawtooth', square: 'Square Wave', version: '100',
  doc: 'The two effects are edited too. Not covered: viewing angle and demo (not reachable over MIDI).',
});
