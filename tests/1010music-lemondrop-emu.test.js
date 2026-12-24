// The Lemondrop editor against the unit's own OS in the emulator (tools/1010music/check_nanobox.py): every setting at its limits and between, every
// list entry, modulations, steps, both effects of a place and the settings file go through its loader and writer and come back byte for byte;
// the values' texts are those of its own number control. Needs re/ and python with unicorn.
import test from 'node:test';
import { _test as T } from '../js/devices/defs/1010music-lemondrop.js';
import { check, fill, ready } from './1010music-nano-check.mjs';

const IMAGE = 're/1010music/fw/NANOLEM1228/NANOLEM.BIN', { F, P } = T;
const CELL = ['env1', 'env2', 'lfo1', 'lfo2', 'seq', 'velocity', 'aftertouch', 'key', 'modwheel', 'macrox', 'macroy', 'midicc'].map((n) => [n]);
test('Lemondrop editor: files and texts as the unit\'s own OS', { skip: !ready(IMAGE) }, () => {
  const presets = Array.from({ length: 24 }, (_, r) => fill(F, P, r, { cell: CELL, fx: CELL.slice(8) }));
  presets.push(F.newPreset(), ...T.def._parts.demoCard().presets.map((n) => F.readPreset(T.def._parts.demoCard().files[n], n)));
  check({ F, P, unit: 'lemondrop', image: IMAGE, presets, work: 're/1010music/w/emu-lemondrop' });
});
