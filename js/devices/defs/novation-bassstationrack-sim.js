// The demo Bass Station Rack: 100 programs, its settings, the WRITE switch and Poly Mode, and what it sends back. All sounds here are ours.
import * as P from './novation-bassstationrack-data.js';

const vary = (i) => {
  const d = P.initProgram(), set = (k, v) => P.setIn(d, k, v);
  set('wave1', i % 3 ? 1 : 0); set('wave2', i % 4 ? 1 : 0); set('range2', i % 4); set('semitone', [0, 0, 7, 0, 5][i % 5]); set('cutoff', 70 + ((i * 29) % 110)); set('resonance', (i * 41) % 190); set('filterEnv', 128 + ((i * 17) % 120)); set('slope', i % 5 === 4 ? 1 : 0); set('decay2', 60 + ((i * 13) % 150)); set('sustain2', (i * 31) % 200);
  set('attack1', i % 9 === 8 ? 110 : 0); set('portamento', i % 6 === 5 ? 60 : 0); set('trigger', i % 3); set('sync', i % 11 === 7 ? 1 : 0); set('width1', 128 + ((i * 7) % 90)); return P.usable(d);
};
export function simulate({ write = false, poly = true } = {}) {
  const mem = new Uint8Array(P.MEMORY); P.upTo(P.USER).forEach((i) => mem.set(vary(P.FIRST + i), i * P.PROGRAM)); mem.set([poly ? 1 : 0, 0, 2, 1, 1, 0], P.SETTINGS);
  const st = { mem, write, poly, program: 0, edit: null, damaged: false };
  const stored = (i) => (i < P.FIRST ? vary(i) : st.mem.slice((i - P.FIRST) * P.PROGRAM, (i - P.FIRST + 1) * P.PROGRAM));
  const load = (i) => { st.program = i; st.edit = Uint8Array.from(stored(i)); }; load(0);
  return {
    state: st, stored,
    handle(b) {
      if (!b?.length) return null;
      const back = (m) => (st.poly ? [m] : null);
      if ((b[0] & 0xf0) === 0xc0) { if (!st.write && b[1] < P.COUNT) load(b[1]); return back(Uint8Array.from(b)); }
      if ((b[0] & 0xf0) === 0xb0) { const d = P.control(st.edit, b[1], b[2]); if (d) st.edit = d; return back(Uint8Array.from(b)); }
      const m = P.parse(b); if (!m) return null;
      if (m.kind === 'program' || m.kind === 'keyboard') {
        if (m.bytes.length > P.PROGRAM || (m.bytes.length && !m.whole)) st.damaged = true;
        if (m.bytes.length) st.edit.set(m.kind === 'keyboard' ? P.fromKeyboard(m.bytes) : m.bytes.subarray(0, P.PROGRAM));
        if (st.write && st.program >= P.FIRST) st.mem.set(st.edit, (st.program - P.FIRST) * P.PROGRAM);
        const out = P.single(st.edit); return back(out);
      }
      if (!st.write) return null;
      if (m.kind === 'keyboard bank') { for (const p of P.programsOf(m)) st.mem.set(p.bytes, (p.slot - P.FIRST) * P.PROGRAM); return null; }
      if (m.bytes.length > P.MEMORY) st.damaged = true;
      st.mem.set(m.bytes.subarray(0, P.MEMORY)); st.poly = !!(st.mem[P.SETTINGS] & 1); load(Math.min(99, st.mem[P.CURRENT]));
      return back(P.memory(st.mem));
    },
    /** As if SAVE was pressed on the panel with "Ar" selected. */
    dump: () => [P.memory(st.mem)],
  };
}
