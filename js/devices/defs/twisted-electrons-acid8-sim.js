// The demo ACID8 MKII: made-up patterns, chains and waves, the answers of firmware 3.0.
import * as A from './twisted-electrons-acid8-data.js';
const { MSG, STEPS, upTo, note } = A;

export function demoPattern(n) {
  const d = A.initPattern(), r = (i, k) => (n * 7 + i * (3 + k) + k * 5) % 16, scale = [0, 3, 5, 7, 10, 12];
  for (const i of upTo(STEPS)) { A.set(d, 'pitch', i, scale[r(i, 1) % 6]); A.set(d, 'octave', i, r(i, 2) % 3); A.set(d, 'accent', i, +(r(i, 3) > 11)); A.set(d, 'slide', i, +(r(i, 4) > 12)); A.set(d, 'rest', i, +(r(i, 5) > 13)); }
  A.set(d, 'shape', 0, n % 16); A.set(d, 'swing', 0, n % 3); return d;
}
export function simulate() {
  const st = {
    patterns: upTo(A.PATTERNS).map(demoPattern), chains: upTo(A.CHAINS).map((c) => Uint8Array.from([...upTo(8).map((i) => c * 8 + i), 0x0f])),
    waves: upTo(A.WAVES).map((w) => Uint8Array.from({ length: A.WAVE }, (_, i) => Math.round(127 + 120 * Math.sin((2 * Math.PI * i) / A.WAVE) * Math.cos((2 * Math.PI * i * (w + 1)) / A.WAVE)))),
    bank: 0, slot: 0, chain: 0, index: 0, target: 0, thru: false, fx: 0, transpose: 0, options: [],
  };
  const now = () => st.bank * 16 + st.slot, ack = note(MSG.bank, 1), id = () => note(MSG.chainDump, now());
  const dump = () => { const d = st.patterns[now()]; return A.patternMessages(d); };
  const chain = () => [note(MSG.chain, st.chain), ...upTo(8).map((i) => note(MSG.chainStep + i, st.chains[st.chain][i])), note(MSG.maskLow, st.chains[st.chain][8] & 127), note(MSG.maskHigh, st.chains[st.chain][8] >> 7)];
  const wave = (w) => (w > 3 ? [] : Array.from(st.waves[w], (v) => (v > 127 ? note(MSG.high, v - 128) : note(MSG.low, v))));
  const editor = (n, v) => {
    if (A.isPatternNote(n)) { A.takePattern(st.patterns[now()], n, v); return [ack]; }
    if (n >= MSG.chainStep) { const d = st.chains[st.chain]; A.takeChain(d, n, v); d[8] ||= 1; return chain(); }
    switch (n) {
      case MSG.chain: st.chain = v < A.CHAINS ? v : 0; return chain();
      case MSG.chainDump: return chain();
      case MSG.firmware: return [note(MSG.firmware, A.MAGIC), note(MSG.major, 3), note(MSG.minor, 0)];
      case MSG.slot: st.slot = v; return [id(), ...dump(), id()];
      case MSG.bank: st.bank = v < 8 ? v : 0; return [id(), id(), ...dump(), id()];
      case MSG.patternDump: return dump();
      case MSG.indexLow: st.index = v; return []; case MSG.indexHigh: st.index = v + 127; return [];
      case MSG.valueLow: case MSG.valueHigh: if (st.index < A.WAVE && st.target < 4) st.waves[st.target][st.index] = v + (n === MSG.valueHigh ? 127 : 0); return [];
      case MSG.waveTarget: st.target = v; return []; case MSG.waveDump: st.target = v; return [note(81, 0), ...wave(v), ack];
      case MSG.option: st.options.push(v); if (v === A.OPTION.thru) st.thru = !st.thru; return [note(81, 0), ...wave(st.target)];
      default: return [];
    }
  };
  return { state: st, handle(b) {
    const s = b[0] & 0xf0, thru = st.thru ? [[...b]] : [];
    if (b[0] === 0x8f || (b[0] === 0x9f && !b[2])) { const r = [...thru, ...editor(b[1], b[2])]; return r.length ? r : null; }
    if (s === 0xc0) { st.bank = b[1] >> 4; st.slot = b[1] & 15; return [...thru, id()]; }
    if (s === 0xb0 && b[1] === 1) st.fx = b[2]; if (s === 0xb0 && b[1] === 102) st.transpose = b[2] % 12;
    return thru.length ? thru : null;
  } };
}
