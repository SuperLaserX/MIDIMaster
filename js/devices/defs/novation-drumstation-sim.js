// The demo Drum Station: 40 programs, its settings, the WRITE switch, and what it sends when SAVE is pressed. All programs here are ours.
import * as P from './novation-drumstation-data.js';

const vary = (i) => {
  const d = P.initProgram();
  P.SOUNDS.forEach((s, k) => {
    P.setIn(d, `${s.id}.level`, 70 + ((i * 13 + k * 7) % 58)); if (s.has.includes('tune')) P.setIn(d, `${s.id}.tune`, 30 + ((i * 17 + k * 5) % 70)); if (s.has.includes('decay')) P.setIn(d, `${s.id}.decay`, 20 + ((i * 29 + k * 11) % 100));
    P.setIn(d, `${s.id}.out`, i % 8 === 7 && k % 11 < 3 ? 9 + (k % 11) : 4 + ((k * (i % 3)) % 5) - 2); if (i % 4 === 3) P.setIn(d, `${s.id}.dist`, (i + k) % 9);
  });
  P.setIn(d, 'gm', i % 2); return P.usable(d);
};
export function simulate({ write = false } = {}) {
  const mem = new Uint8Array(P.MEMORY).fill(255); P.upTo(P.USER).forEach((i) => mem.set(P.pack(vary(P.FACTORY + i)), i * P.RECORD)); mem.set(P.initSettings(), P.SETTINGS);
  const st = { mem, write, program: P.FACTORY, edit: null, damaged: false };
  const stored = (i) => (i < P.FACTORY ? vary(i) : P.unpack(st.mem.subarray((i - P.FACTORY) * P.RECORD, (i - P.FACTORY + 1) * P.RECORD)));
  const load = () => { st.edit = stored(st.program); }; load();
  return {
    state: st, stored,
    handle(b) {
      if (!b?.length) return null;
      if ((b[0] & 0xf0) === 0xc0) { if (b[1] < P.COUNT) { st.program = b[1]; load(); } return null; }
      if ((b[0] & 0xf0) === 0xb0) { const d = P.control(st.edit, b[1], b[2]); if (d) st.edit = d; return null; }
      const m = P.parse(b); if (!m) return null;
      if (m.kind === 'memory') { if (!st.write) return null; if (m.bytes.length > P.MEMORY) st.damaged = true; st.mem.set(m.bytes.subarray(0, P.MEMORY)); st.program = Math.min(P.COUNT - 1, st.mem[P.CURRENT]); load(); return null; }
      if (!m.whole) { st.damaged = true; return null; }
      st.edit = Uint8Array.from(m.bytes); if (st.write && st.program >= P.FACTORY) st.mem.set(P.pack(st.edit), (st.program - P.FACTORY) * P.RECORD); return null; // it answers nothing
    },
    /** As if SAVE was pressed on the panel, with SA (everything) or SS (the program that plays) selected. */
    dump: (all = true) => [all ? P.memory(st.mem) : P.single(st.edit)],
  };
}
