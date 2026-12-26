// Demo mode of the DK-600: what it does with the messages, as its own program does (docs/devices/siel-dk600.md).
import * as D from './siel-dk600-data.js';
/** Made-up programs, so that lists show something. */
export function demoProgram(n) {
  const d = D.initProgram();
  for (const [k, v] of Object.entries({ wavesA: 1 + (n % 3), footA: [0, 1, 1, 3][n % 4], wavesB: n % 4, footB: [1, 0, 3][n % 3], pwA: 60 + ((n * 11) % 120), coarse: n % 5 ? 255 : 90, fine: 100 + ((n * 7) % 56), noise: n % 9 === 8 ? 90 : 0, cutoff: 40 + ((n * 23) % 200), resonance: (n * 13) % 140, amount: (n * 29) % 200, attack: (n % 4) * 30, decay: 60 + ((n * 17) % 150), sustain: (n * 31) % 256, release: 20 + ((n * 19) % 150), adsr: n % 2 ? 3 : 2, depth1: n % 3 ? 0 : 40, pitch: n % 3 ? 0 : 3, depth3: n % 4 ? 0 : 80, pwm: n % 4 ? 0 : 1 })) D.set(d, k, v);
  return d;
}
export function simulate() {
  const st = { programs: Array.from({ length: D.PROGRAMS }, (_, i) => demoProgram(i)), at: 0, edit: demoProgram(0), open: false };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xc0) { if (b[1] < D.PROGRAMS) { st.at = b[1]; st.edit = st.programs[b[1]].slice(); } return null; }
      if (kind === 0xb0 && b[1] === D.OPEN) { st.open = b[2] > 0; return null; }
      if (b[0] !== 0xf0) return null;
      if (st.open && D.isProgram(b)) { st.at = b[3]; st.programs[b[3]] = D.programOf(b); st.edit = st.programs[b[3]].slice(); }
      st.open = false; return null;
    },
  };
}
/** What the unit sends when RECORD, a number and ENTER are pressed on it. */
export const panelSend = (sim, n) => [D.openMessage(null), D.programMessage(n, sim.state.edit)];
