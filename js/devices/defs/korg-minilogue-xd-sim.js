// A simulated minilogue xd (demo mode, tests): what Korg's MIDI implementation says it does with what it receives.

import { writeParam } from '../../core/model/memmap.js';
import { FN, TUNINGS } from './korg-logue-codec.js';
import { range, initTuning } from './korg-logue-params.js';
import * as P from './korg-minilogue-xd-params.js';
import { simulatedUnits } from './korg-logue-units.js';

const VERSION = [1, 0, 0, 2, 0, 10, 0];

export function xdSim(product, { M, parse }, U) {
  const demo = (n) => {
    const d = P.initProgram(`Demo ${P.progLabel(n)}`), put = (k, v) => P.put(d, k, v);
    for (const [k, v] of Object.entries({ v1wave: n % 3, v2wave: (n >> 1) % 3, v2level: (n * 37) % 1024, engine: n % 2, noise: n % 4, vpm: n % 16, mlevel: (n % 3) * 300, cutoff: 350 + ((n * 61) % 600), resonance: (n * 29) % 700, lfoint: 512 + (n % 4) * 60, mode: n % 5, depth: (n * 97) % 1024, modon: +(n % 3 === 0), modtype: 1 + (n % 4), delayon: +(n % 4 === 1), delay: n % 12, reverbon: n % 2, reverb: n % 10 })) put(k, v);
    const root = 45 + (n % 7), line = [0, 0, 12, 7, 0, 10, 3, 12];
    range(16).forEach((s) => { if ((s * (n + 3)) % 5 < 3) { put(`s${s}n0`, root + line[(s + n) % 8]); if (s % 4 === 0) { put(`s${s}n1`, root + 12); put(`s${s}n2`, root + 19); } } });
    if (n % 2 === 0) { put('m0id', 42); put('m0smooth', 0); range(16).forEach((s) => put(`m0s${s}`, 240 + ((s * 160 + n * 52) % 760))); }
    return d;
  };
  const programs = [], program = (n) => (programs[n] ??= demo(n));
  const s = { current: 0, bank: 0, programs, program, global: P.initGlobal(), scales: range(TUNINGS, () => initTuning(false)), octaves: range(TUNINGS, () => initTuning(true)), edit: Uint8Array.from(program(0)) };
  const next = P.decoder(), ch = () => s.global[P.AT.channel], units = simulatedUnits(U, ch, 32); s.units = units.units;
  return {
    state: s,
    handle(b) {
      const c = ch();
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== c) return null;
        const kind = b[0] & 0xf0;
        if (kind === 0xb0) {
          if (b[1] === 32) { s.bank = b[2]; return []; }
          if (!s.global[20]) return null;
          const hit = next(b[1], b[2], s.edit); if (hit) writeParam(s.edit, hit.p, hit.v); return [];
        }
        if (kind !== 0xc0 || !s.global[19]) return null;
        const n = 100 * s.bank + b[1]; if (b[1] < 100 && n < P.PROGRAMS) { s.current = n; s.edit = Uint8Array.from(program(n)); }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, c, 6, 2, 0x42, product, ...VERSION, 0xf7])];
      const m = parse(b); if (!m) return null; if (m.ch !== c) return [];
      const put = (run) => { if (!m.good) return [M.answer(c, FN.format)]; run(); return [M.answer(c, FN.ok)]; };
      switch (m.fn) {
        case FN.editReq: return [M.edit(c, s.edit)];
        case FN.programReq: return m.n < P.PROGRAMS ? [M.program(c, m.n, program(m.n))] : [M.answer(c, FN.format)];
        case FN.globalReq: return [M.global(c, s.global)];
        case FN.scaleReq: return m.n < TUNINGS ? [M.scale(c, m.n, s.scales[m.n])] : [];
        case FN.octaveReq: return m.n < TUNINGS ? [M.octave(c, m.n, s.octaves[m.n])] : [];
        case FN.edit: return put(() => { s.edit = P.modern(m.data); });
        case FN.program: return put(() => { programs[m.n] = P.modern(m.data); });
        case FN.global: return put(() => { s.global = m.data; });
        case FN.scale: return put(() => { s.scales[m.n] = m.data; });
        case FN.octave: return put(() => { s.octaves[m.n] = m.data; });
        default: return units.handle(b) ?? [];
      }
    },
  };
}
