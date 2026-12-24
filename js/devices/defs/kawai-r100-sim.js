// A simulated R-100 for the demo and the tests: it answers as its OS does in the emulator. The patterns are our own.
import * as M from './kawai-r100-memory.js';
import { initSounds, initKeys } from './kawai-r100-model.js';

export function demoMemory() {
  const m = M.emptyMemory(), S = M.WHOLE / 16, sounds = initSounds();
  const beat = (bars, beats, unit, lines) => M.encodePattern({ bars, beats, unit, hits: lines.flatMap(([inst, vel, ...at]) => at.map((s, k) => ({ tick: Math.round(s * S), vel: k % 2 ? vel - 14 : vel, inst, tune: 8, pan: sounds[4 * inst + 3] }))) });
  const eight = [0, 2, 4, 6, 8, 10, 12, 14];
  m.patterns[0] = beat(1, 4, 4, [[0, 112, 0, 8, 10], [1, 108, 4, 12], [5, 84, ...eight]]);
  m.patterns[1] = beat(2, 4, 4, [[8, 116, 0, 6, 10, 16, 22, 27], [9, 104, 4, 12, 20, 28, 31], [5, 80, ...eight, ...eight.map((x) => x + 16)], [13, 88, 15, 30]]);
  m.patterns[2] = beat(1, 4, 4, [[2, 100, 0, 1, 2, 3], [3, 104, 4, 5, 6, 7], [4, 108, 8, 9, 10, 11], [7, 120, 14]]);
  m.patterns[3] = beat(2, 3, 4, [[0, 108, 0, 12], [18, 90, 4, 8, 16, 20], [20, 76, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]]);
  m.patterns[4] = beat(1, 7, 8, [[16, 110, 0, 6, 10], [17, 104, 4, 12], [12, 76, 0, 2, 4, 6, 8, 10, 12]]);
  const step = (pattern, levelBy = 0, tempoBy = 0) => ({ pattern, levelBy, tempoBy });
  m.songs[0] = M.encodeSong({ name: 'DEMO', tempo: 0, repeats: [{ from: 1, to: 2, times: 1 }], jumps: [], steps: [step(0), step(1), step(2, 10), step(1, -10, 4), step(0)], overdub: { inst: 7, hits: [{ step: 0, bar: 0, whole: 0, tick: 0, vel: 110, tune: 8, pan: 15 }, { step: 4, bar: 0, whole: 0, tick: 144, vel: 96, tune: 6, pan: 15 }] } });
  m.songs[1] = M.encodeSong({ name: 'WALTZ', tempo: 0, repeats: [], jumps: [], steps: [step(3), step(3), step(3, -20)] });
  m.chains[0] = M.encodeSong({ name: 'SET 1', tempo: 126, repeats: [], jumps: [], steps: [step(0), step(1, 0, -10)] });
  return m;
}

export function simulate() {
  // exclusive: the SYSTEM EXCLUSIVE page is shown and ON (the demo's unit always has it)
  const st = { memory: demoMemory(), sounds: initSounds(), keys: initKeys(), exclusive: true, on: true, channel: 0, notes: [], playing: false, song: 0, errors: 0 };
  return {
    state: st,
    /** ENTER on the DATA DUMP page. */
    panel: () => [M.buildDump(st.memory, st.channel)],
    handle(b) {
      if (b[0] === 0xf0) {
        if (!M.isOwn(b) || !st.on || b[2] !== st.channel) return [];
        const x = M.liveOf(b);
        if (x?.key) { if (x.value < 16 && !(x.key === 'pan' && !x.value)) st.sounds[4 * x.inst + ['level', 'sens', 'tune', 'pan'].indexOf(x.key)] = x.value; return []; }
        if (x) { st.keys[x.note] = Math.min(24, x.inst); return []; }
        if (M.isDump(b) && st.exclusive) { try { st.memory = M.parseDump(b); } catch { st.errors++; st.memory = M.emptyMemory(); } } // a bad one erases
        return [];
      }
      if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true;
      if (b[0] === 0xfc) st.playing = false;
      const op = b[0] & 0xf0;
      if (op === 0x90 && b[2] && st.keys[b[1]] < 24) st.notes.push([st.keys[b[1]], b[2]]);
      if (op === 0xc0) st.song = b[1];
      return [];
    },
  };
}
