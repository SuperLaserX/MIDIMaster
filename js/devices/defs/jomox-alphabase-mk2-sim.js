// A simulated Alpha Base Mk II for the demo and the tests: it takes messages as its OS does in the emulator. It sends only
// what is started on its panel. The kits and patterns are our own. simulatorOf(M, X): the same for either model.
import * as MK2 from './jomox-alphabase-mk2-memory.js';
import * as MK2_SETTINGS from './jomox-alphabase-mk2-params.js';

/** M: the memory module's exports with the model's messages; X: its settings (settingsOf). */
export function simulatorOf(M, { applyController, KIT_PARAMS }, { seqAll = true } = {}) {
  const P = new Map(KIT_PARAMS.map((p) => [p.key, p]));
  function kit(name, set = {}) { const d = M.initKit(); for (const [k, v] of Object.entries(set)) P.get(k).set(d, v); return M.setName(d, name); }
  function pattern(hits, { last = 16, accents = [], shuffle = 0, scale = 0, pitch = [] } = {}) {
    const d = M.initPattern();
    for (let i = 0; i < M.TRACKS; i++) { M.setLast(d, i, last); M.setWord(d, M.TRACK(i), M.word(d, M.TRACK(i)) | shuffle << 12); }
    M.INSTRUMENTS.forEach(({ key }, i) => (hits[key] ?? []).forEach((k) => M.setWord(d, M.stepAt(k, i), M.ON | (accents.includes(k) ? M.ACCENT : 0) | (key === 'fm' ? (pitch[k] ?? 0) << 8 : 0))));
    M.setWord(d, M.SCALE, scale);
    return d;
  }
  const every = (n, from = 0, to = 16) => Array.from({ length: Math.ceil((to - from) / n) }, (_, i) => from + i * n);
  function demoMemory() {
    const kits = [kit('Demo Round', { 'kd.pitch': 30, 'kd.decay': 90 }), kit('Demo Short', { 'kd.decay': 30, 'mb.damp1': 40, 'mb.noise': 90 }), kit('Demo Low', { 'kd.pitch': 18, 'mb.pitch1': 30, 'mb.pitch2': 44 }), kit('Demo Space', { 'fx.rev.cp': 90, 'fx.del.rm': 80, 'fx.time': 130 })];
    const patterns = [
      pattern({ kd: every(4), ch: every(2), oh: every(4, 2), cp: [4, 12] }, { accents: [0, 8] }),
      pattern({ kd: [0, 7, 10], mb: [4, 12], ch: every(2), rm: [3, 11], fm: [0, 6, 12] }, { shuffle: 3, pitch: { 6: 3, 12: 7 } }),
      pattern({ kd: every(8, 0, 32), mb: every(8, 4, 32), rd: every(4, 0, 32), cr: [0] }, { last: 32 }),
    ];
    return { kits: Array.from({ length: M.KITS }, (_, i) => kits[i] ?? M.initKit()), patterns: Array.from({ length: M.PATTERNS }, (_, i) => patterns[i] ?? M.initPattern()) };
  }

  function simulate() {
    const st = { ...demoMemory(), kit: 0, pattern: 0, bank: 0, playing: false, editKit: null, editPattern: null, muted: new Array(11).fill(false), partKits: new Array(11).fill(0), notes: [], refused: 0 };
    st.editKit = Uint8Array.from(st.kits[0]); st.editPattern = Uint8Array.from(st.patterns[0]);
    return {
      state: st,
      /** An entry of the third MIDI page: 'DumpKit', 'DumpSeq', 'DumpAllKits', 'DumpAllSeq'. */
      panel(what) {
        if (what === 'DumpKit') return [M.kitDump(st.editKit)];
        if (what === 'DumpSeq') return [M.patternDump(st.editPattern)];
        if (what === 'DumpAllKits') return st.kits.slice(0, M.DUMPED).map(M.kitDump);
        if (!seqAll) return []; // it sends no whole bank
        return st.patterns.slice(0, M.DUMPED).map(M.patternDump);
      },
      /** The Bank key, pressed until this bank is lit; the sequencer stopped. */
      bank(b) { st.bank = b; st.pattern = b * 16 + (st.pattern & 15); st.editPattern = Uint8Array.from(st.patterns[st.pattern]); },
      /** STO PAT, twice. */
      storePattern() { st.patterns[st.pattern] = Uint8Array.from(st.editPattern); },
      handle(b) {
        if (b[0] === 0xf0) {
          if (M.isDump(b, 1)) st.editKit = M.dataOf(b); else if (M.isDump(b, 2)) st.editPattern = M.dataOf(b); else st.refused++;
          return [];
        }
        if (b[0] >= 0xf8) { if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; return []; }
        const ch = b[0] & 15, op = b[0] & 0xf0;
        if (op === 0x90 && b[2]) st.notes.push([ch, b[1]]);
        if (op === 0xb0) {
          if (b[1] === 62) { if (ch === 15 && b[2] === 64) st.kits[st.kit] = Uint8Array.from(st.editKit); } else if (b[1] === 63) { if (ch < 11) st.partKits[ch] = b[2]; } else if (ch === 15 && b[1] === 93) { if (b[2] < 22) st.muted[b[2] >> 1] = !!(b[2] & 1); } else applyController(st.editKit, ch, b[1], b[2]);
        }
        if (op === 0xc0) {
          if (ch < 11) st.partKits[ch] = b[1];
          if (ch === 11) { st.kit = b[1]; st.editKit = Uint8Array.from(st.kits[st.kit]); }
          if (ch === 13) { if (st.playing) st.bank = b[1] >> 4 & 3; st.pattern = st.bank * 16 + (b[1] & 15); if (!st.playing) st.editPattern = Uint8Array.from(st.patterns[st.pattern]); }
        }
        return [];
      },
    };
  }
  return { demoMemory, simulate };
}
export const { demoMemory, simulate } = simulatorOf(MK2, MK2_SETTINGS);
