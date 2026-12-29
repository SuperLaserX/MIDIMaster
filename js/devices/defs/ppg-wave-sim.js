// Demo mode of the PPG editors: a unit with software V8 (or PPG's own, state.os = 'v6'), answering as the OS code does (tools/ppg/check.mjs runs that).
import * as P from './ppg-wave-data.js';

/** Made-up programs, so that the pages show something. */
function madeMemory(L) {
  const m = P.initMemory(L);
  for (let i = 0; i < L.count; i++) {
    const d = P.initProgram(), k = i % 6;
    P.setAll(d, { wavetable: (i * 7) % 30, keyboard: k === 5 ? 1 : 0 });
    P.setLayers(d, { wavesOsc: (i * 9) % 60, env1Waves: k === 1 ? 20 : 0, cutoff: 30 + ((i * 5) % 34), env1Vcf: (i * 3) % 20, emphasis: i % 9, decay1: 10 + k, sustain1: 20, mf: k === 2 ? 1 : 0, wheel: k === 2 ? 8 : 0 });
    P.setLayers(d, k === 3 ? { attack2: 8, attack1: 8, release2: 18 } : { decay2: 18, sustain2: k === 4 ? 0 : 40, release2: 8 });
    m.set(d, i * P.ONE);
  }
  if (L.combis) { const c = P.initCombi(), set = (k, v) => P.combiParams.find((p) => p.key === k).set(c, v); set('kbm', 4); set('a_split0', 36); set('b_bank', 4); m.set(P.tidyCombi(c), P.COMBI_AT); }
  return m;
}
export function ppgSim(L) {
  const st = { os: 'v8', memory: madeMemory(L), program: 0, bank: 0, knobs: Array.from({ length: 8 }, () => new Uint8Array(32)), volume: 127, restarts: 0, cleared: false };
  const restart = () => { st.restarts++; st.program = 0; st.bank = 0; return null; };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { st.program = Math.min(b[1] + 1, L.count - 1); return null; }
      if ((b[0] & 0xf0) === 0xb0) { const k = { 1: 20, 2: 2, 4: 3, 8: 15 }[b[1]]; if (k !== undefined) st.knobs[st.bank][k] = b[2]; if (b[1] === 7) st.volume = b[2]; return null; }
      if (b[0] !== 0xf0) return null;
      const kind = P.kindOf(b);
      if (st.os !== 'v8') { if (kind === 'knob') { if (b[4] === P.BANK_KNOB) st.bank = b[5] >> 4; else st.knobs[st.bank][b[4] === 1 ? 0 : Math.min(23, b[4])] = b[5]; } return null; }
      if (kind === 'request') { restart(); return [P.dump(st.memory)]; }
      if (kind === 'dump') st.memory = P.memoryOf(b); // (a damaged one is written as far as it goes: the editor sends none)
      if (kind === 'clear') { st.memory = new Uint8Array(P.SIZE); st.cleared = true; }
      return restart();
    },
  };
}
