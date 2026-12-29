// Demo mode of the OB-8: its memory, as its program fills and sends it (docs/devices/oberheim-ob8.md).
import * as D from './oberheim-ob8-data.js';

export function simulate() {
  const memory = new Uint8Array(D.COUNT * D.SIZE + D.LAYERS), by = new Map(D.PARAMS.map((p) => [p.key, p])), k = (d, n, v) => { d[n] = (d[n] & 3) | (v << 2); };
  for (let i = 0; i < D.COUNT; i++) { const d = D.initProgram(); k(d, 16, 14 + ((i * 7) % 46)); k(d, 9, (i * 11) % 50); k(d, 17, [0, 7, 12, 5][i & 3]); k(d, 5, i % 5 ? 0 : 24); by.get('wave1').set(d, (i >> 2) & 3); by.get('wave2').set(d, (i >> 1) & 3); memory.set(d, i * D.SIZE); }
  memory.set(D.initLayers(), D.COUNT * D.SIZE);
  const st = { memory, program: 0, playing: memory.slice(0, D.SIZE) };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (b[1] < D.COUNT) { st.program = b[1]; st.playing = memory.slice(b[1] * D.SIZE, (b[1] + 1) * D.SIZE); } return null; }
      if (D.isRequest(b)) { const n = b.at(-2), d = new Uint8Array(D.SIZE); d.set(memory.subarray(n * D.SIZE, (n + 1) * D.SIZE)); return [D.message(n, d)]; }
      const m = D.parse(b); if (m) memory.set(m.data, m.n * D.SIZE); return null;
    },
  };
}
