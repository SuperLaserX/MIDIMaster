// A simulated DMX or DX for the demo and the tests: it takes and sends what the OS does in the emulator, its faults included
// (docs/devices/oberheim-dmx.md). The sequences are our own.
import * as M from './oberheim-dmx-memory.js';

export function demoMemory(m) {
  const mem = M.emptyMemory(m), S = 12;
  const beat = (bars, bpm, lines, sig = {}) => { const s = { unit: 48, beats: 4, ...sig }; return M.encodeSeq({ ...s, period: M.periodOf(bpm), length: bars * s.unit * s.beats, hits: lines.flatMap(([voice, level, ...at]) => at.map((x) => ({ tick: Math.round(x * S), voice, level }))) }); };
  const eight = [2, 6, 8, 10, 14];
  mem.seqs[0] = beat(1, 112, [[0, 3, 0, 8], [0, 1, 6, 10], [1, 3, 4, 12], [2, 1, ...eight], [2, 2, 0, 4, 12]]);
  mem.seqs[1] = beat(2, 112, [[0, 3, 0, 7, 10, 16, 26], [1, 3, 4, 12, 20, 28], [7, 3, 12, 28, 31], [2, 1, 0, 2, 4, 6, 8, 10, 12, 16, 18, 20, 22, 24, 26, 28, 30], [2, 3, 14]]);
  mem.seqs[2] = beat(1, 112, [[3, 1, 0, 1, 2], [3, 2, 4, 5, 6], [3, 3, 8, 9, 10, 12, 14], [5, 3, 15]]);
  mem.seqs[3] = beat(2, 90, [[0, 3, 0, 12], [1, 1, 4, 8, 16, 20], [5, 1, 0, 4, 6, 8, 12, 16, 18, 20]], { beats: 3 });
  mem.seqs[4] = beat(1, 140, [[0, 3, 0, 6, 10], [1, 2, 4, 12], [7, 1, 0, 2, 4, 6, 8, 10, 12]], { beats: 7, unit: 24 });
  mem.songs[0] = M.encodeSong({ tempo: 0, steps: [0, 0, 1, 2, 1, 1, 2, 0] });
  mem.songs[1] = M.encodeSong({ tempo: -6, steps: [3, 3, 3] });
  return mem;
}
export function simulate(m) {
  // storage: the DATA STORAGE switch; damaged: what its own faults did to the rest of the memory
  const st = { memory: demoMemory(m), storage: true, protect: false, error: false, all: false, damaged: false, notes: [], playing: false, song: 0 };
  return {
    state: st,
    /** The MIDI SEND ALL key. */
    panel: () => M.buildAll(m, st.memory),
    handle(b) {
      if (b[0] === 0xf0) {
        if (!M.isOwn(b) || !st.storage || st.protect || st.error) return [];
        const x = M.parse(b), mem = st.memory;
        if (x.error) { if (x.error !== 'too long') st.error = true; return []; }
        if (x.command === M.CMD.begin) { st.memory = M.emptyMemory(m); st.all = true; st.damaged = false; return []; }
        if (x.command === M.CMD.end) { st.all = false; return []; }
        if (x.n >= m[x.what] || (x.command >= M.CMD.allSeq) !== st.all) return [];
        // a single one is only safe with data, in an empty place
        if (!st.all && (!x.data || mem[x.what][x.n])) st.damaged = true;
        if (M.usedBytes(mem) + (x.data?.length ?? 0) <= m.memory) mem[x.what][x.n] = x.data;
        return [];
      }
      if (b[0] === 0xfa || b[0] === 0xfb) st.playing = !st.storage || st.playing;
      if (b[0] === 0xfc) st.playing = false;
      if (b[0] === 0xf3 && b[1] < m.songs) st.song = b[1];
      if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push(b[1]);
      return [];
    },
  };
}
