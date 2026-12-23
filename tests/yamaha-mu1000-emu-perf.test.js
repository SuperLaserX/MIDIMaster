// The MU1000 editor against the unit's own operating system (V2.01) in an interpreter (skipped without it): performances, the
// complete dump (every eleventh block of drum setups and performances; all with MU_ALL=1). Not a check on hardware.
import { test } from 'node:test';
import * as mu1000 from '../js/devices/defs/yamaha-mu1000.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu1000_200'), K = muUnitChecks({ def: mu1000.default, _test: mu1000._test }, 'mu1000_200');
test('MU1000: performances: read, every parameter, name, Send all, store, play', opt, () => K.performances());
test('MU1000: the complete dump, like the simulator\'s', opt, () => K.dump(process.env.MU_ALL ? 1 : 11));
