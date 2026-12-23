// The MU100R editor against the unit's own operating system (V1.11) in an interpreter (skipped without it): performances, the
// complete dump. Not a check on hardware.
import { test } from 'node:test';
import * as mu100 from '../js/devices/defs/yamaha-mu100.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu100r_111'), K = muUnitChecks({ def: mu100.default, _test: mu100._test }, 'mu100r_111');
test('MU100R: performances: read, every parameter, name, Send all, store, play', opt, () => K.performances());
test('MU100R: the complete dump, like the simulator\'s', opt, () => K.dump());
