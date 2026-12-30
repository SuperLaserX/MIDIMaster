// Fractal Audio FM3: messages and page in fractal-common.js, docs/devices/fractal-axe-fx-iii.md.
import { makeFractal } from './fractal-common.js';

export default makeFractal({ name: 'FM3', maker: 'Fractal Audio', member: 0x11, count: 512, editor: 'FM3-Edit', port: 'Use the MIDI sockets: the USB connection of the FM3 is not a MIDI port.' });
