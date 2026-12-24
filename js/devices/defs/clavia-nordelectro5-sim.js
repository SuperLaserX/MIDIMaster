// A Nord Electro 5 for demo mode and the tests: requests, dumps, controllers and program changes by the rules its OS follows
// (tests/clavia-nordelectro5-emu.test.js runs the same against the OS).
import * as D from './clavia-nordelectro5-data.js';

const NAMES = ['Full Drawbars', 'Grand', 'Tine and Chorus', 'Soft Strings', 'Vx Combo'];
function demoProgram(n) {
  const d = D.initProgram(), k = n % 5, w = (id, v) => D.write(d, id, v);
  w('onU', 0); w('lower', [0, 1, 1, 2, 0][k]); w('verbOn', 1); w('wet', 25 + (n % 7) * 5); w('verb', n % 5);
  if (k === 0) { [8, 8, 8, n % 9, 0, 0, 0, 0, 3].forEach((v, i) => w(`b${i + 1}1`, v)); w('bVib1', 1); w('ampOn', 1); w('amp', 4); w('fast', n % 10 > 4 ? 1 : 0); w('perc2', 1); }
  if (k === 1 && n % 2) { w('onU', 1); w('upper', 2); w('release', 100); w('attack', 60); w('mix', 90); }
  if (k === 2) { w('type', 2); w('m', n % 4); w('fx2On', 1); w('fx2', 3); w('rate2', 50); w('delOn', 1); w('delWet', 30); }
  if (k === 3) { w('sample', n % 40); w('attack', 60); w('release', 95); w('dynamics', 1); }
  if (k === 4) { w('organ', 3); w('vVib1', 1); w('fx1On', 1); w('ampOn', 1); w('amp', 2); w('drive', 40); }
  return D.withName(d, `${NAMES[k]} ${Math.floor(n / 5) + 1}`);
}

export const simulator = () => {
  const programs = new Map(), program = (n) => programs.get(n) ?? (n < 200 ? demoProgram(n) : null);
  const st = { edit: program(0).slice(), selected: 0, bank: 0, mode: 0, channel: 0, programs };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        if ((b[0] & 15) !== st.channel) return [];
        if (kind === 0xb0) {
          if (b[1] === 32) st.bank = b[2]; else if (b[1] === 48) st.mode = b[2] >> 5; else if (b[1] && !st.mode) D.applyController(st.edit, b[1], b[2]);
          return [];
        }
        // an empty place loads the start values and leaves the name
        if (!st.mode && st.bank < D.BANKS && b[1] < D.PLACES) { st.selected = st.bank * D.PLACES + b[1]; st.edit = (program(st.selected) ?? D.withName(D.initProgram(), D.nameOf(st.edit))).slice(); }
        return [];
      }
      if (!D.isOurs(b)) return null;
      if (D.isAsk(b)) {
        if (b[6] === 1) return [D.encodeEdit(st.edit)];
        const d = program(b[8]);
        return d ? [D.encodeStored(b[8], d)] : [];
      }
      if (D.isEdit(b)) st.edit = D.decode(b); else if (D.isStored(b)) programs.set(D.numberOf(b), D.decode(b));
      return [];
    },
  };
};
