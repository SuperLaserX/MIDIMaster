// A Nord Electro 3, 3 HP or 4 for demo mode and the tests: requests, dumps, controllers and program changes by the rules its
// OS follows (tests/clavia-nordelectro3-emu.test.js runs the same against the OS).
import * as D from './clavia-nordelectro3-data.js';
import * as S from './clavia-nord-sysex.js';

const ORGAN = ['888000000', '888800000', '808808008', '888888888', '800000568', '008888000', '688600000', '888000008'];
const NAMES = ['Full Jazz', 'Gospel Swell', 'Combo Sixties', 'Grand Ballad', 'Suitcase', 'Reed Tremolo', 'Funky Clav', 'Strings Lib', 'Compact Buzz', 'Upright Bar'];
export const EMPTY = 100; // programs from here on are empty

export const simulator = (F, model, os) => () => {
  const w = (d, id, v) => D.set(d, F[id], v);
  const heard = (d) => { d[32] = D.kindOf(d, F.x1 && 'e4'); return d; };
  const made = (n) => {
    const d = D.init(F, `${NAMES[n % 10]} ${n + 1}`), k = n % 10, type = [0, 0, 0, 0, 2, 3, 4, 5, 0, 1][k];
    w(d, 'inst', [3, 4, 5, 6, 7, 9].includes(k) ? 1 : 0); w(d, 'organ', k === 2 ? 2 : k === 8 ? 1 : 0); w(d, 'type', type);
    [...ORGAN[n % 8]].forEach((v, i) => { w(d, `b${i + 1}2`, Number(v)); w(d, `v${i + 1}2`, Number([...ORGAN[(n + 3) % 8]][i])); w(d, `f${i + 1}2`, (n >> i) & 1); });
    w(d, F.m ? 'm' : `m${type}`, n % 3); w(d, 'pickup', n % 4); if (F.clavSel) w(d, 'clavSel', n % 4); w(d, 'clav', k === 6 ? 1 : 0); w(d, 'treble', k === 6 ? 1 : 0); w(d, 'attack', n % 4);
    w(d, 'vibBOn2', k === 1 ? 1 : 0); w(d, 'vibB2', n % 6); w(d, 'perc2', k === 0 ? 1 : 0); w(d, 'percThird2', n % 2); w(d, 'split', n % 20 === 1 ? 1 : 0);
    w(d, 'amp', k < 3 || k === 8 ? 4 : n % 4); w(d, 'ampOnO', 1); w(d, 'drive', 20 + n); w(d, 'fx1', k === 5 ? 1 : n % 9); w(d, 'fx1OnP', k === 5 ? 1 : 0); w(d, 'fx2', n % 9); w(d, 'fx2OnP', k === 4 ? 1 : 0); w(d, 'verb', n % 5); w(d, 'verbOnO', 1); w(d, 'verbOnP', 1); w(d, 'wet', 25 + (n % 30)); 
    return heard(d);
  };
  const memory = new Map(), program = (n) => { if (!memory.has(n) && n < EMPTY) memory.set(n, made(n)); return memory.get(n) ?? null; };
  const st = { edit: program(0).slice(), selected: 0, channel: 0, memory, program };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        if ((b[0] & 15) !== st.channel) return [];
        if (kind === 0xb0) D.applyController(F, st.edit, b[1], b[2]); else { st.selected = b[1]; st.edit = (program(b[1]) ?? D.init(F, 'Unnamed')).slice(); }
        return [];
      }
      if (b[0] !== 0xf0 || b[1] !== 0x33 || b[3] !== model) return null;
      if (!S.crcOk(b)) return [];
      if (b[4] === S.SYSTEM && b[6] === 0) return [S.message(0x7f, model, S.SYSTEM, 1, [model, F.x1 ? 1 : 0, 0, 0, 0, 0, 0, 0, os >> 7, os & 127], 0)];
      if (b[4] !== S.SERVICE) return [];
      const m = b[6], n = b[8] & 127;
      if (m === S.ASK_EDIT) return [D.encodeEdit(0x7f, model, st.edit)];
      if (m === S.ASK_STORED) { const d = program(n); return d ? [D.encodeStored(0x7f, model, n, d)] : []; }
      const p = S.readProgram(b, model);
      if (p && p.format === D.formatOf(model)) { if (p.stored) memory.set(p.number, heard(D.decode(p))); else st.edit = heard(D.decode(p)); }
      return [];
    },
  };
};
