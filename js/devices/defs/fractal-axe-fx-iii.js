// Fractal Audio Axe-Fx III: messages and page in fractal-common.js, docs/devices/fractal-axe-fx-iii.md.
import { makeFractal } from './fractal-common.js';

export default makeFractal({ name: 'Axe-Fx III', maker: 'Fractal Audio', member: 0x10, count: 1024, editor: 'Axe-Edit III', port: 'USB and the MIDI sockets both work. The tuner notes come only from the MIDI OUT socket.', bankNote: 'Banks E to H: Mark II only.' });
