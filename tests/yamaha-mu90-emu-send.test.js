// The MU90 editor against the unit's own operating system in an interpreter (skipped without it): Send all of every
// object. Not a check on hardware.
import { test } from 'node:test';
import * as mu90 from '../js/devices/defs/yamaha-mu90.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu90'), K = muUnitChecks({ def: mu90.default, _test: mu90._test }, 'mu90');
test('MU90: Send all', opt, () => K.sendAll(['system', 'effects', 'parts', 'drums'], 5));
