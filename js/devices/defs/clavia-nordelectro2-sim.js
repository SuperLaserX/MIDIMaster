// A Nord Electro 2 for demo mode and the tests: controllers, program changes, dumps in, and the dumps its panel sends,
// by the rules its OS follows (tests/clavia-nordelectro2-emu.test.js runs the same against the OS).
import * as D from './clavia-nordelectro2-data.js';

const BARS = ['888000000', '888800000', '808808008', '888888888', '800000568', '008888000', '688600000', '888000008'];

export function simulator() {
  const memory = D.range(D.COUNT).map((n) => {
    const d = D.initProgram();
    if (n % 3 === 2) { d[D.INSTRUMENT] = 0; d[D.PIANO] = [2, 3, 4, 5, 1][(n / 3 | 0) % 5]; d[D.SUBTYPE] = d[D.PIANO] === 2 ? 1 : 0; }
    [...BARS[n % 8]].forEach((v, k) => { d[D.drawbar(k)] = Number(v); });
    d[D.PERC] = n % 4 === 0 ? 1 : 0; d[D.ON.rotary[0]] = 1; d[D.ON.fx[1]] = n % 2; d[D.FX] = n % 6; d[D.MOD] = (n >> 1) % 6; d[D.VIB_UP] = n % 2;
    return d;
  });
  const st = { memory, program: 0, edit: memory[0].slice(), channel: 0 };
  return {
    state: st,
    /** What the unit sends for its Dump menu: 'all' (AL) or 'program' (Pr). */
    panel: (what = 'all') => (what === 'all' ? st.memory.map((d, i) => D.encodeProgram(D.STORE, i, d)) : [D.encodeProgram(D.EDIT, 0, st.edit)]),
    handle(b) {
      const kind = b[0] & 0xf0;
      if ((kind === 0xb0 || kind === 0xc0) && (b[0] & 15) !== st.channel) return [];
      if (kind === 0xb0) { D.applyController(st.edit, b[1], b[2]); return []; }
      if (kind === 0xc0) { if (b[1] < D.COUNT && b[1] !== st.program) { st.program = b[1]; st.edit = st.memory[b[1]].slice(); } return []; }
      if (!D.isOurs(b)) return null;
      if (b[4] === 0 && b.length === 6) return [[0xf0, 0x33, 0, D.MODEL, 0x01, 3, 4, 0, 0, 0x24, 0, 0xf7]];
      if (D.isProgram(b)) { if (b[4] === D.EDIT) st.edit = D.decodeProgram(b); else if (D.numberOf(b) < D.COUNT) st.memory[D.numberOf(b)] = D.decodeProgram(b); }
      return [];
    },
  };
}
