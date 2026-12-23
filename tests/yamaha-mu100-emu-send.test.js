// The MU100R editor against the unit's own operating system (V1.11) in an interpreter (skipped without it): Send all of every
// object. Not a check on hardware.
import { test } from 'node:test';
import * as mu100 from '../js/devices/defs/yamaha-mu100.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu100r_111'), K = muUnitChecks({ def: mu100.default, _test: mu100._test }, 'mu100r_111');
test('MU100R: Send all: system, effects, parts', opt, () => K.sendAll(['system', 'effects', 'parts'], 5));
test('MU100R: Send all: drum setups', opt, () => K.sendAll(['drums'], 5));
