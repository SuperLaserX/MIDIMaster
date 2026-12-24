// A simulated unit of the minilogue family (demo mode, tests): what the system program does with what it receives.

import { readParam } from '../../core/model/memmap.js';
import { FN, TUNINGS } from './korg-logue-codec.js';
import { range, initTuning, fromCC } from './korg-logue-params.js';

export function logueSim(T, P, { M, parse }) {
  const demo = (n) => {
    const d = P.initProgram(`Demo ${P.progLabel(n)}`), put = (k, v) => P.put(d, k, v), has = (k) => P.BY_KEY.has(k);
    put('v1wave', n % 3); put('v2wave', (n >> 1) % 3); put('v2level', (n * 37) % 1024); put('cutoff', 350 + ((n * 61) % 600)); put('resonance', (n * 29) % 700); put('lfoint', (T.lfoZero || 0) + (n % 4) * 60);
    if (has('mode')) { put('mode', n % 8); put('depth', (n * 97) % 1024); }
    const root = 45 + (n % 7), line = [0, 0, 12, 7, 0, 10, 3, 12];
    range(16).forEach((s) => { if ((s * (n + 3)) % 5 < 3) { put(`s${s}n0`, root + line[(s + n) % 8]); if (T.seq.voices > 1 && s % 4 === 0) { put(`s${s}n1`, root + 12); put(`s${s}n2`, root + 19); } } });
    if (n % 2 === 0) { put('m0id', T.ids.cutoff); range(16).forEach((s) => put(`m0s${s}`, 60 + ((s * 40 + n * 13) % 190))); put('m0smooth', 0); }
    return d;
  };
  const s = { current: 0, bank: 0, programs: range(T.programs, demo), global: P.initGlobal(), scales: range(TUNINGS, () => initTuning(false)), octaves: range(TUNINGS, () => initTuning(true)) };
  s.edit = Uint8Array.from(s.programs[0]);
  const ch = () => s.global[P.AT.channel], on = (k) => readParam(s.global, P.GLOBAL_BY.get(k)) === 2;
  return {
    state: s,
    handle(b) {
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== ch()) return null;
        const kind = b[0] & 0xf0;
        if (kind === 0xb0) {
          if (b[1] === 32) { s.bank = b[2]; return []; }
          const p = P.BY_CC.get(b[1]); if (!p || !on('rxcc')) return null;
          P.write(s.edit, p, fromCC(p, b[2])); return [];
        }
        if (kind !== 0xc0 || !on('rxprog')) return null;
        const n = 100 * s.bank + b[1]; if (b[1] < 100 && n < T.programs) { s.current = n; s.edit = Uint8Array.from(s.programs[n]); }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, T.product, ...T.version, 0xf7])];
      const m = parse(b), c = ch(); if (!m) return null; if (m.ch !== c) return [];
      const put = (run) => { if (!m.good) return [M.answer(c, FN.format)]; run(); return [M.answer(c, FN.ok)]; };
      switch (m.fn) {
        case FN.editReq: return [M.edit(c, s.edit)];
        case FN.programReq: return m.n < T.programs ? [M.program(c, m.n, s.programs[m.n])] : [M.answer(c, FN.format)];
        case FN.globalReq: return [M.global(c, s.global)];
        case FN.scaleReq: return m.n < TUNINGS ? [M.scale(c, m.n, s.scales[m.n])] : [];
        case FN.octaveReq: return m.n < TUNINGS ? [M.octave(c, m.n, s.octaves[m.n])] : [];
        case FN.edit: return put(() => { s.edit = m.data; });
        case FN.program: return put(() => { s.programs[m.n] = m.data; });
        case FN.global: return put(() => { s.global = m.data; });
        case FN.scale: return put(() => { s.scales[m.n] = m.data; });
        case FN.octave: return put(() => { s.octaves[m.n] = m.data; });
        default: return [];
      }
    },
  };
}
