// A Nord Lead 3 for demo mode and the tests: slots, stored programs and performances, controllers, program changes and
// the two receive modes, by the rules its OS follows (tests/clavia-nordlead3-emu.test.js runs the same against the OS).
import * as D from './clavia-nordlead3-data.js';

const { range } = D;
const NAMES = ['Glass Bass', 'Soft Pad', 'Hard Lead', 'Metal Keys', 'Slow Strings', 'Noise Sweep', 'Reso Pluck', 'Sine Organ'];

export function simulator() {
  const programs = new Map(), perfs = new Map();
  const stored = (b, i) => {
    const k = `${b}:${i}`;
    if (programs.has(k)) return programs.get(k);
    if (b > 3) return null; // the last banks are empty, as a user's may be
    const n = b * 128 + i, d = D.initProgram();
    d[52] = n % 6; d[54] = (n >> 1) % 6; d[73] = n % 6; d[81] = n % 5 === 4 ? 1 : 0; d[83] = n % 6; d[23] = 40 + (n * 13) % 88; d[24] = (n * 7) % 90; d[4] = (n * 5) % 128; d[22] = (n * 11) % 128; d[10] = (n * 3) % 70; d[D.CATEGORY] = n % 15;
    d[D.MORPH + 22] = (n * 9) % 60;
    return D.withName(d, D.NAME, `${NAMES[n % 8]} ${n + 1}`);
  };
  const perf = (b, i) => perfs.get(`${b}:${i}`) || (b ? null : D.withName(D.initPerf(), D.PERF_NAME, `Layer ${i + 1}`));
  const st = { perf: D.initPerf(), performanceMode: false, receive: null, programs, perfs, bank: [0, 0, 0, 0], globalBank: 0, global: 15 };
  const at = (s) => D.PERF_SOUND + s * D.SIZE;
  const slot = (s) => st.perf.slice(at(s), at(s) + D.SIZE);
  range(4).forEach((s) => st.perf.set(stored(0, s), at(s)));
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0, ch = b[0] & 15;
      if (kind === 0xb0 || kind === 0xc0) {
        if (kind === 0xb0 && b[1] === 32 && ch === st.global) st.globalBank = b[2];
        if (kind === 0xc0 && ch === st.global && st.performanceMode && perf(st.globalBank, b[1])) st.perf = perf(st.globalBank, b[1]).slice();
        for (let s = 0; s < 4; s++) if (st.perf[2 + s] === ch) {
          if (kind === 0xb0 && b[1] === 32) st.bank[s] = b[2];
          else if (kind === 0xb0) { const d = slot(s); if (D.applyController(d, b[1], b[2])) st.perf.set(D.clean(d), at(s)); }
          else { st.perf.set(stored(st.bank[s], b[1]) || D.withName(D.initProgram(), D.NAME, 'Empty Program'), at(s)); st.perf[15 + 2 * s] = st.bank[s]; st.perf[16 + 2 * s] = b[1]; }
        }
        return [];
      }
      if (!D.isOurs(b)) return null;
      const [, , , , type, x, y] = b;
      if (D.isAsk(b)) {
        if (type === 0x30 && x < 5) return [D.encodeProgram(0x7f, 0x20, x, 0, slot(x > 3 ? st.perf[1] : x))];
        if (type === 0x31) { const d = x < 8 && stored(x, y); return d ? [D.encodeProgram(0x7f, 0x21, x, y, d)] : []; }
        if (type === 0x38) return [D.encodePerf(0x7f, 0x28, 0, 0, st.perf)];
        if (type === 0x39) { const d = x < 2 && perf(x, y); return d ? [D.encodePerf(0x7f, 0x29, x, y, d)] : []; }
        return [];
      }
      if (D.isProgram(b) && D.known(b)) {
        if (type === 0x20 && x < 5) st.perf.set(D.decodeProgram(b), at(x > 3 ? st.perf[1] : x));
        if (type === 0x21 && st.receive === 'program') programs.set(`${x}:${y}`, D.decodeProgram(b)); // Bank:All: each to its own bank
      } else if (D.isPerf(b) && D.known(b)) {
        if (type === 0x28) st.perf = D.decodePerf(b);
        if (type === 0x29 && st.receive === 'performance') perfs.set(`${x}:${y}`, D.decodePerf(b));
      }
      return [];
    },
  };
}
