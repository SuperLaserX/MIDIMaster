// Demo mode of the CX-3 and BX-3: their side of the messages, as their system program has it.
import * as P from './korg-cx3-params.js';

const { M, FN, AT, GL, upTo } = P;
const BARS = [[8, 8, 8], [8, 8, 8, 8, 8, 8, 8, 8, 8], [8, 0, 8, 0, 0, 0, 0, 0, 8], [6, 8, 8, 6], [8, 4, 8, 8, 0, 0, 0, 0, 4], [0, 0, 8, 8, 0, 4], [8, 8, 0, 0, 0, 0, 0, 8, 8], [0, 0, 8, 5, 3, 2]];
const WORDS = ['Jazz Trio', 'All Out', 'Whistle', 'Mellow', 'Gospel', 'Flutes', 'Squabble', 'Clarinet'], WORDS_EX = ['EX Bright', 'EX Full', 'EX Whistle', 'EX Mellow', 'EX Perc', 'EX Glass', 'EX Bells', 'EX Toy'];
/** Made-up programs, so that lists show something. */
function madeProgram(n) {
  const ex = n > 63, k = n % 8, r = (n >> 3) % 8, d = P.initProgram(`${(ex ? WORDS_EX : WORDS)[k]}${r ? ` ${r + 1}` : ''}`, ex);
  d.fill(0, AT.upper, AT.upper + 9); d.set(BARS[(k + r) % 8], AT.upper); if (ex) { d.set([r % 5, (k + r) % 6, k % 4, 2], AT.exBars); d.set([6, k % 3, 0, r % 4, 0], AT.exPerc); }
  d[AT.vc] = (k + r) % 6; d[AT.vcUpper] = k % 2; d[AT.percOn] = k === 0 || k === 4 ? 1 : 0; d[AT.gain] = 5 * r + 3 * k; d[AT.revType] = r % 4; d[AT.speed] = k % 3 ? 2 : 1; d[AT.fastOld] = k % 3 ? 0 : 1; return d;
}
export function cx3Sim() {
  const st = { programs: upTo(P.PROGRAMS).map(madeProgram), global: P.initGlobal(), at: 0 }; st.edit = st.programs[0].slice();
  const ctx = () => ({ channel: st.global[GL.globalCh] }), out = (m) => [Uint8Array.from(m)], say = (fn) => out([0xf0, 0x42, 0x30 | st.global[GL.globalCh], P.MODEL, fn, 0xf7]);
  const all = () => Uint8Array.from(st.programs.flatMap((d) => Array.from(d))), take = (d) => { st.programs = P.programsIn(d.slice(0, P.PROGRAMS * P.PROGRAM)); };
  return {
    state: st,
    handle(b) {
      const ch = b[0] & 15;
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return out([0xf0, 0x7e, 0, 6, 2, 0x42, P.MODEL, 0, 1, 0, 1, 0, 2, 0, 0xf7]);
      if ((b[0] & 0xf0) === 0xc0) { if (ch !== st.global[GL.globalCh] || st.global[GL.rxProgram]) return null; const n = st.global[GL.mapper] ? b[1] : st.global.subarray(GL.map, GL.map + P.PROGRAMS).indexOf(b[1]); if (n < 0) return null; st.at = n; st.edit = st.programs[st.at].slice(); return null; }
      if (st.global[GL.rxSysex] || !P.isOurs(b) || (b[2] & 15) !== st.global[GL.globalCh]) return null;
      switch (P.fnOf(b)) {
        case FN.askProgram: return out(M.program(ctx(), st.edit)); case FN.askPrograms: return out(M.programs(ctx(), all())); case FN.askGlobal: return out(M.global(ctx(), st.global)); case FN.askAll: return out(M.all(ctx(), [...all(), ...st.global]));
        case FN.program: st.edit = P.programOf(b); return say(FN.done);
        case FN.write: if (P.isEx(st.edit) !== b[6] > 63) return say(FN.refused); st.programs[b[6]] = st.edit.slice(); st.at = b[6]; return say(FN.written);
        case FN.programs: take(P.bodyOf(b)); return say(FN.done);
        case FN.global: { const r = say(FN.done); st.global = P.bodyOf(b); return r; }
        case FN.all: { const d = P.bodyOf(b), r = say(FN.done); take(d); st.global = d.slice(-P.GLOBAL); return r; }
        default: return null;
      }
    },
  };
}
