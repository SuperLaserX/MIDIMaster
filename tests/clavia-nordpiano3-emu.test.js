// Nord Piano 3 against its own program (OS 2.04) in the board emulator: tests/clavia-nordpiano123-unit.js.
import { againstUnit } from './clavia-nordpiano123-unit.js';
import def from '../js/devices/defs/clavia-nordpiano3.js';

await againstUnit('3', def);
