// Korg DW-6000 (1984): six-voice keyboard, eight digital waves, an analog filter and a chorus. The editor is korg-dw8000-def.js with
// this unit's own programs and messages (korg-dw6000-params.js).
import { dwDevice } from './korg-dw8000-def.js';
import * as P from './korg-dw6000-params.js';
import { toCommon, fromCommon } from './korg-dw6000-translate.js';

export default dwDevice({
  id: 'korg-dw6000', name: 'DW-6000', P, toCommon, fromCommon, scanSeconds: 6, coverage: 'For the system 840805.',
  waves: P.WAVES, unison: [2], heardOn: 0, // it sends its program changes on channel 1
  layout: ['osc1', 'osc2', 'noise', 'vcf', 'chorus', 'assign', 'vcfEg', 'vcaEg', 'mg', 'joy', 'porta'],
  unitSetup: [
    { name: 'MIDI enable', value: '2', where: 'Parameter 82', required: true, need: 'everything but notes.', more: 'On 1 the unit takes notes only: no program changes, controllers or editing.' },
    { name: 'MIDI channel', value: 'the channel selected here', where: 'Parameter 81', required: true, need: 'selecting and reading programs.', more: 'Omni is on after every power-on, and then any channel works. Edits carry no channel.' },
    { name: 'WRITE switch', value: 'ENABLE', where: 'Rear panel', required: true, need: 'Store.', when: 'only to store', more: 'On DISABLE the unit refuses every store. Editing works.' },
  ],
  midiNotes: [
    'Notes 24 to 108 without velocity, pitch bend; controllers 1 (OSC modulation), 2 (VCF modulation), 7 volume, 64 damper, 65 portamento, 123 to 127 modes.',
    'Program change 1-64 selects 11-88; higher numbers start again at 11. The same number again reloads the program.',
    'It always sends on channel 1, and its editing messages carry no channel: two DW-6000s on one cable take the same edits.',
    'The DW-6000 sends no parameter changes: after editing on its panel press Get from device.',
  ],
});
