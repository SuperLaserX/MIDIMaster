// Nord Piano 2 against its own program (OS 1.22) in the board emulator: tests/clavia-nordpiano123-unit.js.
import { againstUnit } from './clavia-nordpiano123-unit.js';
import def from '../js/devices/defs/clavia-nordpiano2.js';

await againstUnit('2', def);
