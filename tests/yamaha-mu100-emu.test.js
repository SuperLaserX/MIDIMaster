// The MU100R editor against the unit's own operating system (V1.11) in an H8S interpreter, tools/yamaha/mu80_emu.mjs (not in
// git: skipped without it): start values, every parameter sent live. Not a check on hardware.
import { test } from 'node:test';
import * as mu100 from '../js/devices/defs/yamaha-mu100.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu100r_111'), K = muUnitChecks({ def: mu100.default, _test: mu100._test }, 'mu100r_111');
test('MU100R: start values and every parameter sent live: system, effects, parts', opt, () => K.live(['system', 'effects', 'parts'], 5));
test('MU100R: drum setups live', opt, () => K.live(['drums'], 6));
