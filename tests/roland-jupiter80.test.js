// The Roland JUPITER-80 editor and its store with its simulator. The tests: helpers/jupiter-editor.js and helpers/jupiter-store.js, shared with the
// JUPITER-50. Against the unit's own OS: roland-jupiter80-emu.test.js and its neighbours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as FW from '../js/devices/defs/roland-jupiter80-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jupiter80.js';
import other from '../js/devices/defs/roland-jupiter50.js';
import { editorTests } from './helpers/jupiter-editor.js';
import { storeSimTests } from './helpers/jupiter-store.js';

const unit = {
  N: 'Jupiter-80', id: 'roland-jupiter80', def, T, MODEL, FW, minutes: 34,
  buttons: [['Upper', 10, 'OTHER'], ['Lower', 0, 'BASS'], ['Solo', 6, 'OTHER']],
  knobs: [['E1', 0, 'First setting: Cutoff, LOWER'], ['E4', 0, 'First setting: CC79 Tone Blender, UPPER'], ['E2', 31, 'CC91 Reverb'], ['E1 Part', 3, 'UPPER & LOWER'], ['E1 Part', 12, 'SOLO & PERC']],
  knobCount: 4,
};
editorTests(unit);
storeSimTests(unit);
