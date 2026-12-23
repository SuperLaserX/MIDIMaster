// The MU1000 editor against the unit's own operating system (V2.01) in an interpreter (skipped without it): every effect type with
// every parameter, sent live; the insertion types spread over the four insertion effects. Not a check on hardware.
import { test } from 'node:test';
import * as mu1000 from '../js/devices/defs/yamaha-mu1000.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu1000_200'), K = muUnitChecks({ def: mu1000.default, _test: mu1000._test }, 'mu1000_200');
test('MU1000: every insertion type', opt, () => K.types(['insertion'], 5));
test('MU1000: every reverb, chorus and variation type', opt, () => K.types(['reverb', 'chorus', 'variation'], 6));
