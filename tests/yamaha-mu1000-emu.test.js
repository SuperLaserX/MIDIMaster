// The MU1000 editor against the unit's own operating system (V2.01) in an SH-2 interpreter, tools/yamaha/mu128_emu.mjs (not in
// git: skipped without it): start values, every parameter sent live. Not a check on hardware.
import { test } from 'node:test';
import * as mu1000 from '../js/devices/defs/yamaha-mu1000.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu1000_200'), K = muUnitChecks({ def: mu1000.default, _test: mu1000._test }, 'mu1000_200');
test('MU1000: start values and every parameter sent live: system, effects, parts', opt, () => K.live(['system', 'effects', 'parts'], 5));
test('MU1000: drum setups live', opt, () => K.live(['drums'], 6));
