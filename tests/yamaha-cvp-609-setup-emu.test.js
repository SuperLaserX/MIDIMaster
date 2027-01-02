// The CVP-609 editor against the program of the unit in our SH-4 board, Harmony/Echo, split points and the other settings of the unit's own: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-609.js';
import { CVP609 } from './helpers/yamaha-arranger-late.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp609', CVP609, 'setup');
