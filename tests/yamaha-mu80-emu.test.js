// The MU80 editor against the unit's own operating system (V1.12) in an H8/300H interpreter, tools/yamaha/mu80_emu.mjs (not in
// git: skipped without it): start values, every parameter sent live. Not a check on hardware.
import { test } from 'node:test';
import * as mu80 from '../js/devices/defs/yamaha-mu80.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu80'), K = muUnitChecks({ def: mu80.default, _test: mu80._test }, 'mu80');
test('MU80: start values and every parameter sent live: system, effects, parts', opt, () => K.live(['system', 'effects', 'parts'], 5));
test('MU80: drum setups live', opt, () => K.live(['drums'], 6));
