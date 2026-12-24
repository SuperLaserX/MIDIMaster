// Demo mode of the DS-8: its side of the messages, with its modes and refusals as its system program has them.
import { writeParam, paramRange } from '../../core/model/memmap.js';

const NAMES = ['Glass Keys', 'Slow Brass', 'Low Pluck', 'Air Choir', 'Tin Bells', 'Square 1', 'Soft Organ', 'Wood Tap', 'Wide Pad', 'Buzz Lead'];
/** Made-up programs, so that lists show something. */
function made(i, P) {
  const d = P.initProgram(), k = i % 10;
  const o = { pitch1: 1 + (i % 3), pitch2: [1, 2, 4, 1, 7][i % 5], detune: i % 4, type1: i % 4, type2: (i >> 1) % 3, spectrum1: 1 + (i % 3), spectrum2: 1 + (i % 4), timbre1: 20 + ((i * 13) % 70), timbre2: 20 + ((i * 7) % 70), t1Int: (i * 5) % 16, t2Int: (i * 3) % 16,
    t1A: k === 1 || k === 8 ? 12 : 0, a1A: k === 1 || k === 3 || k === 8 ? 14 : 0, a2A: k === 3 ? 18 : 0, a1S: k === 2 || k === 4 || k === 7 ? 0 : 13, a2S: k === 4 ? 0 : 12, level2: 30 + ((i * 11) % 34), mgPitch: i % 4 ? 0 : 6, fxMode: i % 6 };
  for (const [key, v] of Object.entries(o)) { const p = P.BY_KEY.get(key); if (p) writeParam(d, p, Math.min(v, paramRange(p).max)); }
  return P.withName(d, i < 10 ? NAMES[k] : `${NAMES[k].slice(0, 7)} ${String(i).padStart(2, '0')}`);
}
function madeCombi(i, P) {
  const d = P.setKeyboard(new Uint8Array(P.COMBI_SIZE), 1 + (i % 3), 0);
  for (let k = 0; k < 8; k++) d[P.AT.program + k] = (i * 10 + k) % 100;
  if (i % 3 === 0) { d[P.AT.interval] = [0, 7, 12][i % 9 ? 1 : 0]; d[P.AT.interval + 1] = 36; }
  return P.tidyCombi(d);
}

/** rule: enter(from, to) is the mode the unit ends in when asked for another; keyboardIn: the modes that take a keyboard mode. */
export function ds8Sim(X, P, rule) {
  const { M, fnOf } = X, st = { ch: 0, exclusive: true, protect: false, mode: 0, kbd: 0, stuck: false, at: 0, combiAt: 0, programs: Array.from({ length: 100 }, (_, i) => made(i, P)), combis: Array.from({ length: 10 }, (_, i) => madeCombi(i, P)) };
  st.edit = st.programs[0].slice(); st.combi = st.combis[0].slice();
  const ctx = () => ({ channel: st.ch }), u8 = (m) => [Uint8Array.from(m)], say = (...x) => u8([0xf0, 0x42, 0x30 | st.ch, X.MODEL, ...x, 0xf7]);
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) {
        const n = b[1] % 100;
        if (st.mode === P.COMBI_MODE) { st.combiAt = n % 10; st.combi = st.combis[n % 10].slice(); } else { st.at = n; st.edit = st.programs[n].slice(); }
        return null;
      }
      if (b[0] !== 0xf0) return null;
      if (!st.exclusive || b[1] !== 0x42 || (b[2] & 15) !== st.ch) return say(0x24); // any message it does not take
      if (b.length === 4 && b[2] === (0x40 | st.ch)) return say();
      const fn = fnOf(b); if (fn === null) return null;
      if (fn === 0x7f) { st.stuck = false; return say(0x24); }
      if (st.stuck) return say(0x24);
      const wrong = () => { st.stuck = true; return say(0x24); }, single = st.mode === 0 && st.kbd === 0;
      switch (fn) {
        case 0x10: return single ? u8(M.dump(ctx(), st.edit)) : wrong();
        case 0x40: if (!single) return wrong(); st.edit = X.soundOf(b); return say(0x23);
        case 0x41: { if (st.mode !== P.VOICE_MODE) return wrong(); const p = P.paramNo(b[5], st.edit), v = b[6] | (b[7] << 7); if (p?.key === 'fxMode') writeParam(st.edit, p, v); else if (p) st.edit[p.offset] = v; return say(0x23); }
        case 0x12: return say(0x42, st.mode);
        case 0x1b: return say(0x4b, st.kbd);
        case 0x4e: st.mode = rule.enter(st.mode, b[5]); return say(0x23); // it says done when it stays where it is
        case 0x4a: if (!rule.keyboardIn.includes(st.mode)) return wrong(); st.kbd = b[5] & 3; st.edit = st.programs[st.at].slice(); return say(0x23);
        case 0x19: return st.mode === P.COMBI_MODE ? u8(M.combi(ctx(), st.combi)) : wrong();
        case 0x49: if (st.mode !== P.COMBI_MODE) return wrong(); st.combi = X.combiOf(b); return say(0x23);
        case 0x11: if (st.mode > 1) return wrong(); if (st.protect) return say(0x22); st.programs[b[5]] = st.edit.slice(); st.at = b[5]; return say(0x21);
        case 0x1a: if (st.mode !== 2 && st.mode !== 4) return wrong(); if (st.protect) return say(0x22); st.combis[b[5]] = st.combi.slice(); st.combiAt = b[5]; return say(0x21);
        case 0x1c: return u8(M.all(ctx(), st.programs, st.combis));
        case 0x1d: return u8(M.combis(ctx(), st.combis));
        case 0x4c: if (st.protect) return say(0x24); st.programs = X.programsOf(b); if (P.BANK_COMBIS) st.combis = X.combisIn(b); return say(0x23);
        case 0x4d: if (st.protect) return say(0x24); st.combis = X.combisOf(b); return say(0x23);
        default: return null;
      }
    },
  };
}
