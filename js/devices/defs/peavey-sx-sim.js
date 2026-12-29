// The pretend DPM SX for the demo, as its program behaves in the emulator. The sound is our own.
import * as D from './peavey-sx-data.js';

export function simulate() {
  const make = (words, rate) => Uint16Array.from({ length: words }, (_, i) => 32768 + Math.round(20000 * Math.exp((-3 * i) / words) * Math.sin((2 * Math.PI * 330 * i) / rate)));
  const st = { d: D.init(), state: 'idle', sound: make(4000, 44100), period: 22676, tick: 0, out: null }, own = (cmd, ...l) => Uint8Array.from([...D.HEAD, st.d[16], cmd, ...l, 0xf7]);
  const sds = (...l) => Uint8Array.from([0xf0, 0x7e, st.d[16], ...l, 0xf7]);
  const packet = () => { const { words, no } = st.out, at = no * 40; if (at >= words.length) { st.out = null; return []; } const b = [0x7e, st.d[16], 2, no & 127]; for (let i = 0; i < 40; i++) { const w = words[at + i] ?? 32768; b.push(w >> 9, (w >> 2) & 127, (w & 3) << 5); } st.out.no++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7])]; };
  const record = () => { st.state = 'records'; }, stop = () => { const was = st.state; st.state = 'idle'; if (was !== 'records') return []; st.period = D.periodOf(st.d); st.sound = make(Math.min(6016, D.lengthOf(st.d)), 1e9 / st.period); return [own(0x42, 0, 0)]; };
  function handle(raw) {
    const ch = raw[0] & 15, hit = (mode, v, one) => mode === 3 || (mode === 1 && v === one) || (mode === 2 && v !== one);
    if (raw[0] < 0xf0) { if (st.state === 'armed' && ch === st.d[16]) { const t = st.d[11], k = raw[0] & 0xf0; if ((k === 0x90 && hit(t & 3, raw[1], st.d[12])) || (k === 0xb0 && raw[1] % 32 && raw[1] < 121 && hit((t >> 2) & 3, raw[1], st.d[13]))) record(); } return []; }
    if (raw[1] === 0x7e) {
      if (raw[3] === 6 && raw[4] === 1) return [Uint8Array.from([0xf0, 0x7e, st.d[16], 6, 2, 0, 0, 0x1b, 2, 0, 3, 0, 2, 0, 2, 0, 0xf7])]; if (raw[2] !== st.d[16]) return [];
      if (raw[3] === 3) { const size = D.get7(st.d, 8, 3), words = st.sound.slice(st.d[15] * size, (st.d[15] + 1) * size); if (!words.length || st.state !== 'idle') return []; st.out = { words, no: 0 }; const b = new Array(12).fill(0); D.put7(b, 0, 3, st.period); D.put7(b, 3, 3, words.length); D.put7(b, 9, 3, words.length - 1); return [sds(1, raw[4], raw[5], 16, ...b, 0x7f)]; }
      if (raw[3] === 1) return [sds(0x7d, 0)]; if ((raw[3] === 0x7f || raw[3] === 0x7e) && st.out) return packet(); if (raw[3] === 0x7d) st.out = null; return [];
    }
    const m = D.parse(raw); if (!m || (raw[6] !== D.ANY && raw[6] !== st.d[16])) return [];
    if (m.kind === 'arm' && st.state === 'idle') st.state = 'armed'; if (m.kind === 'start') record(); if (m.kind === 'stop') return stop();
    if (m.kind === 'number' || m.kind === 'askStatus') { if (m.kind === 'number') st.d[16] = m.n; return [own(0x41, ...st.d.slice(0, 4), ...st.d.slice(17, 21), ...st.d.slice(8, 16))]; }
    const free = st.state === 'idle', cap = () => D.put7(st.d, 4, 4, Math.max(1, Math.min(D.lengthOf(st.d), D.memoryOf(st.d)))), put = (at, l) => { if (at === 1) { const p = D.get7(l, 0, 3); if (!free || p < D.PERIOD[0] || p > D.PERIOD[1]) return; } st.d.set(at === 14 ? [Math.min(42, l[0])] : l, at); if (at === 4) cap(); };
    if (m.kind === 'one') put(m.at, m.data); if (m.kind === 'all') { const e = [1, 4, 8, 11, 14, 15, 16]; D.PLACES.forEach((at, i) => put(at, m.data.slice(at, e[i]))); }
    if (m.kind === 'time') { D.put7(st.d, 4, 4, Math.round((m.n * 1e8) / D.periodOf(st.d))); cap(); }
    if (m.kind === 'askClips') return [own(0x42, 0, 0)]; if (m.kind === 'askLevel') { const db = 9 + Math.round(6 * Math.sin(st.tick++ / 3)); return [own(0x43, Math.round(127 * 10 ** (-db / 20)), db)]; }
    return [];
  }
  return { state: st, handle };
}
