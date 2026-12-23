// The MU128 editor against the unit's own operating system (V2.00) in an interpreter (skipped without it): performances, the
// complete dump (every eleventh block of drum setups and performances; all with MU_ALL=1). Not a check on hardware.
import { test } from 'node:test';
import * as mu128 from '../js/devices/defs/yamaha-mu128.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu128_200'), K = muUnitChecks({ def: mu128.default, _test: mu128._test }, 'mu128_200');
test('MU128: performances: read, every parameter, name, Send all, store, play', opt, () => K.performances());
test('MU128: the complete dump, like the simulator\'s', opt, () => K.dump(process.env.MU_ALL ? 1 : 11));
