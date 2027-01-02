// The CVP-709 editor against the program of the unit in our SH-4 board, Harmony/Echo, split points and the other settings of the unit's own: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-709.js';
import { CVP709 } from './helpers/yamaha-arranger-late.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp709', CVP709, 'setup');
