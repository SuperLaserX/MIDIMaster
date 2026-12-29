// The demo Super Bass Station: 200 programs, its settings, the WRITE switch, and what it sends when SAVE is pressed. All sounds here are ours.
import * as P from './novation-superbassstation-data.js';

const vary = (i) => {
  const d = P.initProgram(), set = (k, v) => P.setIn(d, k, v);
  set('category', 1 + (i % 9)); set('wave1', i % 3 ? 1 : 0); set('wave2', i % 4 ? 1 : 0); set('range2', i % 4); set('semitone', [0, 0, 7, 0, 5][i % 5]); set('cutoff', 70 + ((i * 29) % 110)); set('resonance', (i * 41) % 190); set('filterEnv', 128 + ((i * 17) % 120)); set('slope', i % 5 === 4 ? 0 : 1); set('decay2', 60 + ((i * 13) % 150)); set('sustain2', (i * 31) % 200);
  set('attack1', i % 9 === 8 ? 110 : 0); set('portamento', i % 6 === 5 ? 60 : 0); set('trigger', i % 7); set('sync', i % 11 === 7 ? 1 : 0); set('width1', 128 + ((i * 7) % 90)); set('sub', i % 4 === 1 ? 180 : 0); set('noise', i % 13 === 6 ? 90 : 0); set('ring', i % 10 === 3 ? 120 : 0);
  set('chorusType', i % 8); set('drive', i % 5 === 2 ? 40 : 0); set('arpRate', i % 9 === 2 ? 60 : 0); set('arpPattern', i % 5); set('arpOctaves', 1 + (i % 4)); set('wave2l', i % 4); return P.usable(d);
};
export function simulate({ write = false } = {}) {
  const mem = new Uint8Array(P.MEMORY); P.upTo(P.USER).forEach((i) => mem.set(vary(P.FIRST + i), i * P.PROGRAM)); mem.set([...P.initSettings(), 0], P.SETTINGS);
  const st = { mem, write, low: 0, bank: 0, edit: null, damaged: false }, at = () => st.low + 100 * st.bank;
  const stored = (i) => (i < P.FIRST ? vary(i) : st.mem.slice((i - P.FIRST) * P.PROGRAM, (i - P.FIRST + 1) * P.PROGRAM));
  const load = () => { st.edit = Uint8Array.from(stored(at())); }; load();
  return {
    state: st, stored, program: at,
    handle(b) {
      if (!b?.length) return null;
      if ((b[0] & 0xf0) === 0xc0) { if (!st.write && b[1] < 100) { st.low = b[1]; load(); } return null; }
      if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 32 && b[2] < 2) { st.bank = b[2]; if (!st.write) load(); return null; } const d = P.control(st.edit, b[1], b[2]); if (d) st.edit = d; return null; }
      const m = P.parse(b); if (!m) return null;
      if (m.kind === 'memory') { if (!st.write) return null; if (m.bytes.length > P.MEMORY) st.damaged = true; st.mem.set(m.bytes.subarray(0, P.MEMORY)); st.low = st.mem[P.CURRENT] & 127; st.bank = st.mem[P.CURRENT] >> 7; load(); return null; }
      const d = P.programOf(m); if (!d) { st.damaged = true; return null; }
      st.edit = Uint8Array.from(d); if (st.write && at() >= P.FIRST) st.mem.set(st.edit, (at() - P.FIRST) * P.PROGRAM); return null; // it answers nothing
    },
    /** As if SAVE was pressed on the panel, with AS (everything) or SS (the program that plays) selected. */
    dump: (all = true) => [all ? P.memory(st.mem) : P.single(st.edit)],
  };
}
