// DigiTech GNX4, guitar workstation: editor from documents, not checked on a unit. What it has: digitech-gnx-usb.js. See docs/devices/digitech-gnx4.md.
import { GNX4 } from './digitech-gnx-usb.js';

export const { P, def, simulate, slotName, _test, table } = GNX4();
export default def;
