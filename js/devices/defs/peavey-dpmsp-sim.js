// The pretend DPM-SP for the demo, as its programs behave in the emulator. Sounds and names are our own.
import * as D from './peavey-dpmsp-data.js';
import { simulateSamples } from './peavey-dpmsp-samples.js';

const RATE = 22676, NAMES = ['Sine C4', 'Hum C3', 'Click', 'Noise hit'], put4 = (d, at, v) => d.set([v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
const tone = (n, f, fall) => Uint16Array.from({ length: n }, (_, i) => 32768 + Math.round(20000 * Math.exp((-fall * i) / n) * f(i)));
export function simulate() {
  const st = { wave: new Map(), tone: new Map(), map: new Map(), preset: new Map(), multi: new Map(), sounds: new Map(), edit: D.init.multi('Demo multi'), settings: D.init.settings(), free: 1000, buttons: [] };
  const sounds = [tone(4000, (i) => Math.sin((2 * Math.PI * 261.63 * i) / 44100), 1), tone(6000, (i) => Math.sin(i * 0.0186) * 0.7 + Math.sin(i * 0.0373) * 0.3, 2), tone(900, (i) => Math.sin(i * 0.4), 9), tone(3000, (i) => Math.sin(i * i * 0.013), 6)];
  sounds.forEach((s, n) => {
    const w = D.setName(D.init.wave(), NAMES[n]); put4(w, 0x1c, s.length - 1); put4(w, 0x20, s.length); put4(w, 0x30, RATE); if (n < 2) { w[0x0e] = 0x80; put4(w, 0x24, 2000); put4(w, 0x28, s.length - 1); if (n) w.set([0x12, 0xc0], 0x36); } st.wave.set(n, w); st.sounds.set(n, s);
    const t = D.init.tone(NAMES[n]); t[0x0f] = n; t.set([0, 0, 40 + 10 * n, 20 + 5 * n], 0x11); t[0x19] = 1; t[0x1e] = 90 - 15 * n; t[0x2d] = 5 * n; st.tone.set(n, t);
  });
  const m = D.init.map('Two halves'); m[0x10] = 1; m.set([0, 1, 0, 59, 0, 80, 236], 0x20); m.set([0, 0, 60, 127, 0, 80, 20], 0x30); st.map.set(0, m); const hits = D.init.map('Hits'); hits[0x10] = 1; hits.set([0, 2, 36, 47, 0, 90], 0x20); hits.set([0, 3, 48, 72, 0, 70], 0x30); st.map.set(1, hits);
  const p = D.init.preset('Both halves'), q = D.init.preset('Layered'); for (const o of D.LAYERS) q.fill(1, o + 2, o + 6); q[0x0f] = 2; q.fill(0, D.LAYERS[0] + 2, D.LAYERS[0] + 6); st.preset.set(0, p); st.preset.set(1, q); st.multi.set(0, D.init.multi('Demo multi')); D.setName(st.settings.subarray(D.BANK_AT), 'DEMO BANK');
  const samples = simulateSamples(st), answer = (code = 0) => [Uint8Array.from([...D.HEAD, 0, 0x10, code, 0, 0xf7])], own = (msg) => { const b = Uint8Array.from(msg); b[6] = 0; return b; }, reply = (cmd, sub, d) => [own(D.M.long(cmd, sub, d))], word = (v) => [v >> 8, v & 255];
  function handle(raw) {
    const [a, b, c] = raw, ch = a & 15, multi = st.settings[1] === 2;
    if (a < 0xf0) { if ((a & 0xf0) === 0xc0 && !st.settings[4]) { if (multi) st.edit[0x22 + ch] = b; else st.settings.program = b; } if ((a & 0xf0) === 0xb0 && b === 7) { if (multi) st.edit[0x32 + ch] = c; else if (!st.settings[1] || ch === st.settings[2]) st.settings[3] = c; } return []; }
    const s = samples(raw); if (s) return s; const x = D.parse(raw); if (!x) return D.isOwn(raw) ? answer(1) : [];
    if (x.kind === 'ask') {
      if (x.what === 'item') { if (x.of === 'multi' && x.n === D.EDIT) return [own(D.M.dump('multi', x.n, st.edit))]; if (x.n >= D.COUNT[x.of]) return answer(5); const d = st[x.of].get(x.n); return d ? [own(D.M.dump(x.of, x.n, d))] : answer(4); }
      if (x.what === 'list') return reply(4, 2, [D.KINDS.indexOf(x.of), 0, ...[...st[x.of]].sort((e, f) => e[0] - f[0]).flatMap(([n, d]) => [...word(n), ...d.slice(0, D.NAME)])]);
      if (x.what === 'space') { const d = new Uint8Array(25); d[0] = D.KINDS.indexOf(x.of); d.set(word(st[x.of].size), 6); d.set(word(1024), 21); d.set(word(st.free), 23); return reply(4, 1, d); }
      if (x.what === 'setting') return [own(D.M.setting(x.n, st.settings[x.n - 1]))]; if (x.what === 'word') return [own(D.M.word(x.n, D.wordOf(st.settings, x.n)))];
      if (x.what === 'bank') { const d = own(D.M.bank(st.settings.slice(D.BANK_AT))); return [d]; }
    }
    if (D.KINDS.includes(x.kind)) {
      const d = x.data; if (x.kind === 'multi' && x.n === D.EDIT) { st.edit = d; return answer(); } if (x.n >= D.COUNT[x.kind]) return answer(5); if (D.hasFx(d)) return answer(0x0b);
      if (x.kind === 'wave') { const was = st.wave.get(x.n); if (!was) return answer(4); const y = was.slice(); y.set(d.slice(0, 14)); y[0x0e] = (y[0x0e] & 0x7f) | (d[0x0e] & 0x80); y[0x0f] = d[0x0f]; for (const [e, f] of [[0x18, 0x20], [0x24, 0x30], [0x36, 0x38]]) y.set(d.slice(e, f), e); st.wave.set(x.n, y); return answer(); }
      st[x.kind].set(x.n, d); return answer();
    }
    if (x.kind === 'setting' || x.kind === 'word' || x.kind === 'bank') { D.settingInto(st.settings, x); return x.kind === 'setting' ? [own(raw)] : answer(); }
    if (x.kind === 'button') { st.buttons.push(x.n); return answer(); }
    if (x.kind === 'merge') { const l = st.wave.get(x.left); if (!l || !st.wave.has(x.right)) return answer(4); l[0x0e] |= 0x20; st.wave.delete(x.right); st.sounds.delete(x.right); return answer(); }
    return answer(1);
  }
  return { state: st, handle };
}
