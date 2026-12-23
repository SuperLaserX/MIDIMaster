// The MU80 editor against the unit's own operating system (V1.12) in an interpreter (skipped without it): Send all of every
// object, the sound module modes. Not a check on hardware.
import { test } from 'node:test';
import * as mu80 from '../js/devices/defs/yamaha-mu80.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu80'), K = muUnitChecks({ def: mu80.default, _test: mu80._test }, 'mu80');
test('MU80: Send all', opt, () => K.sendAll(['system', 'effects', 'parts', 'drums'], 5));
test('MU80: the sound module modes with their own voices', opt, () => K.modes());
