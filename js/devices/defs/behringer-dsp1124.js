// Behringer Feedback Destroyer Pro DSP1124P: editor (docs/devices/behringer-dsp1124.md; shared parts in behringer-dsp-kit.js).
import { makeDsp } from './behringer-dsp-kit.js';

const SENS = [0, 1, 2, 3, 4, 5, 6].map((v) => [v, `${-3 - v} dB`]);
const { def, test } = makeDsp({
  key: '1124', name: 'DSP1124P', storeAt: 'page "S", set to 1',
  coverage: 'Edits the 24 filters that play, the 10 presets with Put back, and the settings of the unit. Checked with its own software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'MIDI menu, page "c"', need: 'every message. This unit does not tell its channel.', required: true },
    { name: 'Controllers', value: '4', where: 'MIDI menu, page "C"', need: 'reading: only in mode 4 does the unit send its values.', required: true, more: 'Mode 4 is not in the manual. With 3 the editor can send but not read.' },
    { name: 'Program changes', value: '3', where: 'MIDI menu, page "P"', need: 'reading and playing the presets.', required: true },
    { name: 'Store enable', value: '1', where: 'MIDI menu, page "S"', need: 'Store. The unit switches it off at every power on.', when: 'to store presets' },
  ],
  page: 'Filters 1 to 12 of each channel. The unit needs about 8 seconds for a whole preset; one setting is there at once. It sets automatic filters by itself, and they start at 0 dB.',
  slotsNote: 'To read a preset the editor selects it on the unit: edits that are not stored are lost there. Store sends the filters (about 8 seconds) and stores them at once.',
  unit: [
    { key: 'in', cc: 19, group: 'Output', label: 'Filters', options: [[0, 'Total bypass'], [1, 'Out'], [2, 'In']], init: 2, help: 'Total bypass also takes the unit out of the way of the sound.' },
    { key: 'sensL', cc: 17, group: 'Feedback search', label: 'Sensitivity, left', before: [[12, 1]], options: SENS, init: 3, help: 'When the unit takes a tone for feedback.' }, { key: 'sensR', cc: 17, group: 'Feedback search', label: 'Sensitivity, right', before: [[12, 2]], options: SENS, init: 3, help: 'When the unit takes a tone for feedback.' },
  ],
  notes: [
    'The unit takes controllers 9 to 19 and program changes 0 to 9. CC 12 selects the channel, CC 10 the filter, and the others set it.',
    'CC 10 with value 15 (not in the manual, controller mode 4) makes the unit send all its values as controllers. CC 9 and 41 together set the frequency in 601 steps.',
    'The unit has no requests by SysEx. It takes a whole-memory message only while page "d1" of its MIDI menu waits for it.',
  ],
});
export default def;
export const _test = test;
