// A Nord Lead A1 or Nord Lead 4 for demo mode and the tests: slots, stored sounds, controllers, program changes, slot focus and
// Memory Protect, by the rules the OS follows (tests/clavia-nordleada1-emu.test.js and clavia-nordlead4-emu.test.js run the same
// against the OS).
import { range } from './clavia-nordlead4-core.js';

const NAMES = ['Glass Bass', 'Soft Pad', 'Hard Lead', 'Metal Keys', 'Slow Strings', 'Noise Sweep', 'Reso Pluck', 'Sine Organ'];

/** demo(d, n): gives stored program n its values. */
export function nordSimulator({ D, banks, perfBanks, count, perfCount = count, demo }) {
  return () => {
    const programs = new Map(), perfs = new Map();
    const stored = (n) => {
      if (programs.has(n)) return programs.get(n);
      if (n >= Math.ceil(banks / 2) * count) return null; // the later banks are empty, as a user's may be
      const d = D.initProgram(); demo(d, n); return D.withName(D.clean(d), D.BODY, `${NAMES[n % 8]} ${n + 1}`.slice(0, 16));
    };
    const st = { perf: D.initPerf(), names: ['', '', '', ''], performanceMode: false, protect: false, global: 0, bank: null, at: [0, 1, 2, 3], programs, perfs };
    const named = D.nL > 0; // the performance holds the places of its programs, and the unit in Program Mode loads them again
    const setSlot = (s, d) => { st.perf.set(d.subarray(0, D.BODY), D.PERF_SOUND + s * D.BODY); st.names[s] = D.nameAt(d, D.BODY); };
    const slotData = (s) => D.withName(D.slotProgram(st.perf, s), D.BODY, st.names[s]);
    const load = (s, n) => { setSlot(s, stored(n) || D.withName(D.initProgram(), D.BODY, 'Unnamed Program')); st.at[s] = n; if (named) { st.perf[D.slotAt(s)] = n >> 8; st.perf[D.slotAt(s) + 1] = n & 255; } };
    const perf = (n) => perfs.get(n) || (n >= perfCount ? null : (() => { const d = D.initPerf(); d[3] = 3; range(4).forEach((s) => { const x = (n * 4 + s) % (count * 2); d.set(stored(x).subarray(0, D.BODY), D.PERF_SOUND + s * D.BODY); if (named) d[D.slotAt(s) + 1] = x & 255; }); return D.withName(d, D.PERF_NAME, `Layer ${n + 1}`); })());
    const setPerf = (d) => { st.perf = d.slice(); if (!named) return; st.at = range(4).map((s) => D.wide(d, D.slotAt(s))); st.names = range(4).map((s) => D.nameAt(D.slotProgram(d, s), D.BODY)); if (!st.performanceMode) range(4).forEach((s) => load(s, D.wide(d, D.slotAt(s)))); };
    range(4).forEach((s) => load(s, s));
    return {
      state: st,
      handle(b) {
        const kind = b[0] & 0xf0;
        if (kind === 0xb0 || kind === 0xc0) {
          if ((b[0] & 15) !== st.global) return [];
          const focus = st.perf[1];
          if (kind === 0xc0) {
            const bank = st.bank ?? (st.performanceMode ? 0 : Math.floor(st.at[focus] / count));
            if (b[1] >= (st.performanceMode ? perfCount : count)) return [];
            if (st.performanceMode) { const n = bank * perfCount + b[1]; if (bank < perfBanks && (perf(n) || !named)) setPerf(perf(n) || D.initPerf()); } else if (bank < banks) load(focus, bank * count + b[1]);
          } else if (b[1] === 32) st.bank = b[2];
          else if (b[1] === 119) st.perf[1] = D.fromCC(b[2], 4);
          else if (b[1] === 115) st.perf[3] = D.fromCC(b[2], 16);
          else if (b[1] === 58) st.perf[D.holdAt ?? 11] = D.fromCC(b[2], 2);
          else { const d = slotData(focus); if (D.applyCC(d, b[1], b[2])) setSlot(focus, d); }
          return [];
        }
        if (!D.isOurs(b)) return null;
        const id = b[6], a = b[7], n = b[8], at = a * count + n, pat = a * perfCount + n;
        try {
          if (id === 1) return a < 4 ? [D.encodeProgram(a, slotData(a))] : [];
          if (id === 3) { const d = a < banks && n < count && stored(at); return d ? [D.encodeStored(a, n, d)] : []; }
          if (id === 5) return [D.encodePerf(st.perf)];
          if (id === 7) { const d = a < perfBanks && n < perfCount && perf(pat); return d ? [D.encodeStoredPerf(a, n, d)] : []; }
          if (id === 2 && a < 4 && D.versionOf(b) === D.newest(b)) setSlot(a, D.decodeProgram(b));
          if (id === 6 && D.versionOf(b) === D.newest(b)) setPerf(D.decodePerf(b));
          if (id === 4 && !st.protect && a < banks && n < count) programs.set(at, D.decodeProgram(b));
          if (id === 8 && !st.protect && a < perfBanks && n < perfCount) perfs.set(pat, D.decodePerf(b));
        } catch { /* a damaged message: the unit ignores it too */ }
        return [];
      },
    };
  };
}
