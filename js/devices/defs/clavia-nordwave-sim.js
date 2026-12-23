// A Nord Wave for demo mode and the tests: requests, dumps, controllers and program changes by the rules its OS follows
// (tests/clavia-nordwave-emu.test.js runs the same against the OS). `receiving` is the unit's MIDI Recv Bank page.
import * as D from './clavia-nordwave-data.js';

const NAMES = [['Sync Lead', 6], ['Wide Pad', 8], ['FM Bell', 10], ['Noise Sweep', 5], ['Round Bass', 1]];
function demoProgram(n) {
  const d = D.initProgram(), k = n % 5, r = Math.floor(n / 5), w = (id, v) => D.write(d, id, v);
  const both = (o) => { for (const [id, v] of Object.entries(o)) w(`${id}A`, v); };
  if (k === 0) both({ wave1: 5, sync: 1, shape1: 40 + (r % 8) * 10, mix: 0, mono: 1, glide: 30, modDest: 1, modA: 0, modD: 80, freq: 90, res: 20 });
  if (k === 1) both({ wave1: 1, table1: (r * 3) % 62, wave2: 5, mix: 64, fine: 70, ampA: 70, ampR: 80, freq: 70, chorus: 2, lfo1Dest: 5, lfo1Amt: 20 });
  if (k === 2) both({ wave1: 2, fm1: r % 37, shape1: 60, mix: 0, ampS: 0, ampD: 80, ampR: 70 });
  if (k === 3) both({ wave1: 3, misc1: r % 7, shape1: 64, mix: 0, filter: 2, freq: 60, res: 80, lfo2Dest: 5, lfo2Amt: 90, lfo2Rate: 30 });
  if (k === 4) both({ wave1: 0, wave2: 5, mix: 50, octave: 1, freq: 40 + (r % 20), filEnv: 60, filD: 60, ampD: 90, ampS: 90, mono: 2 });
  D.setBits(d, D.FIELDS.freqA.morph[0], 30);
  if (k === 1) { w('layer', 1); w('wave1B', 4); w('freqB', 80); w('verbOn', 1); w('verb', 4); w('delOn', 1); }
  d[32] = NAMES[k][1];
  return D.withName(d, `${NAMES[k][0]} ${r + 1}`);
}

export const simulator = () => {
  const programs = new Map();
  const program = (n) => programs.get(n) ?? (n < 256 ? demoProgram(n) : null);
  const st = { edit: program(0).slice(), selected: 0, bank: 0, channel: 0, receiving: true, programs };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0, part = ((b[0] & 15) - st.channel) & 15;
      if (kind === 0xb0 || kind === 0xc0) {
        if (part > 1) return [];
        if (kind === 0xb0) { if (b[1] === 32) st.bank = b[2]; else if (st.edit) { const d = st.edit.slice(); if (D.applyController(d, part, b[1], b[2])) st.edit = d; } return []; }
        const n = st.bank * D.PLACES + b[1];
        if (st.bank < D.BANKS && n !== st.selected) { st.selected = n; st.edit = program(n)?.slice() ?? null; }
        return [];
      }
      if (!D.isOurs(b)) return null;
      if (D.isAsk(b)) {
        if (b[6] === 0) { const d = st.edit ?? D.initProgram(); return Object.values(D.FIELDS).filter((f) => f.cc != null).map((f) => [0xb0 | ((st.channel + (f.slot === 'B' ? 1 : 0)) & 15), f.cc, f.id === 'tempo' ? D.read(d, f.id) >> 9 : D.toCc(f, D.read(d, f.id))]); }
        if (b[6] === 1) return st.edit ? [D.encodeEdit(st.edit)] : [];
        const n = b[7] * D.PLACES + b[8], d = b[7] < D.BANKS ? program(n) : null;
        return d ? [D.encodeStored(n, d)] : [];
      }
      if (D.isEdit(b)) st.edit = D.decode(b);
      else if (D.isStored(b) && st.receiving && b[7] < D.BANKS) programs.set(D.numberOf(b), D.decode(b));
      return [];
    },
  };
};
