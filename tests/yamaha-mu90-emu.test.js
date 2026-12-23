// The MU90 editor against the unit's own operating system in an H8/300H interpreter, tools/yamaha/mu80_emu.mjs (not in
// git: skipped without it): start values, every parameter sent live. Not a check on hardware.
import { test } from 'node:test';
import * as mu90 from '../js/devices/defs/yamaha-mu90.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu90'), K = muUnitChecks({ def: mu90.default, _test: mu90._test }, 'mu90');
test('MU90: start values and every parameter sent live: system, effects, parts', opt, () => K.live(['system', 'effects', 'parts'], 5));
test('MU90: drum setups live', opt, () => K.live(['drums'], 6));
