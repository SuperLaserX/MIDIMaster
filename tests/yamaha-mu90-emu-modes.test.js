// The MU90 editor against the unit's own operating system in an interpreter (skipped without it): the sound module
// modes. Not a check on hardware.
import { test } from 'node:test';
import * as mu90 from '../js/devices/defs/yamaha-mu90.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu90'), K = muUnitChecks({ def: mu90.default, _test: mu90._test }, 'mu90');
test('MU90: the mode TG300 with its own voices', opt, () => K.modes([1]));
test('MU90: the modes C/M, PFM and XG', opt, () => K.modes([2, 3, 0]));
