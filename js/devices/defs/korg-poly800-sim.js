// Demo mode of the Poly-800 family: a unit answering as its own program does (tools/korg/poly800/check.mjs compares the two).
import * as P from './korg-poly800-params.js';

/** Made-up programs and a short sequence, so that the pages show something. */
function madeMemory(L) {
  const m = P.initMemory(L), by = new Map(P.programParams(L).map((p) => [p.key, p])), set = (d, v) => { for (const [k, x] of Object.entries(v)) by.get(k)?.set(d, x); };
  for (let i = 0; i < P.COUNT; i++) {
    const d = P.initProgram(L), k = i % 8;
    set(d, { wave1: k % 2, mode: k % 3 === 1 ? 1 : 0, f10: +(k === 4), f12: +(k > 4), level1: 31 - (i % 5), cutoff: 30 + ((i * 11) % 60), reso: (i * 3) % 12, egInt: (i * 5) % 15, chorus: i % 2 });
    set(d, k === 3 ? { attack1: 14, attack2: 15, attack3: 16, release1: 18, release2: 18, release3: 18 } : { decay1: 12 + k, bp1: 20, slope1: 18, sustain1: k === 5 ? 0 : 16, decay3: 10 + k, bp3: 16, slope3: 14, sustain3: 6 });
    set(d, { interval: k === 7 ? 7 : 0, detune: 1 + (k % 3), mgDco: k === 6 ? 3 : 0, mgDelay: 8, time: 20 + i, feedback: 4, effect: i % 4 === 0 ? 7 : 0, treble: 6 + (i % 3), bass: 6 });
    m.set(d, L.prog + i * L.one);
  }
  m.set(P.sequenceBytes(L, [[48], [60], 'tie', [48], [55], [63, 67], [], [58], [48], [60], 'tie', [48], [53], [62, 65], [], [55]]), L.seq);
  m.set(P.chordBytes([12, 7, 3]), L.chord);
  return m;
}

export function poly800Sim(L) {
  // pc: what lets a program change through (in the memory of the Poly-800 II; a setting of the old ones that is off after power on);
  // setting: the display shows a setting: program changes do nothing meanwhile; silent: answers missed after a dump that broke off
  const st = { memory: madeMemory(L), pc: true, setting: false, program: 0, sound: null, notes: [], playing: false, refused: 0, silent: 0, loads: 0 };
  const take = () => { st.sound = P.programAt(L, st.memory, st.program); };
  take();
  const channel = () => st.memory[0];
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return null; }
      if (b[0] === 0xfc) { st.playing = false; return null; }
      const op = b[0] & 0xf0;
      if (b[0] < 0xf0) {
        if (op === 0x90 && b[2]) st.notes.push(b[1]);
        if (op === 0xc0 && (b[0] & 15) === channel() && !st.setting && (L.two ? st.memory[0x3fb] : st.pc)) { st.program = b[1] & 63; take(); }
        return null;
      }
      const kind = P.kindOf(b, L);
      if (kind === 'request') return st.silent ? (st.silent--, st.silent ? [Uint8Array.from(P.refusal(L))] : null) : [P.dump(L, st.memory)];
      if (kind !== 'dump' && kind !== 'part') return null;
      // written as it comes in; the sound being played stays until a program is selected
      const m = P.memoryOf(b, L), n = Math.min(L.size, (b.length - 5) >> 1);
      for (let k = 0; k < n; k++) st.memory[k] = (b[4 + 2 * k] | (b[5 + 2 * k] << 4)) & 255;
      if (!L.two) st.memory[L.size - 1] = 0;
      if (m) { st.loads++; return null; }
      st.refused++;
      return [Uint8Array.from(P.refusal(L))];
    },
  };
}
