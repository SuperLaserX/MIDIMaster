// Demo mode of the DW-8000, EX-8000 and DW-6000 (P: the module of its settings and messages): their side of the messages, as their system programs take them.
import { writeParam, paramRange } from '../../core/model/memmap.js';

/** Made-up programs, so that lists show something. */
function made(i, { initProgram, BY_KEY }) {
  const d = initProgram(), put = (o) => { for (const [k, v] of Object.entries(o)) { const p = BY_KEY.get(k); if (p) writeParam(d, p, v % (paramRange(p).max + 1)); } };
  put({
    wave1: (i * 5) % 16, wave2: (i * 3 + 1) % 16, level2: i % 4 ? 24 : 0, oct1: i % 3, interval: i % 5 === 4 ? 4 : 0, detune: i % 7, cutoff: 20 + ((i * 11) % 44), reso: (i * 7) % 24, egInt: (i * 5) % 32,
    fd: 8 + (i % 20), fb: 10, fs: 14, fu: 8, aa: (i % 6) * 3, ad: 12, ab: 24, as: 16, au: i % 4 === 1 ? 0 : 22, ar: 6 + (i % 12), av: i % 8, fv: (i >> 1) % 8, assign: i % 9 === 8 ? 2 : 0, mgOsc: i % 6, mgRate: 18,
    dTime: i % 8, dFactor: (i * 3) % 16, dFeedback: i % 9, dRate: 8, dInt: i % 3 ? 10 : 0, dLevel: i % 5 ? 7 : 0, chorus: i % 2,
  });
  return d;
}

export function dwSim(P) {
  const { SIZE, PROGRAMS, MODEL, M, isDump, fnOf, soundOf } = P, anyChannel = MODEL === 4; // the DW-6000's messages carry no channel
  const st = { ch: 0, at: 0, edit: null, programs: Array.from({ length: PROGRAMS }, (_, i) => made(i, P)), protect: false };
  const load = (n) => { st.at = n; st.edit = st.programs[n].slice(); };
  load(0);
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) { load(b[1] & 63); return null; }
      if (b[0] !== 0xf0 || b[1] !== 0x42) return null;
      const say = (...x) => [Uint8Array.from([0xf0, 0x42, 0x30 | st.ch, MODEL, ...x, 0xf7])];
      if (b.length === 4 && b[2] === (0x40 | st.ch)) return say();
      if (!anyChannel && (b[2] & 15) !== st.ch) return null;
      switch (fnOf(b)) {
        case 0x10: return [Uint8Array.from(M.dump({ channel: st.ch }, st.edit))];
        case 0x40: if (isDump(b)) st.edit = soundOf(b); return null;
        case 0x41: if (b[5] < SIZE) st.edit[b[5]] = b[6] & (anyChannel ? 127 : 63); return null;
        case 0x11: if (st.protect) return say(0x22); st.programs[b[5] & 63] = st.edit.slice(); load(b[5] & 63); return say(0x21);
        default: return null;
      }
    },
  };
}
