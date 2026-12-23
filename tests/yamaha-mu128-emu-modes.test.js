// The MU128 editor against the unit's own operating system (V2.00) in an interpreter (skipped without it): the sound module
// modes. Not a check on hardware.
import { test } from 'node:test';
import * as mu128 from '../js/devices/defs/yamaha-mu128.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu128_200'), K = muUnitChecks({ def: mu128.default, _test: mu128._test }, 'mu128_200');
test('MU128: the mode TG300B with its own voices', opt, () => K.modes([1]));
test('MU128: the modes PFM and XG', opt, () => K.modes([3, 0]));
