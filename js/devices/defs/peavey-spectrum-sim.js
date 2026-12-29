// The pretend Spectrum Synth for the demo, as its program behaves in the emulator.
import * as D from './peavey-spectrum-data.js';

const WAVES = [5, 9, 1, 59, 89, 102, 15, 0];
/** Programs of ours, not the factory's. */
export function demoProgram(n) {
  const d = D.initProgram(), put = (at, v) => { d[at] = v & 255; };
  D.OSC.forEach((o, i) => { put(o, WAVES[(n + i) % 8]); put(o + 1, [0, 12, 0, -12][(n + i) % 4]); put(o + 2, ((n * 3 + i) % 9) - 4); put(o + 12, 50 + (n * 7 + i * 5) % 50); });
  for (const o of D.FILTER) { put(o, 30 + (n * 13) % 70); put(o + 1, (n * 5) % 60); put(o + 9, n % 4); put(o + 10, (n * 11) % 99); put(o + 2, 0x91); put(o + 3, (n * 2) % 40); }
  for (const [, o] of D.ENVS) { put(o + 2, (n * 3) % 60); put(o + 4, 20 + (n * 7) % 90); put(o + 5, (n * 17) % 128); put(o + 6, 10 + (n * 5) % 80); put(o + 7, (n % 5) * 10); }
  put(D.TYPE, n % 5); put(D.LFO[0], n % 5); put(D.LFO[0] + 1, (n * 9) % 99); put(D.SYNC[0], n % 7 === 0 ? 127 : 0); put(174, n % 60);
  return d;
}
/** Bank 1 selected and nothing played since: what the unit then answers and takes is wrong (see the definition). */
export function simulate() {
  const st = { user: Array.from({ length: D.USER }, (_, n) => demoProgram(n)), presets: Array.from({ length: 192 }, (_, n) => demoProgram(n + 100)), edit: null, bank: 0, program: 0, channel: 0, restarts: 0 };
  const at = (n) => (n < D.USER ? st.user[n] : st.presets[n - D.USER]), high = () => st.program > 127;
  const playing = () => (st.edit ??= at(st.program).slice());
  function handle(raw) {
    const [a, b, c] = raw;
    if (a < 0xf0) {
      if ((a & 15) !== st.channel) return [];
      if ((a & 0xf0) === 0xb0) { if (b === 32 && c < 2) st.bank = c; if (b === 27) st.restarts++; }
      if ((a & 0xf0) === 0xc0) { st.program = st.bank * 128 + b; st.edit = null; }
      return [];
    }
    const m = D.parse(raw); if (!m || m.ch !== st.channel) return [];
    if (m.kind === 'ask') return (m.n === D.ALL ? st.user.map((_, n) => n) : [m.n]).map((n) => D.program(m.ch, n, high() ? st.presets[64 + n] : st.user[n]));
    if (m.kind === 'program') { if (!D.isSafe(m.data)) st.restarts++; if (!high()) { const d = m.data.slice(); d[D.KEPT] = st.user[m.n][D.KEPT]; st.user[m.n] = d; } }
    else if (m.kind === 'value') { const d = playing(); if (!D.safeValue(m)) st.restarts++; if (m.n >= D.SIZE) { const o = D.PAIRS[m.n - D.SIZE]; d[o] = (d[o] & 0xf0) | (m.data & 15); } else if (D.PAIRS.includes(m.n)) d[m.n] = (d[m.n] & 15) | (m.data << 4); else d[m.n] = m.data; }
    else if (m.kind === 'init') st.edit = D.initProgram();
    else if (m.kind === 'save' && st.edit && st.program < D.USER) { st.user[st.program] = st.edit; st.edit = null; }
    return [];
  }
  return { state: st, handle };
}
