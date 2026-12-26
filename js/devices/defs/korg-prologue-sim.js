// A simulated prologue (demo mode, tests): what the system program does with what it receives.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { FN, TUNINGS } from './korg-logue-codec.js';
import { range, initTuning } from './korg-logue-params.js';
import * as P from './korg-prologue-params.js';
import { simulatedUnits } from './korg-logue-units.js';

const VERSION = [1, 0, 0, 2, 0, 10, 0];

export function prologueSim(product, { M, parse }, U) {
  const demo = (n) => {
    const d = P.initProgram(`Demo ${P.progLabel(n)}`), put = (k, v) => P.put(d, k, v);
    put('subon', n % 4 === 1 ? 1 : 0); put('type', n % 3); put('category', n % 9); put('modon', +(n % 3 === 0)); put('modtype', 1 + (n % 4)); put('dlrvon', +(n % 2 === 0)); put('dlrv', 1 + ((n >> 1) & 1)); put('delay', n % 12); put('reverb', n % 10); put('arpon', +(n % 7 === 6));
    for (const [i, t] of ['m', 's'].entries()) { const x = n + 5 * i, v = (k, y) => put(`${t}_${k}`, y); v('v1wave', x % 3); v('v2wave', (x >> 1) % 3); v('v2level', (x * 37) % 1024); v('engine', x % 2); v('vpm', x % 16); v('mlevel', (x % 3) * 300); v('cutoff', 350 + ((x * 61) % 600)); v('resonance', (x * 29) % 700); v('lfoint', 512 + (x % 4) * 60); v('mode', x % 4); v('depth', (x * 97) % 1024); }
    return d;
  };
  const live = P.initLiveSets(); range(8).forEach((i) => P.LIVESETS[i].set(live, 12 * i));
  const s = { current: 0, bank: 0, programs: range(P.PROGRAMS, demo), global: P.initGlobal(), liveset: live, scales: range(TUNINGS, () => initTuning(false)), octaves: range(TUNINGS, () => initTuning(true)) };
  s.edit = Uint8Array.from(s.programs[0]);
  const units = simulatedUnits(U, () => s.global[P.AT.channel], 32); s.units = units.units;
  const on = (k) => readParam(s.global, P.GLOBAL_BY.get(k)) === 1;
  return {
    state: s,
    handle(b) {
      const c = s.global[P.AT.channel];
      if (b[0] < 0xf0) {
        const kind = b[0] & 0xf0, sub = (b[0] & 15) === s.global[P.AT.sub];
        if ((b[0] & 15) !== c && !(sub && kind === 0xb0)) return null;
        if (kind === 0xb0) {
          if (b[1] === 32) { s.bank = b[2]; return []; }
          const p = on('rxcc') && P.byCC(sub, b[1], s.edit); if (!p) return null;
          writeParam(s.edit, p, P.fromCC(p, b[2])); return [];
        }
        if (kind !== 0xc0 || !on('rxprog')) return null;
        const n = 100 * s.bank + b[1]; if (b[1] < 100 && n < P.PROGRAMS) { s.current = n; s.edit = Uint8Array.from(s.programs[n]); }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, c, 6, 2, 0x42, product, ...VERSION, 0xf7])];
      const m = parse(b); if (!m) return null; if (m.ch !== c) return [];
      const put = (run) => { if (!m.good) return [M.answer(c, FN.format)]; run(); return [M.answer(c, FN.ok)]; };
      switch (m.fn) {
        case FN.editReq: return [M.edit(c, s.edit)];
        case FN.programReq: return m.n < P.PROGRAMS ? [M.program(c, m.n, s.programs[m.n])] : [M.answer(c, FN.format)];
        case FN.globalReq: return [M.global(c, s.global)];
        case FN.liveReq: return [M.live(c, s.liveset)];
        case FN.scaleReq: return m.n < TUNINGS ? [M.scale(c, m.n, s.scales[m.n])] : [];
        case FN.octaveReq: return m.n < TUNINGS ? [M.octave(c, m.n, s.octaves[m.n])] : [];
        case FN.edit: return put(() => { s.edit = m.data; });
        case FN.program: return put(() => { s.programs[m.n] = m.data; });
        case FN.global: return put(() => { s.global = m.data; });
        case FN.live: return put(() => { s.liveset = m.data; });
        case FN.scale: return put(() => { s.scales[m.n] = m.data; });
        case FN.octave: return put(() => { s.octaves[m.n] = m.data; });
        default: return units.handle(b) ?? [];
      }
    },
  };
}
