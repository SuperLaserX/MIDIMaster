// Behringer Virtualizer Pro DSP2024P: editor (docs/devices/behringer-dsp2024p.md; shared parts in behringer-dsp-kit.js).
import { makeDsp } from './behringer-dsp-kit.js';
import { firmwarePresets } from './firmware-presets.js';
import { MODELS } from './behringer-dsp-format.js';

const M = MODELS[2024], ROM = 0x10400, SIZE = 1000;
/** The 100 ROM presets in the program EPROM (128 KB). On the board the data lines D3 and D4 are crossed. */
function findRom(image) {
  if (image.length !== 0x20000) return null;
  const straight = image[0] === 0x02 && image[0x10000] === 0x02, cross = (v) => (v & 0xe7) | ((v & 8) << 1) | ((v & 16) >> 1);
  if (!straight) return null; // (02h reads the same both ways)
  const part = image.slice(ROM, ROM + SIZE);
  for (const p of [Uint8Array.from(part, cross), Uint8Array.from(part)]) if (Array.from({ length: 100 }, (_, n) => p.slice(n * 10, n * 10 + 10)).filter((d) => M.fit(d)).length < 4) return p; // (one preset holds a mix above its own highest value)
  return null;
}
export const firmware = firmwarePresets({ id: 'behringer-dsp2024p', unit: 'DSP2024P', what: 'ROM presets', file: "the DSP2024P's program EPROM (128 KB)", size: SIZE, find: findRom, shipped: () => null });

const { def, test } = makeDsp({
  key: '2024', name: 'DSP2024P', storeAt: 'page STOR, set to ON', firmware,
  coverage: 'Edits the preset that plays (71 algorithms with all their settings, EQ, mix), the 100 user presets with Put back, the ROM presets from your own firmware, and the settings of the unit. Checked with its own software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'CHAN', value: '01 to 16 (not OFF)', where: 'SETUP key, first EDIT control', need: 'every message. The editor finds the channel by itself.', required: true },
    { name: 'CONT', value: 'BOTH', where: 'SETUP key, first EDIT control', need: 'every edit, and knobs that move the page.', required: true, more: 'RECV only receives: the page does not follow the knobs of the unit.' },
    { name: 'PRGM', value: 'BOTH', where: 'SETUP key, first EDIT control', need: 'Play in the list of presets.' },
    { name: 'STOR', value: 'ON', where: 'SETUP key, first EDIT control', need: 'Store. The unit switches it off at every power on.', when: 'to store presets' },
  ],
  page: 'The editor reads the stored preset that is selected. The unit cannot send edits that are not stored yet, or its ROM presets.',
  slotsNote: 'Store sends the preset and stores it at once: it also becomes the one that plays. Presets have no names in the unit: the list shows their algorithms.',
  unit: [
    { key: 'in', cc: 113, group: 'Output', label: 'Effect', options: [[0, 'Bypass'], [1, 'On']], init: 1, from: (s) => s[0] & 1 },
    { key: 'intMix', cc: 116, group: 'Output', label: 'Mix', options: [[0, 'External (effect only)'], [1, 'Internal']], init: 1, from: (s) => (s[0] >> 1) & 1, help: 'External: for the effect loop of a mixer.' },
    { key: 'input', cc: 115, group: 'Input', label: 'Input', options: [[0, 'Mono'], [1, 'Stereo']], init: 1, from: (s) => (s[0] >> 4) & 1 },
    { key: 'config', cc: 114, group: 'Input', label: 'Two effects', options: [[0, 'Serial 1'], [1, 'Serial 2'], [2, 'Parallel']], from: (s) => (s[0] >> 2) & 3, help: 'How the two parts of a combination (algorithms 61 to 71) follow each other.' },
  ],
  statusOf: (u) => [u[0] | (u[1] << 1) | (u[3] << 2) | (u[2] << 4)],
  notes: [
    'The unit takes controllers 0 (bank: 0 ROM, 1 user) and 102 to 116, and program changes 0 to 99.',
    'SysEx F0 00 20 32 40 10 <request> F7, not in its manual: 40 identity, 44 meters, 45 state, 4F the whole memory.',
    'The unit takes a whole-memory message only while DR.EN of its SETUP blinks. The editor stores the presets one by one instead.',
  ],
});
export default def;
export const _test = test;
