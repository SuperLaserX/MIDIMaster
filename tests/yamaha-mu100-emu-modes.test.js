// The MU100R editor against the unit's own operating system (V1.11) in an interpreter (skipped without it): the sound module
// modes. Not a check on hardware.
import { test } from 'node:test';
import * as mu100 from '../js/devices/defs/yamaha-mu100.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu100r_111'), K = muUnitChecks({ def: mu100.default, _test: mu100._test }, 'mu100r_111');
test('MU100R: the mode TG300 with its own voices', opt, () => K.modes([1]));
test('MU100R: the modes C/M, PFM and XG', opt, () => K.modes([2, 3, 0]));
