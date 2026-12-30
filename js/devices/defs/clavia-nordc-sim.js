// A Nord C1 or C2 for demo mode and the tests: requests, dumps, controllers and program changes by the rules their programs follow
// (tests/clavia-nordc-emu.test.js runs the same against them).
import * as D from './clavia-nordc-data.js';
import * as S from './clavia-nord-sysex.js';

const BARS = ['888000000', '888800000', '808808008', '888888888', '800000568', '008888000', '688600000', '888000008'];
const NAMES = ['Full Jazz', 'Gospel Swell', 'Combo Sixties', 'Chapel', 'Warm Ballad', 'Soft Comp', 'Rock Drive', 'Beach Party', 'Compact Buzz', 'Plenum'];
export const EMPTY = 124; // programs from here on were never stored: the unit gives no answer for them

export const simulator = (k, F, DATA, model, os) => () => {
  const two = k === 'c2', w = (d, id, v) => D.set(d, F[id], v);
  const made = (n) => {
    const d = DATA.init(`${NAMES[n % 10]} ${n + 1}`), j = n % 10, organ = two ? [0, 0, 1, 3, 0, 0, 0, 1, 2, 3][j] : [0, 0, 1, 0, 0, 0, 0, 1, 2, 2][j];
    w(d, 'organ', organ);
    for (const [i, c] of [...BARS[n % 8]].entries()) { w(d, `bU1${i + 1}`, Number(c)); if (F[`vU1${i + 1}`]) w(d, `vU1${i + 1}`, Number(BARS[(n + 3) % 8][i])); w(d, `fU1${i + 1}`, (n >> i) & 1 || i === 2 ? 1 : 0); if (two) w(d, `pU1${i + 1}`, (n >> i) & 1 || i === 0 ? 1 : 0); }
    w(d, 'perc1', j === 0 ? 1 : 0); w(d, two ? 'percThird1' : 'percThird', n & 1); w(d, 'vibB', n % 6); w(d, 'vibBOnU', j === 1 || j === 4 ? 1 : 0);
    w(d, 'speaker', j < 2 || j > 3 && j < 7 ? 1 : 0); w(d, `driveOn${two ? 'B' : ''}`, j === 6 ? 1 : 0); w(d, 'drive', 30 + (n % 60)); w(d, 'verb', n % 5); w(d, `verbOn${two ? 'BVFP'[organ] : ''}`, 1); w(d, 'wet', 20 + (n % 40));
    return d;
  };
  const memory = new Map(), program = (n) => { if (!memory.has(n) && n < EMPTY) memory.set(n, made(n)); return memory.get(n) ?? null; };
  const st = { edit: program(0).slice(), selected: 0, channel: 0, memory, program };
  const read = (b) => (two ? (S.readProgram(b, model)?.format === D.FORMAT ? S.readProgram(b, model) : null) : D.WIRE1.parts(b));
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        const more = ((b[0] & 15) - st.channel) & 15;
        if (more > 2) return [];
        if (kind === 0xb0) D.applyController(F, st.edit, b[1], b[2], more); else if (b[1] < D.COUNT) { st.selected = b[1]; st.edit = (program(b[1]) ?? DATA.init('Unnamed')).slice(); }
        return [];
      }
      if (b[0] !== 0xf0 || b[1] !== 0x33 || b[3] !== model) return null;
      if (!S.crcOk(b)) return [];
      if (b[4] === S.SYSTEM && b[6] === 0) return [S.message(0x7f, model, S.SYSTEM, 1, [model, 0, 0, 0, 0, 0, 0, 0, os >> 7, os & 127], 0)];
      if (b[4] !== S.SERVICE || b[5] !== (two ? 1 : 0)) return [];
      if (b[6] === S.ASK_EDIT) return [DATA.encodeEdit(0x7f, model, st.edit)];
      if (b[6] === S.ASK_STORED) { const n = b[two ? 8 : 10] & 127, d = program(n); return d ? [DATA.encodeStored(0x7f, model, n, d)] : []; }
      const p = read(b);
      if (p) { if (p.stored) { if (p.number < D.COUNT) memory.set(p.number, DATA.decode(p)); } else st.edit = DATA.decode(p); }
      return [];
    },
  };
};
