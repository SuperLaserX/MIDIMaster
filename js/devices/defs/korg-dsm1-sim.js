// Demo mode of the DSM-1: its side of the messages, as its program 1.3 takes them (docs/devices/korg-dsm1.md).
// The mode request and the mode change are taken in every mode; all the rest is refused (24) outside Play mode, as in the unit.
import * as P from './korg-dsm1-params.js';

const { MODEL, PROGRAMS, COMBIS, SIZE, NAME_AT, NAME_LEN, COMBI_SIZE, BANKS, SOUND_AT, SOUND_SIZE, M, fnOf } = P;
const NAMES = ['STRING', 'BRASS', 'CHOIR', 'EPIANO', 'BELLS', 'BASS', 'ORGAN', 'VOICES'];
const put = (d, o, by) => { for (const [k, v] of Object.entries(o)) { const p = by.get(k); if (p.set) p.set(d, v); else d[p.offset] = v + (p.bias || 0); } return d; };
/** Made-up programs and combinations, so that lists show something. */
function made(i) {
  const d = put(P.initProgram(), { ms: P.codeOf(0, i % 2), cutoff: 50 + ((i * 11) % 78), egInt: (i * 5) % 40, fa: (i % 6) * 4, fd: 20 + (i % 20), aa: (i % 5) * 6, ar: 10 + (i % 30), mgInt: i % 8, velCutoff: (i * 3) % 30 }, P.BY_KEY);
  return P.withName(d, `${NAMES[i % NAMES.length]} ${(i >> 3) + 1}`);
}
function madeCombi(i) {
  const d = P.initCombi(), split = i % 3 === 1, layer = i % 3 === 2;
  put(d, { type: split ? 1 : layer ? 2 : 0, program0: i % PROGRAMS, voices0: split || layer ? 8 : 16 }, P.COMBI_KEY);
  if (split || layer) put(d, { program1: (i + 5) % PROGRAMS, voices1: 8, ...(split ? { keyHigh0: 59, keyLow1: 60 } : {}) }, P.COMBI_KEY);
  return P.tidyCombi(P.withCombiName(d, `${split ? 'SPLIT' : layer ? 'LAYER' : 'SINGL'} ${String(i + 1).padStart(2, '0')}`));
}
function madeMs(i) {
  const d = P.withMsName(P.initMultisound(), ['STRINGS', 'PIANO'][i]), keys = [48, 60, 72, 127], w = (at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; };
  d[11] = keys.length;
  keys.forEach((top, k) => { const at = SOUND_AT + k * SOUND_SIZE, from = k * 15000; d.set([top, Math.min(top, 36 + 12 * k), 64, 64, 64], at); w(at + 5, 15000); w(at + 8, from); w(at + 11, from + 8000); w(at + 14, 7000); d[at + 17] = 0; });
  w(8, 60000); d[12] = P.highestShift(d);
  return d;
}

