// The MU1000 editor against the unit's own operating system (V2.01) in an interpreter (skipped without it): the sound module
// modes. Not a check on hardware.
import { test } from 'node:test';
import * as mu1000 from '../js/devices/defs/yamaha-mu1000.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu1000_200'), K = muUnitChecks({ def: mu1000.default, _test: mu1000._test }, 'mu1000_200');
test('MU1000: the mode GS with its own voices', opt, () => K.modes([1]));
test('MU1000: the modes PFM and XG', opt, () => K.modes([3, 0]));
