// Behringer Ultramizer Pro DSP1424P: editor (docs/devices/behringer-dsp1424p.md; shared parts in behringer-dsp-kit.js).
import { makeDsp } from './behringer-dsp-kit.js';

const side = (v) => [[78, v]], mute = (key, cc, group, label, before, bit) => ({ key, cc, group, label, before, options: [[0, 'Plays'], [1, 'Muted']], from: (s) => (s[0] >> bit) & 1 });
const { def, test } = makeDsp({
  key: '1424', name: 'DSP1424P', storeAt: 'page "S", set to 1',
  coverage: 'Edits the preset that plays (Ultramizer, denoiser, exciter, Super Bass, output, for each channel), the 50 presets with Put back, and the settings of the unit. Checked with its own software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI channel', value: '1 to 16 (not -)', where: 'MIDI menu (IN/OUT and PRESET keys, 2 seconds), page "c"', need: 'every message. The editor finds the channel by itself.', required: true },
    { name: 'Controllers', value: '3', where: 'MIDI menu, page "C"', need: 'every edit, and knobs that move the page.', required: true, more: '1 only receives: the page does not follow the knobs of the unit.' },
    { name: 'Program changes', value: '3', where: 'MIDI menu, page "P"', need: 'Play in the list of presets.' },
    { name: 'Store enable', value: '1', where: 'MIDI menu, page "S"', need: 'Store. The unit switches it off at every power on.', when: 'to store presets' },
  ],
  page: 'The editor reads the stored preset that is selected. The unit cannot send edits that are not stored yet: store them first.',
  slotsNote: 'Store sends the preset and stores it at once: it also becomes the one that plays. Presets have no names in the unit: the list shows the processes that work.',
  unit: [
    { key: 'in', cc: 87, group: 'Output', label: 'Process', options: [[0, 'Out (bypass)'], [1, 'In']], init: 1, from: (s) => s[1] & 1 },
    mute('lowL', 84, 'Band mutes', 'Low band, left', side(1), 0), mute('highL', 85, 'Band mutes', 'High band, left', side(1), 1), mute('lowR', 84, 'Band mutes', 'Low band, right', side(2), 2), mute('highR', 85, 'Band mutes', 'High band, right', side(2), 3),
  ],
  statusOf: (u) => [u[1] | (u[2] << 1) | (u[3] << 2) | (u[4] << 3), u[0]],
  notes: [
    'The unit takes controllers 70 to 87 and program changes 0 to 49. CC 78 selects the channel that the others set: 0 both, 1 left, 2 right.',
    'SysEx F0 00 20 32 40 05 <request> F7, not in its manual: 40 identity, 44 meters, 45 state, 4F the whole memory.',
    'The unit takes a whole-memory message only while its MIDI menu waits for it. The editor stores the presets one by one instead.',
  ],
});
export default def;
export const _test = test;
