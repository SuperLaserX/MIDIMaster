// DW-6000 programs to and from the common sound format: the DW-8000's translator with this unit's waves, detune steps and switches.
// It has a chorus switch where the DW-8000 has a delay, and no velocity, auto bend or choice of the LFO's wave.
import { dwTranslator } from './korg-dw8000-translate.js';
import { nearestName } from './translate-helpers.js';
import * as P from './korg-dw6000-params.js';

/** Plain synth waves by spectrum, as printed on the panel: 1 has every harmonic falling evenly, 7 is a narrow pulse, 4 has few harmonics. */
const PLAIN = [[/saw/, 0], [/pulse|square/, 6], [/sine|triangle/, 3]];
export const { toCommon, fromCommon } = dwTranslator(P, {
  family: 'korg-dw6000', same: 'the same instrument', cents: [0, 1.6, 3.1, 4.7, 8.2, 14.1, 25], modes: ['poly', 'poly', 'unison'], track: [0, 0.5, 1], names: P.WAVES,
  waveId: (v) => `rom:DW-6000 ${P.WAVES[v]}`,
  waveFor: (id) => {
    const own = P.WAVES.findIndex((w) => id === `rom:DW-6000 ${w}`); if (own >= 0) return [own, true];
    const plain = PLAIN.find(([re]) => re.test(id)); if (plain) return [plain[1], false];
    return [Math.max(0, nearestName(id.replace(/^rom:/, ''), P.WAVES)), false];
  },
});
