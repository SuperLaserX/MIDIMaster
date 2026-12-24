// An instrument with sounds of our own for the checks of the Ensoniq samplers' disks (tests/ensoniq-samples*.test.js, tools/ensoniq/eps/check_disk.mjs).
// kit: the unit's first values and settings ({ T, P } of its editor).
import { makeInstrument } from '../../js/devices/defs/ensoniq-samples.js';

export const tone = (n, f, a = 12000) => Int16Array.from({ length: n }, (_, i) => Math.round(a * Math.sin(2 * Math.PI * f * i) + (a / 5) * Math.sin(2 * Math.PI * 3.01 * f * i)));
const SPOT = { start: 0xe6, end: 0xee, loopStart: 0xf6, loopEnd: 0xfe };
/** Three sounds, one a piece of the keyboard: a loop, a loop both ways, none; and in layer 2 a copy of the first with its own key. */
export function ownInstrument({ T, P }, name = 'OWN SOUNDS') {
  const wave = (label, samples, { mode, loop = [0, samples.length - 1], rate, root, source }) => {
    const d = T.initWave(label), put = (k, v) => { const o = SPOT[k], x = v * 512; d[o] = Math.floor(x / 0x1000000); d[o + 2] = x >>> 16; d[o + 4] = x >>> 8; d[o + 6] = x; };
    put('start', 0); put('end', samples.length - 1); put('loopStart', loop[0]); put('loopEnd', loop[1]); d[0xe4] = mode; d[0x106] = rate; d[0xa0] = root; return { block: d, samples: source ? undefined : samples, source };
  };
  const a = tone(6000, 1 / 100), b = tone(4096, 1 / 64), c = tone(9001, 1 / 37, 9000), map = (l, runs) => P.setMap(T.initLayer(l), runs);
  return makeInstrument(T.initInstrument(name), [map('LAYER 1', [[29, 1], [58, 2], [87, 3]]), map('OCTAVE', [[87, 4]])], [
    wave('LOOP', a, { mode: 2, loop: [1000, 5000], rate: 21, root: 60 }), wave('PING', b, { mode: 3, loop: [1024, 4000], rate: 1, root: 72 }), wave('SHOT', c, { mode: 1, rate: 14, root: 90 }), wave('LOOP UP', a, { mode: 2, loop: [1000, 5000], rate: 21, root: 48, source: 1 }),
  ]);
}
