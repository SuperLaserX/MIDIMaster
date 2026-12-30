// Fractal Audio FM9: messages and page in fractal-common.js, docs/devices/fractal-axe-fx-iii.md.
import { makeFractal } from './fractal-common.js';

export default makeFractal({ name: 'FM9', maker: 'Fractal Audio', member: 0x12, count: 512, editor: 'FM9-Edit', port: 'USB and the MIDI sockets both work. The tuner notes come only from the MIDI OUT socket.' });
