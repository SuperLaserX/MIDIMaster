// The demo RY30: answers as its OS does (tests/yamaha-ry30-emu.test.js compares the two). Our own voices and patterns, no presets.
import * as F from './yamaha-ry30-format.js';
import * as S from './yamaha-ry30-model.js';

const V = { kick: 0, snare: 15, closed: 50, open: 53, rim: 28, tom: 35, crash: 60 };
/** Six patterns of our own, busier from one to the next. */
function demoPattern(i) {
  const p = { name: `Demo ${i + 1}`, meter: 3, flags: 4 | 1, data: null }, hits = [], hit = (tick, voice, vel, more = {}) => hits.push({ tick, voice, vel, ...more });
  for (let s = 0; s < 32; s++) {
    const t = 6 * s, q = s % 16;
    if (q === 0 || q === 6 + (i % 3) * 2) hit(t, V.kick, 60);
    if (q === 4 || q === 12) hit(t, V.snare, 58);
    if (s % 2 === 0) hit(t, q === 14 && i & 1 ? V.open : V.closed, q % 4 ? 34 : 48, i > 2 && q % 4 ? { decay: -12 } : {});
    if (i > 3 && s > 27) hit(t, V.tom, 50, { pitch: 28 - s, pan: (s - 30) * 8 });
  }
  if (i === 5) hit(0, V.crash, 52);
  p.data = F.writePattern(hits, F.patternTicks(p));
  return p;
}
export function demoMemory() {
  const m = S.emptyMemory();
  for (let i = 0; i < 6; i++) m.patterns[i] = demoPattern(i);
  m.songs[0] = { name: 'Demo', own: 1, tempo: 112, data: F.writeSong([{ type: 0xf0 }, { pattern: 0 }, { pattern: 1 }, { type: 0xf1, a: 1, b: 255 }, { type: 0xf2, a: 4, b: 8 }, { pattern: 3 }, { pattern: 5 }]) };
  return m;
}
export function ry30Simulator(memory = demoMemory()) {
  const st = { bytes: F.buildMemory(memory), playing: false, device: 0, damaged: 0 };
  const mine = (b) => (b[2] & 15) === st.device;
  return {
    state: st,
    handle(b) {
      const midi = st.bytes[0x184b - F.BASE] === 1;
      if (b[0] === 0xfa || b[0] === 0xfb) { if (midi) st.playing = true; return []; }
      if (b[0] === 0xfc) { if (midi) st.playing = false; return []; }
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return b[0] === 0xf0 ? [] : null;
      if (st.playing || !mine(b)) return [];
      if (b[2] >> 4 === 1 && b[3] === 0x30 && b[4] === 0 && b[5] === 0 && b.length === 11) { st.bytes[0x184b - F.BASE] = b[6] ? 1 : 0; return []; }
      if (!F.isRy30(b)) return [];
      const ctx = { deviceId: st.device };
      if (b[2] >> 4 === 2) return b[3] === 0x7e ? [F.memoryMessage(ctx, st.bytes)] : b[3] === 0x7a ? [F.voiceMessage(ctx, 0, F.voiceIn(st.bytes, b[28] & 127), b[28] & 127)] : [];
      if (b[3] === 0x7a) { const v = F.parseVoice(b); if (!v) st.damaged++; else if (v.to < F.VOICES) F.putVoice(st.bytes, v.to, v.data); return []; }
      if (b[3] === 0x7e) { try { const d = F.memoryBytes(b); F.parseMemory(d); st.bytes = d; } catch { st.damaged++; } }
      return [];
    },
  };
}
