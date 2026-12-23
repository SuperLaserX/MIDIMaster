// The MU128 editor against the unit's own operating system (V2.00) in an SH-2 interpreter, tools/yamaha/mu128_emu.mjs (not in
// git: skipped without it): start values, every parameter sent live. Not a check on hardware.
import { test } from 'node:test';
import * as mu128 from '../js/devices/defs/yamaha-mu128.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu128_200'), K = muUnitChecks({ def: mu128.default, _test: mu128._test }, 'mu128_200');
test('MU128: start values and every parameter sent live: system, effects, parts', opt, () => K.live(['system', 'effects', 'parts'], 5));
test('MU128: drum setups live', opt, () => K.live(['drums'], 6));
