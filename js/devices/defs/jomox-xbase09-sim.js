// A simulated XBase09 for the demo and the tests: it answers as its OS 2.09 does in the emulator. The patterns and kits here
// are our own.
import * as M from './jomox-xbase09-memory.js';

const { S, STEP, TRIG, ACCENT } = M;

export function demoMemory() {
  const d = M.initMemory();
  const kits = [
    [64, 70, 128, 0, 0, 0, 80, 255, 96, 150, 110, 20, 150, 128, 128, 50, 160], [90, 40, 220, 60, 40, 0, 140, 255, 70, 200, 160, 90, 200, 110, 128, 40, 200],
    [30, 110, 60, 140, 120, 60, 200, 120, 160, 90, 60, 0, 90, 180, 140, 30, 90], [120, 20, 255, 20, 0, 30, 60, 64, 40, 230, 200, 40, 240, 90, 110, 80, 230],
  ];
  kits.forEach((k, i) => d.set(k, M.AREAS.kits.at(i)));
  const put = (i, kit, { bd = [], sd = [], ch = [], oh = [], acc = [], clap = [], swing = 0, last = 16, track = null }) => {
    const p = M.initPattern();
    for (let k = 0; k < 16; k++) p.set(kits[kit], k * STEP);
    const on = (list, mask) => list.forEach((k) => { p[k * STEP + S.trig] |= mask; });
    on(bd, TRIG.bd); on(sd, TRIG.sd); on(ch, TRIG.ch); on(oh, TRIG.oh);
    clap.forEach((k) => { p[k * STEP + S.sample] = 1; });
    acc.forEach((k) => { p[k * STEP + S.accent] = ACCENT.bd | ACCENT.sd | ACCENT.hh; });
    for (let k = 1; k < 16; k += 2) M.setShift(p, k, swing);
    p[M.P.last] = last;
    (track ?? []).forEach(([k, note]) => { p[k * STEP + S.track] = 0x80 | note; });
    d.set(p, M.AREAS.patterns.at(i));
    return p;
  };
  put(0, 0, { bd: [0, 4, 8, 12], ch: [0, 1, 3, 5, 7, 8, 9, 11, 13, 15], oh: [2, 6, 10, 14], sd: [4, 12], acc: [0, 8] });
  put(1, 1, { bd: [0, 7, 10], sd: [4, 12], ch: [2, 6, 14], oh: [4, 12], clap: [4, 12], swing: 2, track: [[0, 12], [3, 12], [6, 15], [10, 19]] });
  // each step its own pitch: what the XBase09 is known for
  const p = put(2, 2, { bd: [0, 3, 6, 9, 11, 14], sd: [8], ch: [2, 4, 10, 12], last: 16 });
  for (let k = 0; k < 16; k++) { p[k * STEP + S.kick + 1] = 40 + ((k * 53) % 120); p[k * STEP + S.hat] = 90 + ((k * 31) % 140); }
  d.set(p, M.AREAS.patterns.at(2));
  put(16, 3, { bd: [0, 8], sd: [4, 12, 15], oh: [2, 10], acc: [12] });
  d.set(M.encodeSong([{ pattern: 0, repeats: 4 }, { pattern: 1, repeats: 3 }, { pattern: 2, repeats: 1 }, { pattern: 16, repeats: 2 }]), M.AREAS.songs.at(0));
  return M.sealed(d);
}

export function simulate() {
  // ready: "Ld" was entered on the panel (the demo's unit always has it)
  const st = { memory: demoMemory(), edit: null, ready: true, notes: [], playing: false, clock: true, taken: 0 };
  const sys = (k) => st.memory[M.SYSTEM + M.SYS[k]];
  st.edit = M.partFrom(st.memory, 'kits', sys('kit'));
  return {
    state: st,
    /** dMP entered on the panel. */
    panel: () => [M.dumpOf(M.sealed(st.memory))],
    handle(b) {
      if (M.isOurs(b)) {
        if (!st.ready || b[4]) return [];
        const d = M.memoryOf(b), keep = st.memory.slice(M.SYSTEM, M.SYSTEM + M.SYSTEM_SIZE);
        st.memory.set(d.subarray(0, M.MEMORY)); st.memory.set(keep, M.SYSTEM); // it puts its settings back
        st.taken++;
        return [];
      }
      if (b[0] >= 0xf8) { if (sys('flags') & 8 || st.clock) { if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; } return []; }
      if ((b[0] & 15) !== (sys('channel') & 15)) return [];
      const op = b[0] & 0xf0;
      if (op === 0x90 && b[2]) st.notes.push(b[1]);
      if (op === 0xb0 && b[1] >= 100 && b[1] < 117) st.edit[b[1] - 100] = b[2] << 1;
      if (op === 0xc0) st.memory[M.SYSTEM + M.SYS.pattern] = Math.min(63, Math.max(1, b[1])) - 1;
      return [];
    },
  };
}