export function dsm1Sim() {
  const st = { ch: 0, mode: 0, combi: 0, prog: 0, edit: null, editCombi: null, programs: Array.from({ length: PROGRAMS }, (_, i) => made(i)), combis: Array.from({ length: COMBIS }, (_, i) => madeCombi(i)),
    wave: new Uint16Array(BANKS * P.WORDS).fill(0x800), ms: new Map(), lists: Array.from({ length: BANKS }, () => []) };
  // a bank's list of multisounds is a table of its own: a multisound's settings do not renew it
  [0, 1].forEach((i) => { const d = madeMs(i); st.ms.set(P.codeOf(0, i), d); st.lists[0].push({ name: P.msName(d), words: 60000, start: i * 60000 }); });
  st.edit = st.programs[0].slice(); st.editCombi = st.combis[0].slice();
  const say = (...x) => Uint8Array.from([0xf0, 0x42, 0x30 | st.ch, MODEL, ...x, 0xf7]);
  const ctx = () => ({ channel: st.ch });
  const blank = (code) => { const [b, i] = P.slotOf(code); return P.withMsName(P.initMultisound(), `B${b + 1}-MSND${i + 1}`); };
  /** One message in Play mode: a message it cannot take is answered 24. */
  function play(b) {
    const fn = fnOf(b), raw = b[4], data = b.length - 6;
    switch (raw) {
      case 0x10: return data ? [say(0x24)] : [Uint8Array.from(M.dump(ctx(), st.edit))];
      case 0x40: if (data !== SIZE) return [say(0x24)]; st.edit = P.soundOf(b); return [say(0x23)];
      case 0x41: if (fn === 0x41) st.edit[b[5]] = b[6]; return []; // stored without a check and without an answer; only the places it has are taken here
      case 0x11: if (data < 1) return [say(0x24)]; st.programs[b[5] & 31] = data === 1 + NAME_LEN ? P.withName(st.edit, String.fromCharCode(...b.slice(6, 14))) : st.edit.slice(); return [say(0x21)];
      case 0x19: return data ? [say(0x24)] : [Uint8Array.from(M.combi(ctx(), st.editCombi))];
      case 0x49: if (data !== COMBI_SIZE) return [say(0x24)]; st.editCombi = Uint8Array.from(b.slice(5, 5 + COMBI_SIZE)); return [say(0x23)];
      case 0x1a: if (data < 1) return [say(0x24)]; st.combis[b[5] & 31] = st.editCombi.slice(); return [say(0x21)];
      case 0x17: {
        if (data !== 1 || (b[5] !== 1 && b[5] !== 2)) return [say(0x24)];
        const names = b[5] === 1 ? st.combis.map((c) => Array.from(c.subarray(0, NAME_LEN))) : st.programs.map((p) => Array.from(p.subarray(NAME_AT, NAME_AT + NAME_LEN)));
        return [say(0x46, b[5], ...names.flat())];
      }
      case 0x16: return fn === 0x16 ? [Uint8Array.from(M.setList(ctx(), b[5], st.lists[b[5]]))] : [say(0x24)];
      case 0x45: if (fn !== 0x45) return [say(0x24)]; { const l = P.listOf(b); st.lists[l.bank] = l.entries; } return [say(0x23)];
      case 0x15: return fn === 0x15 ? [Uint8Array.from(M.msDump(ctx(), b[5], st.ms.get(b[5]) ?? blank(b[5])))] : [say(0x24)];
      case 0x44: if (fn !== 0x44) return [say(0x24)]; { const { number, data: d } = P.msOf(b); st.ms.set(number, d); } return [say(0x23)];
      case 0x14: if (fn !== 0x14) return [say(0x24)]; { const at = b[5] * P.WORDS; return [Uint8Array.from(M.wave(ctx(), b[5], P.untriple(b, 6), st.wave.subarray(at + P.untriple(b, 6), at + P.untriple(b, 9))))]; }
      case 0x43: if (fn !== 0x43) return [say(0x24)]; st.wave.set(P.wordsIn(b), b[5] * P.WORDS + P.untriple(b, 6)); return [say(0x23)];
      case 0x1e: {
        if (fn !== 0x1e) return [say(0x24)];
        const at = b[6] * P.WORDS + P.untriple(b, 7), from = b[10] * P.WORDS + P.untriple(b, 11);
        if (b[5] === 1) st.wave.copyWithin(at, from, from + P.untriple(b, 14)); else st.wave.subarray(at, at + P.untriple(b, 10)).reverse();
        return [say(0x25)];
      }
      default: return [say(0x24)];
    }
  }
  return {
    state: st,
    /** The answers to one message: [] when the unit says nothing (it answers no other maker's message and no universal one). */
    handle(b) {
      // a program change on the system channel selects a combination
      if (b[0] === (0xc0 | st.ch)) { if (st.mode === 0 && b[1] < COMBIS) { st.combi = b[1]; st.editCombi = st.combis[b[1]].slice(); } return []; }
      if (b[0] !== 0xf0 || b[1] !== 0x42) return [];
      if (b.length === 4 && b[2] === (0x40 | st.ch)) return [say()];
      if ((b[2] & 0xf0) !== 0x30 || (b[2] & 15) !== st.ch || b[3] !== MODEL || b[b.length - 1] !== 0xf7) return [];
      if (b[4] === 0x12) return [say(0x42, st.mode, st.combi, st.prog, 0x0f)];
      if (b[4] === 0x42) {
        if (b.length !== 10) return [say(0x24)];
        if (b[5] === 0 || b[5] === 0x0b) st.mode = b[5];
        if (st.mode === 0 || st.mode === 0x0b) {
          if (b[6] < COMBIS) { st.combi = b[6]; st.editCombi = st.combis[b[6]].slice(); }
          if (b[7] < PROGRAMS) { st.prog = b[7]; st.edit = st.programs[b[7]].slice(); }
        }
        return [say(0x23)];
      }
      if (st.mode !== 0 && st.mode !== 0x0b) return [say(0x24)];
      return play(b);
    },
  };
}
