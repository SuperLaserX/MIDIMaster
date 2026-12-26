// Demo mode of the DK-80: its side of the messages, as its own program takes them (docs/devices/siel-dk80.md).
import * as D from './siel-dk80-data.js';

/** Made-up programs, so that lists show something. */
export function demoProgram(n) {
  const d = D.initProgram(), put = (o) => { for (const [k, v] of Object.entries(o)) D.BY_KEY.get(k).set(d, v); };
  put({ a62: 1 + (n % 2), b62: n % 5 === 4 ? 0 : 1 + ((n >> 1) % 2), a71: 30 + ((n * 7) % 70), b71: 40 + ((n * 11) % 60), a72: n % 12, b72: (n * 3) % 9, a75: (n * 5) % 16, b75: 4 + (n % 8), p22: n % 9, p21: n % 7 === 6 ? 7 : 0, a11: (n % 4) * 3, a16: 3 + (n % 9), b16: 5, a81: n % 3 ? 1 : 0, b81: n % 3 ? 1 : 0, a52: n % 4, b52: n % 4 });
  if (n % 8 === 7) put({ a61: 24, b61: 24 });
  return d;
}
const demoSequence = () => D.writeSequence([
  { events: [{ tick: 0, program: 3 }, ...[60, 64, 67, 72, 67, 64, 60, 55].flatMap((note, i) => [{ tick: i * 24, note, on: true, velocity: 90 }, { tick: i * 24 + 18, note, on: false, velocity: 0 }])], end: 192 },
  { events: [{ tick: 0, program: 3 }, ...[36, 43].flatMap((note, i) => [{ tick: i * 96, note, on: true, velocity: 100 }, { tick: i * 96 + 90, note, on: false, velocity: 0 }])], end: 192 },
]);

export function simulate({ cartridge = true } = {}) {
  const none = () => new Uint8Array(D.SIZE).fill(255);
  const st = { at: 0, voice: 0, edit: null, sequence: demoSequence(), programs: Array.from({ length: D.PROGRAMS }, (_, i) => (i < 50 || cartridge ? demoProgram(i) : none())), pedal: {} };
  const load = (n) => { st.at = n; st.edit = st.programs[n].slice(); };
  load(0);
  const settings = new Map(D.PARAMS.map((p) => [`${p.voice ?? '-'}:${D.ccOf(p.num)}`, p]));
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xc0) { if (b[1] < D.PROGRAMS) load(b[1]); return null; }
      if (kind === 0xb0) {
        if (b[1] === 68) { st.voice = b[2] >= 64 ? 1 : 0; return null; }
        if (b[1] >= 64 && b[1] <= 67) { st.pedal[b[1]] = b[2] >= 64; return null; }
        const p = settings.get(`${st.voice}:${b[1]}`) ?? settings.get(`-:${b[1]}`);
        const alive = p && (p.voice === null || p.num === 62 || p.num > 18 || D.BY_KEY.get(`${'ab'[p.voice]}62`).get(st.edit)); // with the wave off the amplifier settings take nothing
        if (alive && (!p.visible || p.visible(st.edit))) { const list = p.options?.map(([v]) => v), max = list ? list.at(-1) : p.max, min = list ? list[0] : p.min; p.set(st.edit, Math.max(min, Math.min(max, b[2]))); }
        return null;
      }
      if (D.isRequest(b)) return [b[3] === D.SEQ ? D.sequenceMessage(st.sequence) : D.programMessage(b[3], st.programs[b[3]])];
      if (D.isSequence(b)) st.sequence = D.sequenceOf(b);
      else if (D.isProgram(b) && b[3] >= 40 && (b[3] < 50 || cartridge)) st.programs[b[3]] = D.programOf(b); // the program that plays does not change
      return null;
    },
  };
}
