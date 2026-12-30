// DigiTech GNX3000, guitar workstation: editor from documents, not checked on a unit. What it has: digitech-gnx-usb.js. See docs/devices/digitech-gnx3000.md.
import { GNX3000 } from './digitech-gnx-usb.js';

export const { P, def, simulate, slotName, _test, table } = GNX3000();
export default def;
