// The MU80 editor against the unit's own operating system (V1.12) in an interpreter (skipped without it): performances, the
// complete dump. Not a check on hardware.
import { test } from 'node:test';
import * as mu80 from '../js/devices/defs/yamaha-mu80.js';
import { muUnitChecks, muOptions } from './helpers/yamaha-mu.js';

const opt = muOptions('mu80'), K = muUnitChecks({ def: mu80.default, _test: mu80._test }, 'mu80');
test('MU80: performances: read, every parameter, name, Send all, store, play', opt, () => K.performances());
test('MU80: the complete dump, like the simulator\'s', opt, () => K.dump());
