// The MU90 editor against the unit's own operating system in an interpreter (skipped without it): performances, the
// complete dump. Not a check on hardware.
import { test } from 'node:test';
import * as mu90 from '../js/devices/defs/yamaha-mu90.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu90'), K = muUnitChecks({ def: mu90.default, _test: mu90._test }, 'mu90');
test('MU90: performances: read, every parameter, name, Send all, store, play', opt, () => K.performances());
test('MU90: the complete dump, like the simulator\'s', opt, () => K.dump(7));
