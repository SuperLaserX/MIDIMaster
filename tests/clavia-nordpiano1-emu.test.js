// Nord Piano against its own program (OS 1.50) in the board emulator: tests/clavia-nordpiano123-unit.js.
import { againstUnit } from './clavia-nordpiano123-unit.js';
import def from '../js/devices/defs/clavia-nordpiano.js';

await againstUnit('1', def);
