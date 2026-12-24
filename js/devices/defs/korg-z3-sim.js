// Demo mode of the Z3: its side of the messages as its system program has them, in the guitar mode or as a Sound Generator (state.generator).
import * as P from './korg-z3-params.js';

const { M, PAT, AT } = P, WORDS = ['Glass', 'Slow Bow', 'Pluck', 'Air', 'Tin Bell', 'Reed', 'Organ', 'Wood', 'Wide', 'Buzz'];
/** Made-up memories, so that lists show something. */
function madeSound(i) {
  const d = P.initSound(), k = i % 10; d.set([[4, 4, 3, 5, 4, 0, 7, 4, 5, 2][k], (i * 3) % 7, 2, 120 + ((i * 7) % 90), i % 3 ? 0 : 12, 2], P.ALG);
  for (let o = 0; o < 4; o++) { const c = o % 2; d[AT.mul + o] = [1, 1, 2, 3, 7, 1, 1, 4][(i + o) % 8]; d[AT.wave + o] = (i >> o) % 8; d[AT.tl + o] = c ? 6 : 28 + ((i * 11 + o * 5) % 40); d[AT.ar + o] = k === 1 || k === 8 ? 14 : 31; d[AT.d1r + o] = (i * 5 + o) % 16; d[AT.sl + o] = (i + o) % 6; d[AT.d2r + o] = k === 6 ? 0 : 6; d[AT.dt1 + o] = o; }
  return P.withName(d, i < 10 ? WORDS[k] : `${WORDS[k].slice(0, 4)} ${i + 1}`);
}
function madeProgram(i) { const d = P.initProgram(); for (let s = 0; s < 6; s++) { d[PAT.sound + s] = i % 4 === 3 && s > 3 ? (i + 7) % 128 : i; d[PAT.change + s] = i; } d[PAT.reverb] = i % 5 === 0 ? 1 : 0; return d; }

export function z3Sim() {
  const st = { ch: 0, generator: false, at: 0, bankAt: 0, sounds: P.upTo(P.SOUNDS).map(madeSound), programs: P.upTo(P.PROGRAMS).map(madeProgram), banks: P.upTo(P.BANKS).map((b) => Uint8Array.from({ length: 8 }, (_, i) => 8 * b + i)) };
  const load = () => { if (!st.generator) st.strings = P.upTo(6).map((s) => st.sounds[st.program[PAT.sound + s]].slice()); };
  /** In the guitar modes the strings announce the program on their channels. */
  const announce = () => (st.generator ? [] : P.upTo(6).filter((s) => st.program[PAT.channel + s]).map((s) => Uint8Array.of(0xc0 | (st.program[PAT.channel + s] - 1), st.program[PAT.change + s])));
  st.program = st.programs[0].slice(); st.bank = st.banks[0].slice(); st.strings = P.upTo(6).map((s) => st.sounds[st.program[PAT.sound + s]].slice());
  const ctx = () => ({ channel: st.ch }), out = (m) => [Uint8Array.from(m)], say = (fn) => out([0xf0, 0x42, 0x30 | st.ch, P.MODEL, fn, 0xf7]);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) {
        const ch = b[0] & 15;
        if (st.generator) { for (let s = 0; s < 6; s++) if (st.program[PAT.channel + s] === ch + 1) st.strings[s] = st.sounds[b[1]].slice(); return null; }
        if (ch !== st.ch) return null;
        st.at = b[1]; st.program = st.programs[b[1]].slice(); load(); return announce();
      }
      if (!P.isOurs(b) || (b[2] & 15) !== st.ch) return null; // another channel: no answer
      const fn = P.fnOf(b), max = (o, list) => P.topOf(list.find((p) => p.offset === o) ?? { max: 127 });
      switch (fn) {
        case 0x10: return out(M.sound(ctx(), st.strings[0])); case 0x19: return out(M.program(ctx(), st.program)); case 0x0c: return out(M.bank(ctx(), st.bank));
        case 0x1c: return out(M.sounds(ctx(), st.sounds)); case 0x1d: return out(M.programs(ctx(), st.programs)); case 0x0d: return out(M.banks(ctx(), st.banks));
        case 0x40: { const d = P.kept(P.soundOf(b)); st.strings = P.upTo(6).map(() => d.slice()); return say(0x23); }
        case 0x41: { const o = b[5]; if (o >= P.SOUND) return say(0x26); const v = o === P.LFO_RATE ? ((b[6] & 1) << 7) | b[7] : b[6] & max(o, P.SOUND_PARAMS); for (const d of st.strings) { d[o] = v; d.set(P.kept(d)); } return say(0x23); }
        case 0x49: st.program = P.programOf(b); load(); return [...announce(), ...say(0x23)];
        case 0x59: { const o = b[5]; if (o >= P.PROGRAM) return say(0x26); st.program[o] = Math.min(b[6], max(o, P.PROGRAM_PARAMS)); if (o >= PAT.sound && o < PAT.sound + 6) load(); return [...announce(), ...say(0x23)]; }
        case 0x5c: st.bank = P.bankOf(b); return say(0x23);
        case 0x4c: st.sounds = P.soundsOf(b); return say(0x23); case 0x4d: st.programs = P.programsOf(b); return say(0x23); case 0x5d: st.banks = P.banksOf(b); return say(0x23);
        case 0x11: st.sounds[b[5]] = st.strings[0].slice(); return say(0x21);
        case 0x0a: st.programs[b[5]] = st.program.slice(); st.at = b[5]; return say(0x21);
        case 0x0f: if (b[5] >= P.BANKS) return say(0x26); st.banks[b[5]] = st.bank.slice(); st.bankAt = b[5]; return say(0x21);
        default: return say(0x26);
      }
    },
  };
}
