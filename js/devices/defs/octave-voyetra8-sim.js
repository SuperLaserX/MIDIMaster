// The demo Voyetra Eight: 100 programs, 100 steps, the two edit buffers, and its answers. All sounds here are ours.
import * as P from './octave-voyetra8-data.js';

const vary = (i) => {
  const d = P.initProgram(), set = (k, v) => { const p = P.PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; };
  set('freq2', 72 + [0, 12, 0, 7, -12][i % 5]); set('detune', 60 + ((i * 5) % 16)); set('cutoff', 40 + ((i * 23) % 80)); set('q', (i * 17) % 90); set('envDepth', (i * 13) % 100); set('attack2', i % 7 ? (i * 3) % 30 : 90); set('decay1', 30 + ((i * 11) % 80)); set('sustain1', (i * 19) % 128); set('release2', 20 + ((i * 9) % 80));
  set('pulse1', i & 1); set('saw1', (i & 1) ^ 1); set('sub1', i % 4 === 2 ? 1 : 0); set('noise', i % 11 === 10 ? 60 : 0); set('rate1', 40 + ((i * 7) % 70)); set('vca', i & 1); if (i % 3 === 1) { set('pulse2', 1); set('saw2', 0); set('pwm2', 6); }
  return d;
};
export function simulate({ rev = 4, protect = false } = {}) {
  const st = { rev, protect, programs: P.upTo(P.SLOTS).map(vary), steps: P.upTo(P.SLOTS).map((i) => { const d = P.initStep(); d[1] = i; d[2] = (i + 1) % 100; if (i % 4 === 1) d[0] = 0x42; if (i % 4 === 2) d[0] = 0x02; return d; }), buffers: null, pressed: [], touch: null, keyboard: true, restarts: 0, broken: false };
  st.buffers = [st.programs[0].slice(), st.programs[1].slice()];
  const place = (kind, slot) => (kind === 'step' ? st.steps[slot] : slot >= P.RIGHT ? st.buffers[slot - P.RIGHT] : st.programs[slot]);
  const out = (kind, slot) => { const m = P.dump(kind, slot, place(kind, slot), st.rev); m[2] &= 0x3f; return [m]; };
  const call = (i) => { const s = st.steps[i]; if (s) st.buffers = [st.programs[s[1] & 127] ?? st.buffers[0], st.programs[s[2] & 127] ?? st.buffers[1]].map((x) => x.slice()); };
  return {
    state: st,
    handle(b) {
      if (!b?.length) return null;
      if (b[0] === 0xff) { st.restarts++; return null; }
      if ((b[0] & 0xf0) === 0xc0) { if (st.rev === 4 && b[1] < 100) st.buffers[0] = st.programs[b[1]].slice(); return null; }
      if (b[0] !== 0xf0 || b[1] !== 3) return null;
      if (!P.rightLength(b)) { st.broken = true; return null; } // (it takes the next messages as the rest of this one)
      const m = P.parse(b), c = b[2];
      if (m) { if (m.rev !== st.rev) { st.broken = true; return null; } if (!(c & 0x40)) return null; const at = place(m.kind, m.slot); if (!at) return null; if (!st.protect || (m.kind === 'program' && m.slot >= P.RIGHT)) at.set(m.bytes); return [Uint8Array.from([0xf0, 3, 0x0c, m.slot, 0xf7])]; }
      if (c === 0x46 || c === 0x47) { const kind = c === 0x46 ? 'program' : 'step'; return place(kind, b[3]) ? out(kind, b[3]) : null; }
      if ((c & 0x3f) === 0 && b[3] < 100) { call(b[3]); return null; }
      if (c === 0x4a) { if (b[4] >= P.RIGHT && st.rev === 4) st.buffers[b[4] - P.RIGHT][b[5]] = b[6] | (b[7] << 4); else st.broken = true; return null; }
      if (c === 0x4b) { st.pressed.push(b[4]); const n = st.pressed.length, k = st.pressed.slice(-3).map((x) => x - P.NORMAL), d = (x) => x >= 8 && x <= 17; if (n > 2 && (k[0] === 32 || k[0] === 33) && d(k[1]) && d(k[2])) st.buffers[k[0] - 32] = st.programs[(k[1] - 8) * 10 + k[2] - 8].slice(); return null; }
      if (st.rev === 4) { if ((c & 0x3f) === 0x0e || c === 0x43) { if (c === 0x43) st.keyboard = b[3] === 0; return [Uint8Array.from([0xf0, 3, 0x0f, 0, 8, 0xf7])]; } if (c === 0x56) st.touch = P.parseTouch(b); }
      return null;
    },
  };
}
