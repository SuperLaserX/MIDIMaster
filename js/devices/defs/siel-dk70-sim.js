// Demo mode of the DK-70: its side of the messages, as its own program takes them (docs/devices/siel-dk70.md).
import * as D from './siel-dk70-data.js';

/** Made-up programs, so that lists show something. */
export function demoProgram(n) {
  const d = D.initProgram();
  for (const [k, v] of Object.entries({ p62: 1 + (n % 2), p08: n % 3 ? 2 : 1, p71: 30 + ((n * 7) % 70), p72: n % 12, p75: (n * 5) % 16, p21: n % 7 === 6 ? 7 : 0, p22: n % 9, p01: (n % 4) * 3, p06: 3 + (n % 9), p11: n % 5, p81: n % 4 ? 0 : 1, p52: n % 4, p23: n % 9 === 8 ? 6 : 0 })) D.BY_KEY.get(k).set(d, v);
  return d;
}
const demoSequence = () => D.writeSequence([
  { events: [{ tick: 0, program: 3 }, ...[60, 64, 67, 72, 67, 64, 60, 55].flatMap((note, i) => [{ tick: i * 24, note, on: true, velocity: 126 }, { tick: i * 24 + 18, note, on: false, velocity: 0 }])], end: 192 },
  { events: [{ tick: 0, program: 3 }, ...[36, 43].flatMap((note, i) => [{ tick: i * 96, note, on: true, velocity: 126 }, { tick: i * 96 + 90, note, on: false, velocity: 0 }])], end: 192 },
]);

export function simulate({ cartridge = true } = {}) {
  const none = () => new Uint8Array(D.SIZE).fill(255);
  const st = { at: 0, edit: null, sequence: demoSequence(), programs: Array.from({ length: D.PROGRAMS }, (_, i) => (i < 50 || cartridge ? demoProgram(i) : none())), pedal: {} };
  const load = (n) => { st.at = n; st.edit = st.programs[n].slice(); };
  load(0);
  const settings = new Map(D.PARAMS.map((p) => [D.ccOf(p.num), p]));
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xc0) { if (b[1] < D.PROGRAMS) load(b[1]); return null; }
      if (kind === 0xb0) {
        if (b[1] >= 64 && b[1] <= 67) { st.pedal[b[1]] = b[2] >= 64; return null; }
        const p = settings.get(b[1]);
        if (p && (!p.visible || p.visible(st.edit))) p.set(st.edit, Math.max(D.lowest(p), Math.min(D.highest(p), b[2])));
        return null;
      }
      if (D.isRequest(b)) return [b[3] === D.SEQ ? D.sequenceMessage(st.sequence) : D.programMessage(b[3], st.programs[b[3]])];
      if (D.isSequence(b)) st.sequence = D.sequenceOf(b);
      else if (D.isProgram(b) && b[3] >= 40 && (b[3] < 50 || cartridge)) st.programs[b[3]] = D.programOf(b); // the program that plays does not change
      return null;
    },
  };
}
