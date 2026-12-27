// Behringer Modulizer Pro DSP1224P: editor (docs/devices/behringer-dsp1224p.md; shared parts in behringer-dsp-kit.js).
import { makeDsp } from './behringer-dsp-kit.js';

const { def, test } = makeDsp({
  key: '1224', name: 'DSP1224P', storeAt: 'page "S", set to 1',
  coverage: 'Edits the preset that plays (24 algorithms with all their settings, EQ, mix), the 100 presets with Put back, and the settings of the unit. Checked with its own software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI channel', value: '1 to 16 (not -)', where: 'MIDI menu (IN/OUT and EDIT keys, 2 seconds), page "c"', need: 'every message. The editor finds the channel by itself.', required: true },
    { name: 'Controllers', value: '3', where: 'MIDI menu, page "C"', need: 'every edit, and knobs that move the page.', required: true, more: '1 only receives: the page does not follow the knobs of the unit.' },
    { name: 'Program changes', value: '3', where: 'MIDI menu, page "P"', need: 'Play in the list of presets.' },
    { name: 'Store enable', value: '1', where: 'MIDI menu, page "S"', need: 'Store. The unit switches it off at every power on.', when: 'to store presets' },
  ],
  page: 'The editor reads the stored preset that is selected. The unit cannot send edits that are not stored yet: store them first.',
  slotsNote: 'Store sends the preset and stores it at once: it also becomes the one that plays. Presets have no names in the unit: the list shows their algorithms.',
  unit: [
    { key: 'in', cc: 61, group: 'Output', label: 'Effect', options: [[0, 'Out (bypass)'], [1, 'In']], init: 1, from: (s) => s[0] & 1 },
    { key: 'intMix', cc: 62, group: 'Output', label: 'Mix', options: [[0, 'External (effect only)'], [1, 'Internal']], init: 1, from: (s) => (s[0] >> 1) & 1, help: 'External: for the effect loop of a mixer.' },
  ],
  statusOf: (u) => [u[0] | (u[1] << 1)],
  notes: [
    'The unit takes controllers 50 to 62 and program changes 0 to 99. CC 56 is the modulation controller: it sets the speed while the LFO speed is 0. It is not stored.',
    'SysEx F0 00 20 32 40 04 <request> F7, not in its manual: 40 identity, 44 meters, 45 state, 4F the whole memory.',
    'The unit takes a whole-memory message only while page "d1" of its MIDI menu waits for it. The editor stores the presets one by one instead.',
  ],
});
export default def;
export const _test = test;
