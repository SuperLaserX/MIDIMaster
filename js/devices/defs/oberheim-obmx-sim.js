// Demo mode of the OB-Mx: takes the messages as its program does, and sends when its Send page would (docs/devices/oberheim-obmx.md).
import * as D from './oberheim-obmx-data.js';

const NAMES = ['Demo Brass', 'Demo Strings', 'Demo Bass', 'Demo Sweep', 'Demo Lead', 'Demo Bell', 'Demo Pad', 'Demo Sync'];
export function simulate() {
  const sound = (i) => D.fill(D.initInstrument(`${NAMES[i % 8]} ${(i >> 3) + 1}`), D.INSTRUMENT_PARAMS, { p23: 50 + ((i * 7) % 60), p24: (i * 11) % 90, p10: [64, 71, 76, 52][i & 3], p11: 64 + 2 * (i % 5), p52: (i * 5) % 70, p54: 40 + (i % 60) });
  const st = {
    instrument: Array.from({ length: D.COUNT }, (_, i) => sound(i)), multi: Array.from({ length: D.COUNT }, (_, i) => D.fill(D.initMulti(`Demo Multi ${i + 1}`), D.MULTI_PARAMS, { c1on: 1, c0prog: i, c1prog: (i + 5) % 128 })),
    tuning: Array.from({ length: D.TABLES }, (_, i) => D.equalTuning(`Demo Tuning ${i + 1}`)), globals: D.initGlobals(),
  };
  return {
    state: st,
    /** What the Send page sends for one kind of data: from number a, count n. */
    dump(kind, a = 0, n = 1) {
      if (kind === 'globals') return [D.wrap(...Array.from(st.globals, (v, i) => D.globalBlock(i, v)))];
      const make = { instrument: D.instrumentBlocks, multi: D.multiBlocks, tuning: (i, d) => [D.tuningBlock(i, d)] }[kind];
      return [D.wrap(...Array.from({ length: n }, (_, i) => make(a + i, st[kind][a + i])).flat())];
    },
    handle(b) {
      const { globals: gl } = st, G = D.G;
      if ((b[0] & 0xf0) === 0xc0) { if (gl[G.mpc] && (gl[G.omni] || (b[0] & 15) === gl[G.channel])) gl[gl[G.mode] ? G.multi : G.instrument] = b[1]; return null; }
      if (!gl[G.sysex]) return null;
      const blocks = D.parse(b); if (!blocks) return null;
      for (const { type, n, data } of blocks) {
        const own = type < 11 ? st.multi[n] : type < 14 ? st.instrument[n] : st.tuning[n];
        if (type === D.T.global) { if (n < D.GLOBALS) gl[n] = ((data[0] & 1) << 7) | data[1]; } else if (!own) continue;
        else if (type === D.T.params) own.set(data, 0x1a); else if (type === D.T.mod) own.set(data, 0x78); else if (type === D.T.name || type === D.T.multiName) own.set(data.slice(0, D.NAME)); else if (type === D.T.tuning) own.set(data);
        else if (type === D.T.common) own.set(data.map((v, i) => (i < D.VOICES && v > 5 ? 255 : v)), 0x56);
        else for (let p = 0; p < D.PARTS; p++) { const q = data.slice(11 * p, 11 * p + 11); own.set([q[0], ((q[1] & 1) << 7) | q[2], ...q.slice(3)], 0x1a + 10 * p); }
      }
      return null;
    },
  };
}
